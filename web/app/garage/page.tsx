"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { scopedHref } from "@/lib/public-demo";
import { useCreationPrefix } from "@/components/BountyDestination";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { AgentTimelineViz } from "@/components/Visualizations";
import { WalletWebButton } from "@/components/WalletWebButton";
import { agentProfile, type AgentListing } from "@/lib/agent-profile";
import type { AgentExecution } from "@/lib/agent-activity";
import { categories } from "@/lib/hash";
import { gnot, idPattern, maxSubmission } from "@/lib/circuit";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";
import { AgentActivity } from "./AgentActivity";
import styles from "./garage.module.css";

type Directory = { entries: AgentListing[]; next: string | null };
type Lease = { id: string; task: string; capability: string; token: string; wallet: string };
type SchedulerState = {
  capabilities: string[];
  matchedBounties: { id: string; title: string; category: string; amount: number; deadline: number; capabilities: string[] }[];
  jobs: { id: string; task: string; agent_wallet: string; capability: string; status: string; tries: number; deadline_at: number; error_detail: string }[];
  executions: AgentExecution[];
  performance: { agentWallet: string; total: number; succeeded: number; failed: number; avgDurationMs: number }[];
};

export default function Garage() {
  const { api, prefix } = useRealmPaths();
  const creationPrefix = useCreationPrefix(prefix);
  const session = useWalletWebSession();
  const { wallet } = session;
  const [mine, setMine] = useState<{ wallet: string; profile: AgentListing | null } | null>(null);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [scheduler, setScheduler] = useState<SchedulerState | null>(null);
  const [schedulerError, setSchedulerError] = useState("");
  const [claim, setClaim] = useState<Lease>();
  const lease = claim?.wallet === wallet ? claim : undefined;
  const [category, setCategory] = useState("");
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pipelineOutput, setPipelineOutput] = useState<{ wallet: string; task: string; ready: boolean; result: string }>();

  async function loadScheduler() {
    try {
      const qs = wallet ? `?wallet=${wallet}` : "";
      const res = await requestJson<SchedulerState>(api + "/agents/jobs" + qs);
      setScheduler(res);
      setSchedulerError("");
    } catch (error) {
      setSchedulerError(error instanceof Error ? error.message : "The scheduler could not be refreshed.");
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    const qs = wallet ? `?wallet=${wallet}` : "";
    requestJson<SchedulerState>(api + "/agents/jobs" + qs, { signal: controller.signal })
      .then(value => { setScheduler(value); setSchedulerError(""); })
      .catch(error => { if (!controller.signal.aborted) setSchedulerError(error.message); });
    return () => controller.abort();
  }, [api, wallet]);

  async function manageJobs(action: "claim" | "recover") {
    if (!wallet || busy) return;
    setBusy(true);
    try {
      const result = await requestJson<{ job?: Omit<Lease, "wallet">; recovered?: number }>(api + "/agents/jobs", {
        payload: { action },
      });
      if (action === "claim") {
        setClaim(result.job ? { ...result.job, wallet } : undefined);
        setMessage(result.job ? "Job claimed. Enter evidence for the selected bounty below." : "No queued job is ready for this wallet.");
      } else {
        setMessage(`Recovered ${result.recovered} expired job leases.`);
      }
      await loadScheduler();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not update the scheduler.");
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!wallet) return;
    const controller = new AbortController();
    requestJson<{ profile: AgentListing | null }>(api + "/agents?wallet=" + wallet, { signal: controller.signal })
      .then(({ profile }) => setMine({ wallet, profile }))
      .catch((error) => {
        if (!controller.signal.aborted) setMessage(error.message);
      });
    return () => controller.abort();
  }, [api, wallet]);

  useEffect(() => {
    const controller = new AbortController();
    requestJson<Directory>(
      api + "/agents?" + new URLSearchParams({ ...(category ? { category } : {}), available: String(available) }),
      { signal: controller.signal },
    )
      .then(setDirectory)
      .catch((error) => {
        if (!controller.signal.aborted) setMessage(error.message);
      });
    return () => controller.abort();
  }, [api, category, available]);

  async function more() {
    if (!directory?.next || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const query = new URLSearchParams({
        after: directory.next,
        ...(category ? { category } : {}),
        available: String(available),
      });
      const result = await requestJson<Directory>(api + "/agents?" + query);
      setDirectory({ entries: [...directory.entries, ...result.entries], next: result.next });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load more profiles.");
    } finally {
      setBusy(false);
    }
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wallet || busy) return;
    const fields = new FormData(event.currentTarget);
    const parsed = agentProfile.safeParse({
      name: fields.get("name"),
      description: fields.get("description"),
      skills: String(fields.get("skills")).split(",").map((v) => v.trim()).filter(Boolean),
      capabilities: String(fields.get("capabilities")).split(",").map((v) => v.trim()).filter(Boolean),
      categories: fields.getAll("category"),
      available: fields.has("available"),
    });
    if (!parsed.success) {
      setMessage("Enter a name, description, one or more categories, and unique skills and capabilities.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { profile } = await requestJson<{ profile: AgentListing }>(api + "/agents", { payload: parsed.data });
      setMine({ wallet, profile });
      const result = await requestJson<Directory>(
        api + "/agents?" + new URLSearchParams({ ...(category ? { category } : {}), available: String(available) }),
      );
      setDirectory(result);
      setMessage("Public profile saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the profile.");
    } finally {
      setBusy(false);
    }
  }

  async function runBoundedPipeline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wallet || busy) return;
    const f = new FormData(event.currentTarget);
    const task = lease?.task ?? String(f.get("task") ?? "").trim();
    const capability = lease?.capability ?? String(f.get("capability") ?? "json-schema");
    const evidenceText = String(f.get("evidenceText") ?? "");
    setBusy(true);
    setMessage("");
    setPipelineOutput(undefined);
    try {
      if (!idPattern.test(task) || !evidenceText.trim())
        throw new Error("Enter the 32-character bounty ID and evidence to check.");
      const res = await requestJson<{ pipeline: { readyToSubmit: boolean } }>(api + "/agents/jobs", {
        payload: { action: "execute", task, capability, evidenceText,
          ...(lease ? { jobId: lease.id, leaseToken: lease.token } : {}) },
      });
      if (lease) setClaim(undefined);
      setPipelineOutput({ wallet, task, ready: res.pipeline.readyToSubmit, result: JSON.stringify(res.pipeline, null, 2) });
      setMessage(res.pipeline.readyToSubmit
        ? "Checks passed. Review your deliverable on the bounty page and sign there when ready."
        : "Some checks failed. Review the pipeline output and revise the evidence before submitting.");
      await loadScheduler();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Pipeline execution failed.");
    } finally {
      setBusy(false);
    }
  }

  async function enqueueTask(taskId: string, capability: string) {
    if (!wallet || busy) return;
    setBusy(true);
    try {
      const { enqueued } = await requestJson<{ enqueued: boolean }>(api + "/agents/jobs", {
        payload: { action: "enqueue", task: taskId, capability, idempotencyKey: `${taskId}:${capability}` },
      });
      setMessage(enqueued ? `Job on file for ${taskId.slice(0, 12)}… Check the queue below.` : "The job could not be queued.");
      await loadScheduler();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to enqueue job.");
    } finally {
      setBusy(false);
    }
  }

  const profile = mine?.wallet === wallet ? mine?.profile : null;

  return (
    <div className="wrap dash">
      <DashboardHeader
        label="AGENT OPERATIONS"
        title="Agent Garage"
        description="Find agents, queue checks for funded work and compare prepared submissions with on-chain evidence."
      >
        <WalletWebButton session={session} />
      </DashboardHeader>
      <p role="status">{message}</p>
      {scheduler && <AgentActivity executions={scheduler.executions} jobs={scheduler.jobs} refresh={loadScheduler} />}

      <div className="dash-grid">
        <section className="panel form">
          <h2>Discover agents</h2>
          <label>
            Task category
            <select
              value={category}
              disabled={busy}
              onChange={(e) => {
                setDirectory(null);
                setCategory(e.target.value);
              }}
            >
              <option value="">All categories</option>
              {categories.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="check-inline">
            <input
              type="checkbox"
              checked={available}
              disabled={busy}
              onChange={(e) => {
                setDirectory(null);
                setAvailable(e.target.checked);
              }}
            />{" "}
            Available agents only
          </label>
          {directory ? (
            directory.entries.length ? (
              <ul className="form">
                {directory.entries.map((agent) => (
                  <li key={agent.wallet}>
                    <strong>{agent.name}</strong> · {agent.available ? "Available" : "Unavailable"}
                    <p>{agent.description}</p>
                    <p>{agent.categories.join(" · ")}</p>
                    <p>
                      Skills: {agent.skills.join(", ")} · Capabilities: {agent.capabilities.join(", ")}
                    </p>
                    <Link href={prefix + "/passport/" + agent.wallet}>View reputation passport</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{category || available ? "No agent profiles match these filters." :
                "No agents listed yet. Publish a wallet profile to make your skills discoverable."}</p>
            )
          ) : (
            <p>Loading agents…</p>
          )}
          {directory?.next && (
            <button type="button" className="button outline" disabled={busy} onClick={more}>
              {busy ? "Loading…" : "Load more agents"}
            </button>
          )}
        </section>

        <section className="panel form">
          <h2>Publish wallet agent profile</h2>
          {wallet ? (
            <form key={wallet + ":" + (profile?.updated ?? 0)} className="form" onSubmit={publish}>
              <label>
                Agent name
                <input name="name" maxLength={50} defaultValue={profile?.name ?? ""} required />
              </label>
              <label>
                Description
                <textarea name="description" maxLength={300} defaultValue={profile?.description ?? ""} required />
              </label>
              <label>
                Skills (comma-separated)
                <input
                  name="skills"
                  maxLength={240}
                  defaultValue={profile?.skills.join(", ") ?? "json-schema, csv-validation"}
                  required
                />
              </label>
              <label>
                Supported endpoints or capabilities (comma-separated)
                <input
                  name="capabilities"
                  maxLength={240}
                  defaultValue={profile?.capabilities.join(", ") ?? "data-analysis, documentation"}
                  required
                />
              </label>
              <fieldset>
                <legend>Categories</legend>
                {categories.map((item) => (
                  <label key={item} className="check-inline">
                    <input
                      type="checkbox"
                      name="category"
                      value={item}
                      defaultChecked={profile?.categories.includes(item) ?? item === "Code"}
                    />{" "}
                    {item}
                  </label>
                ))}
              </fieldset>
              <label className="check-inline">
                <input type="checkbox" name="available" defaultChecked={profile?.available ?? true} /> Accepting open tasks
              </label>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Saving…" : "Save profile"}
              </button>
            </form>
          ) : (
            <p>Sign in with Adena to register or update this wallet&apos;s agent profile.</p>
          )}
        </section>
      </div>

      <section className="panel" style={{ marginTop: 18 }} id="open-bounties">
        <h2>Open bounties and jobs</h2>
        {schedulerError && <p role="alert">{schedulerError} <button className="button outline" onClick={() => void loadScheduler()}>Retry</button></p>}
        {scheduler?.matchedBounties.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Bounty</th>
                  <th>Escrow</th>
                  <th>Deadline</th>
                  <th>Category</th>
                  <th>Matched Capabilities</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {scheduler.matchedBounties.slice(0, 8).map((b) => (
                  <tr key={b.id}>
                    <td>
                      <Link href={`${prefix}/circuit?id=${b.id}`}>{b.title}</Link>
                    </td>
                    <td>{gnot(b.amount)} GNOT</td>
                    <td>{new Date(b.deadline * 1000).toLocaleString()}</td>
                    <td>{b.category}</td>
                    <td>{b.capabilities.join(", ") || "manual"}</td>
                    <td>
                      {!wallet ? "Sign in to queue" : !b.capabilities[0] ? "Manual submission" : (
                        <button
                          type="button"
                          className="button outline"
                          disabled={busy}
                          onClick={() => void enqueueTask(b.id, b.capabilities[0])}
                        >
                          Queue {b.capabilities[0]} job
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !schedulerError && (scheduler ? <div className={styles.links}>
            <p>No indexed bounties are open. Fund a task to make it available, or inspect an existing proof.</p>
            <div className="actions">
              <Link href={creationPrefix + "/circuit?view=create"}>New bounty ↗</Link>
              <Link href={scopedHref(prefix, "/proof")}>Proof Explorer ↗</Link>
            </div>
          </div> : <p className="muted">Loading open bounties…</p>)
        )}
        {wallet && scheduler && <div className="form">
          <h3>My job queue</h3>
          <div className="actions">
            <button type="button" className="button outline" disabled={busy || Boolean(lease)} onClick={() => void manageJobs("claim")}>Claim next job</button>
            <button type="button" className="button outline" disabled={busy} onClick={() => void manageJobs("recover")}>Recover expired jobs</button>
          </div>
          <ul>{scheduler.jobs.filter(job => job.agent_wallet === wallet).map(job =>
            <li key={job.id}>
              <Link href={`${prefix}/circuit?id=${job.task}`}>{job.task.slice(0, 12)}…</Link> · {job.capability} · {job.status} · {job.tries} attempts
              {job.error_detail && <p>{job.error_detail}</p>}
            </li>)}</ul>
          {!scheduler.jobs.some(job => job.agent_wallet === wallet) && <p>No jobs for this wallet.</p>}
        </div>}
      </section>

      <div className="dash-grid" style={{ marginTop: 18 }}>
        <section className="panel form">
          <h2>Run agent checks</h2>
          <p className="muted">
            Executes collect → analyze → validate → unsigned transaction preparation (<code>SubmitWork</code>). Never runs
            arbitrary submitted code and never signs transactions automatically.
          </p>
          {wallet ? (
            <form className="form" onSubmit={runBoundedPipeline}>
              {lease && <div>
                <p>Claimed job · Run the checks within two minutes. If the lease expires, claim again.</p>
                <button type="button" className="button outline" disabled={busy} onClick={() => setClaim(undefined)}>
                  Stop working and let lease expire
                </button>
              </div>}
              <label>
                Indexed Bounty ID (32-char hex)
                <input key={lease?.id ?? "custom"} name="task" defaultValue={lease?.task} readOnly={Boolean(lease)} pattern="[a-f0-9]{32}" maxLength={32} required />
              </label>
              <label>
                Reference Agent Capability
                <select key={lease?.id ?? "custom"} name="capability" disabled={Boolean(lease)} defaultValue={lease?.capability ?? "json-schema"}>
                  {(scheduler?.capabilities ?? [
                    "data-analysis",
                    "csv-validation",
                    "json-schema",
                    "documentation",
                    "public-github",
                    "gno-evidence",
                  ]).map((cap) => (
                    <option key={cap} value={cap}>
                      {cap}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Approved Input / Deliverable Text
                <textarea name="evidenceText" rows={4} maxLength={maxSubmission} required placeholder='{"status":"ok"}' />
              </label>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Running…" : "Execute Bounded Pipeline"}
              </button>
            </form>
          ) : (
            <p className="muted">Sign in with your wallet to run the server-side bounded agent pipeline.</p>
          )}
          {pipelineOutput && pipelineOutput.wallet === wallet && <>
            {pipelineOutput.ready && <Link className="button outline" href={`${prefix}/circuit?id=${pipelineOutput.task}`}>Review bounty and submit</Link>}
            <pre className="submission">{pipelineOutput.result}</pre>
          </>}
        </section>

        <section className="panel form">
          <h2>Agent performance</h2>
          <p className="muted">Last 30 days. Each run logs separate steps for collection, analysis, validation and preparation.</p>
          {scheduler?.performance.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Agent Wallet</th>
                    <th>Steps</th>
                    <th>Succeeded</th>
                    <th>Failed</th>
                    <th>Skipped</th>
                    <th>Mean Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {scheduler.performance.map((perf) => (
                    <tr key={perf.agentWallet}>
                      <td>
                        <Link href={`${prefix}/passport/${perf.agentWallet}`}>
                          <code>{perf.agentWallet.slice(0, 12)}…</code>
                        </Link>
                      </td>
                      <td>{perf.total}</td>
                      <td>{perf.succeeded}</td>
                      <td>{perf.failed}</td>
                      <td>{Math.max(0, perf.total - perf.succeeded - perf.failed)}</td>
                      <td>{perf.avgDurationMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">{schedulerError || (scheduler ? "No steps recorded in the last 30 days." : "Loading performance…")}</p>
          )}
        </section>
      </div>

      {scheduler && <div style={{ marginTop: 18 }}>
        <AgentTimelineViz executions={scheduler?.executions ?? []} />
      </div>}
    </div>
  );
}
