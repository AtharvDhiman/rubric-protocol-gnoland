"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { scopedHref } from "@/lib/public-demo";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { MultiAgentPipelineViz, type PipelineStage } from "@/components/Visualizations";
import { WalletWebButton } from "@/components/WalletWebButton";
import { idPattern } from "@/lib/circuit";
import type { VerificationTrace } from "@/lib/verifier";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";

type Run = {
  id: string;
  rubric: string;
  submission: string;
  policy: string;
  attempt: number;
  outcome: string | null;
  model: string | null;
  started_at: number;
  finished_at: number | null;
  interrupted: boolean;
  result: { heldReason?: string; trace?: VerificationTrace } | null;
};
type Report = { runs: Run[]; queue: { status: string; detail: string } | null };

type ProviderHealth = {
  id: string;
  label: string;
  independentGroup: string;
  configured: boolean;
  available: boolean;
  model: string;
  detail: string;
  latencyMs: number | null;
};

type TelemetryRow = {
  provider: string;
  model: string;
  status: string;
  count: number;
  avgLatencyMs: number;
  cachedCount: number;
};

type BreakerSnapshot = {
  provider: string;
  state: "closed" | "open" | "half-open";
  failures: number;
  lastError: string;
};

type ComparisonRun = {
  provider: string;
  independentGroup: string;
  model: string;
  status: string;
  outcome: string;
  approved: boolean;
  confidence: number;
  durationMs: number;
  cached: boolean;
  heldReason?: string;
  clauses: { index: number; status?: string; passed: boolean; reason: string; evidence?: string }[];
};

type ComparisonReport = {
  policy: string;
  rubricHash: string;
  submissionHash: string;
  evaluatedAt: string;
  independence: string;
  agreement: string;
  disagreementClauses: number[];
  finalPolicyOutcome: string;
  securityObservations: string[];
  runs: ComparisonRun[];
};

const defaultAgents: PipelineStage[] = [
  { id: "req", label: "Requirement Agent", status: "pending", detail: "Classifies clauses & conflicts" },
  { id: "ev", label: "Evidence Agent", status: "pending", detail: "Inspects GitHub, Gno & manifests" },
  { id: "tech", label: "Technical Agent", status: "pending", detail: "Exact literal, JSON, CSV rules" },
  { id: "sec", label: "Security Agent", status: "pending", detail: "Checks prompt overrides & homoglyphs" },
  { id: "critic", label: "Critic Agent", status: "pending", detail: "Audits semantic evidence grounding" },
  { id: "policy", label: "Policy Engine", status: "pending", detail: "Enforces fail-closed thresholds" },
];

export default function PitWall() {
  const { api, prefix } = useRealmPaths();
  const session = useWalletWebSession();
  const [report, setReport] = useState<{ wallet: string; value: Report } | null>(null);
  const [providers, setProviders] = useState<ProviderHealth[]>([]);
  const [breakers, setBreakers] = useState<BreakerSnapshot[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryRow[]>([]);
  const [freeTierNote, setFreeTierNote] = useState("");
  const [selectedProviders, setSelectedProviders] = useState<string[]>(["deterministic"]);
  const usesModel = selectedProviders.some(id => id !== "deterministic");
  const [consent, setConsent] = useState(false);
  const [comparison, setComparison] = useState<ComparisonReport | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const value = report?.wallet === session.wallet ? report?.value : undefined;

  async function refreshProviders() {
    try {
      const res = await requestJson<{
        providers: ProviderHealth[];
        circuitBreakers: BreakerSnapshot[];
        telemetry: TelemetryRow[];
        limits: { freeTierNote: string };
      }>(api + "/ai/providers");
      setProviders(res.providers);
      setBreakers(res.circuitBreakers);
      setTelemetry(res.telemetry);
      setFreeTierNote(res.limits.freeTierNote);
    } catch {
      // Optional status fetch
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    requestJson<{
      providers: ProviderHealth[];
      circuitBreakers: BreakerSnapshot[];
      telemetry: TelemetryRow[];
      limits: { freeTierNote: string };
    }>(api + "/ai/providers", { signal: controller.signal })
      .then((res) => {
        setProviders(res.providers);
        setBreakers(res.circuitBreakers);
        setTelemetry(res.telemetry);
        setFreeTierNote(res.limits.freeTierNote);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [api]);

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wallet = session.wallet;
    if (!wallet || busy) return;
    const id = String(new FormData(event.currentTarget).get("id") ?? "").trim();
    if (!idPattern.test(id)) {
      setMessage("Enter a valid 32-character bounty ID.");
      return;
    }
    setBusy(true);
    setReport(null);
    setMessage("");
    try {
      setReport({ wallet, value: await requestJson<Report>(api + "/runs?id=" + id) });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load runs.");
    } finally {
      setBusy(false);
    }
  }

  async function compareModels(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const bountyId = String(form.get("bountyId") ?? "").trim();
    const title = String(form.get("title") ?? "").trim();
    const clausesRaw = String(form.get("clauses") ?? "").trim();
    const submission = String(form.get("submission") ?? "").trim();

    if (!selectedProviders.length || selectedProviders.length > 4) {
      setMessage("Choose between one and four providers.");
      return;
    }
    if (usesModel && (!session.wallet || !consent)) {
      setMessage("Sign in with Adena and consent before sending evidence to a model.");
      return;
    }
    if (!bountyId && (!clausesRaw || !submission)) {
      setMessage("Enter a bounty ID or provide both criteria and sample evidence.");
      return;
    }
    setBusy(true);
    setMessage("");
    setComparison(null);
    try {
      const payload = bountyId
        ? { bountyId, providers: selectedProviders, consent }
        : {
            title: title || "Ad-hoc Criterion Check",
            clauses: clausesRaw.split("\n").map((l) => l.trim()).filter(Boolean),
            submission,
            providers: selectedProviders,
            consent,
          };
      const res = await requestJson<{ report: ComparisonReport }>(api + "/ai/providers", { payload });
      setComparison(res.report);
      await refreshProviders();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Model comparison failed.");
    } finally {
      setBusy(false);
    }
  }

  function toggleProvider(id: string) {
    setSelectedProviders((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  }

  const latestTrace = value?.runs[0]?.result?.trace?.findings;
  const pipelineStages: PipelineStage[] = latestTrace?.length
    ? defaultAgents.map((base, idx) => {
        const hit = latestTrace.find((f) => f.agent.toLowerCase().includes(base.label.split(" ")[0].toLowerCase()));
        return hit
          ? {
              ...base,
              status: hit.status === "pass" ? "pass" : hit.status === "fail" ? "fail" : "uncertain",
              detail: hit.detail,
            }
          : { ...base, status: idx === 5 && value?.runs[0]?.outcome === "approved" ? "pass" : "uncertain" };
      })
    : defaultAgents;

  return (
    <div className="wrap dash">
      <DashboardHeader
        label="MULTI-PROVIDER AI & VERIFIER OPERATIONS"
        title="Pit Wall"
        description="Inspect multi-agent verification traces, compare independent AI providers, and monitor circuit breakers."
      >
        <WalletWebButton session={session} />
      </DashboardHeader>

      <MultiAgentPipelineViz stages={pipelineStages} />

      <section className="panel" style={{ marginTop: 18 }}>
        <div className="badge-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2>Provider Health &amp; Circuit Breakers</h2>
          <button type="button" className="button outline" onClick={() => void refreshProviders()} disabled={busy}>
            Refresh health
          </button>
        </div>
        {freeTierNote && <p className="muted">{freeTierNote}</p>}
        <div className="viz-steps" style={{ marginTop: 12 }}>
          {providers.map((p) => {
            const br = breakers.find((b) => b.provider === p.id);
            return (
              <div key={p.id} className="viz-step" data-state={p.available ? "pass" : "pending"}>
                <div className="badge-row">
                  <strong>{p.label}</strong>
                  <span className={`pill ${p.available ? "lime" : "warn"}`}>
                    {p.available ? "Ready" : "Unavailable"}
                  </span>
                </div>
                <span className="muted">Group: {p.independentGroup} · Model: {p.model}</span>
                <small className="muted">
                  {p.detail} · Breaker: {br?.state ?? "closed"} ({br?.failures ?? 0} failures)
                </small>
              </div>
            );
          })}
        </div>
        {telemetry.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 16 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Model</th>
                  <th>Status</th>
                  <th>Calls</th>
                  <th>Mean Latency</th>
                  <th>Cached</th>
                </tr>
              </thead>
              <tbody>
                {telemetry.map((row, idx) => (
                  <tr key={idx}>
                    <td>{row.provider}</td>
                    <td>{row.model}</td>
                    <td>{row.status}</td>
                    <td>{row.count}</td>
                    <td>{row.avgLatencyMs} ms</td>
                    <td>{row.cachedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="dash-grid" style={{ marginTop: 18 }}>
        <section className="panel form">
          <h2>Bounty Run History</h2>
          {session.wallet ? (
            <form className="form" onSubmit={load}>
              <label>
                Bounty ID
                <input name="id" maxLength={32} required />
              </label>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Loading…" : "Load or refresh run history"}
              </button>
            </form>
          ) : (
            <p>Sign in with the bounty creator, worker or a reviewer wallet to inspect private run history.</p>
          )}
          <p role="status">{message}</p>
          {value && (
            <>
              {value.queue && (
                <p>
                  Queue · {value.queue.status} · {value.queue.detail}
                </p>
              )}
              {value.runs.length ? (
                <ol className="form">
                  {value.runs.map((run) => (
                    <li key={run.id}>
                      <details>
                        <summary>
                          Attempt {run.attempt} · {run.outcome ?? (run.interrupted ? "Interrupted" : "Running")} ·{" "}
                          {new Date(run.started_at).toLocaleString()}
                        </summary>
                        <p>
                          {run.policy} · {run.model || "No model recorded"} ·{" "}
                          {run.finished_at === null ? "Pending" : `${run.finished_at - run.started_at} ms`}
                        </p>
                        <p className="artifact-digest">Submission {run.submission}</p>
                        {run.result?.heldReason && <p>{run.result.heldReason}</p>}
                        {run.result?.trace?.findings && (
                          <ul>
                            {run.result.trace.findings.map((item, index) => (
                              <li key={index}>
                                {item.agent} · {item.index === undefined ? "" : `Criterion ${item.index + 1} · `}
                                {item.status} · {item.detail}
                              </li>
                            ))}
                          </ul>
                        )}
                      </details>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No versioned run history is stored for this bounty.</p>
              )}
            </>
          )}
          <Link href={scopedHref(prefix, "/proof")}>Browse public proofs</Link>
        </section>

        <section className="panel form">
          <h2>Model Comparison Lab</h2>
          <p className="muted">
            Compare up to four providers. Deterministic checks run without a wallet. Model comparisons require
            sign-in and consent. These results are advisory and cannot release escrow.
          </p>
          <form className="form" onSubmit={compareModels}>
            <div className="badge-row">
              {["deterministic", "gemini", "anthropic", "ollama", "openai-compatible"].map((pid) => (
                <label key={pid} className="check-inline">
                  <input
                    type="checkbox"
                    checked={selectedProviders.includes(pid)}
                    onChange={() => toggleProvider(pid)}
                  />
                  {pid}
                </label>
              ))}
            </div>
            <label>
              Optional Bounty ID (leave empty for custom criterion test)
              <input name="bountyId" pattern="[a-f0-9]{32}" maxLength={32} placeholder="32-char hex ID" />
            </label>
            <label>
              Custom Rubric Title
              <input name="title" maxLength={120} placeholder="API & JSON Deliverables" />
            </label>
            <label>
              Custom Criteria (one per line)
              <textarea
                name="clauses"
                rows={3}
                defaultValue={"JSON schema: / keys status,version\nContains exact text: verified"}
              />
            </label>
            <label>
              Sample Submission Evidence
              <textarea
                name="submission"
                maxLength={16000}
                rows={4}
                defaultValue={'{"status":"verified","version":2}'}
              />
            </label>
            <label className="check-inline">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              Explicit user consent to evaluate with selected LLM providers
            </label>
            {usesModel && !session.wallet && <p role="status">Sign in with Adena at the top of this page to use models.</p>}
            <button type="submit" className="button primary" disabled={busy || (usesModel && (!session.wallet || !consent))}>
              {busy ? "Evaluating…" : "Run Multi-Provider Comparison"}
            </button>
          </form>

          {comparison && (
            <div className="panel">
              <div className="badge-row" style={{ marginBottom: 10 }}>
                <span className="pill lime">Outcome: {comparison.finalPolicyOutcome}</span>
                <span className="pill">Agreement: {comparison.agreement}</span>
                <span className="pill">Independence: {comparison.independence}</span>
              </div>
              {comparison.securityObservations.length > 0 && (
                <p className="message fault">
                  Security warnings: {comparison.securityObservations.join("; ")}
                </p>
              )}
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Provider</th>
                      <th>Model</th>
                      <th>Independence Group</th>
                      <th>Outcome</th>
                      <th>Latency</th>
                      <th>Clauses</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.runs.map((r) => (
                      <tr key={r.provider + r.model}>
                        <td>{r.provider}</td>
                        <td>{r.model}</td>
                        <td>{r.independentGroup}</td>
                        <td>
                          {r.outcome} ({r.confidence}%)
                        </td>
                        <td>
                          {r.durationMs} ms {r.cached ? "· cached" : ""}
                        </td>
                        <td>
                          {r.clauses.map((c) => `#${c.index + 1}:${c.status ?? (c.passed ? "pass" : "fail")}`).join(", ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
