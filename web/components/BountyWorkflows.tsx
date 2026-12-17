"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { assertRouteNetwork } from "@/lib/realm-paths";
import { isRetiredRealm, v25FundingError } from "@/lib/realm-release";
import { onyxV24Realm } from "@/lib/onyx-v24";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { callMainnetWorkflow, callRealm, connectWallet, validGnoAddress } from "@/lib/adena";
import {
  gnot, hashPattern, idPattern, parseSubmission,
} from "@/lib/circuit";
import { hashSubmissionHex, hashVerdictHex, sha256Bytes, toHex } from "@/lib/hash";
import { verifierAssessmentSchema } from "@/lib/quorum";
import { isWorkflowTask, workflowReviewer, type WorkflowState as State } from "@/lib/mainnet-workflow";
import { MainnetReviewerCheck, MainnetWorkflowControls, type WorkflowEvidence } from "./MainnetWorkflowControls";
import { requestJson } from "@/lib/wallet-web";
import { DashboardHeader } from "./DashboardHeader";
import { PanelProgress, panelTiming } from "./PanelProgress";
import { publishCircuit, WorkflowFunding } from "./WorkflowFunding";
import { MilestoneProgressViz, QuorumProgressViz } from "./Visualizations";

const timestamp = (seconds: number) => seconds ? new Date(seconds * 1000).toLocaleString() : "Awaiting chain state";

function independentReviewer(state: State | null, address: string) {
  if (!state?.version || !workflowReviewer(state, address)) return false;
  if (state.network.chainId !== "gnoland-1") return true;
  try { assertRouteNetwork(state.network, false, false, true); } catch { return false; }
  return state.viewer === address && isWorkflowTask(state);
}

export function panelVoteAction(state: State | null, address: string) {
  const panel = state?.panel;
  if (!panel || state.task?.status !== "DISPUTED" || state.task.panelSize !== panel.members.length ||
      !independentReviewer(state, address) || !state.now || !Number.isFinite(state.now)) return null;
  const member = panel.members.find(part => part.wallet === address);
  if (!member || member.revealed) return null;
  const phase = panelTiming(panel, state.now)?.phase;
  if (phase === "commit" && !member.committed) return "commit";
  if (phase === "reveal" && member.committed) return "reveal";
  return null;
}

async function readWorkflow(endpoint: string, v24: boolean, v25: boolean, ref: string, project: boolean, viewer: string, signal?: AbortSignal) {
  const query = new URLSearchParams();
  if (ref) query.set(project ? "project" : "id", ref);
  if (viewer) query.set("viewer", viewer);
  const result = await requestJson<State>(endpoint + "?" + query, { signal });
  const mainnet = endpoint === "/api/mainnet/workflows";
  assertRouteNetwork(result.network, v24, v25, mainnet);
  if (mainnet && result.version && !project && (result.viewer ?? "") !== viewer)
    throw new Error("The selected wallet does not match the mainnet workflow.");
  if (ref && !project && result.version && result.task?.id !== ref)
    throw new Error("The chain returned a different bounty. Refresh before signing.");
  return result;
}

export function BountyWorkflows({ initialId, initialProject = "" }: { initialId: string; initialProject?: string }) {
  const { api, prefix, circuitApi, v24, v25, mainnet } = useRealmPaths();
  const endpoint = api + "/workflows";
  const [id, setId] = useState(initialId);
  const [state, setState] = useState<State | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [projectId, setProjectId] = useState(initialProject);
  const [openEvidence, setOpenEvidence] = useState<{ hash: string; text: string } | null>(null);
  const [opened, setOpened] = useState({ id: initialProject || initialId, project: !!initialProject });

  async function refresh(ref: string, project: boolean, viewer = address) {
    setState(await readWorkflow(endpoint, v24, v25, ref, project, viewer));
  }

  useEffect(() => {
    const controller = new AbortController();
    readWorkflow(endpoint, v24, v25, initialProject || initialId, !!initialProject, "", controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setState(result);
      })
      .catch(error => { if (!controller.signal.aborted) setNotice(error.message); });
    return () => controller.abort();
  }, [initialId, initialProject, endpoint, v24, v25]);

  // A local timeout only triggers a new read. The realm clock decides the action.
  useEffect(() => {
    if (busy || !state?.task || !state.panel) return;
    const timing = panelTiming(state.panel, state.now);
    if (!timing?.seconds) return;
    const controller = new AbortController();
    const ref = state.task.id;
    const timer = window.setTimeout(async () => {
      try {
        const result = await readWorkflow(endpoint, v24, v25, ref, false, address, controller.signal);
        if (!controller.signal.aborted) setState(previous => previous === state ? result : previous);
      } catch {
        if (!controller.signal.aborted) setNotice("Could not refresh the voting window. Check chain state before voting.");
      }
    }, Math.max(5000, (timing.seconds + 1) * 1000));
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [busy, state, endpoint, v24, v25, address]);

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try { await operation(); } catch (error) {
      setNotice(error instanceof Error ? error.message : "Workflow action failed.");
    } finally { setBusy(false); }
  }

  function load(event: FormEvent<HTMLFormElement>, project: boolean) {
    event.preventDefault();
    const ref = (project ? projectId : id).trim();
    if (!idPattern.test(ref)) { setNotice("Enter a valid 32-character ID."); return; }
    void run(async () => {
      await refresh(ref, project);
      setOpened({ id: ref, project });
      setOpenEvidence(null);
    });
  }

  async function sign(method: string, args: string[]) {
    if (!state || !task || !address) throw new Error("Connect Adena and load a bounty first.");
    assertRouteNetwork(state.network, v24, v25, mainnet);
    setNotice(`Review ${method} on ${state.network.chainId} in Adena.`);
    const params = [task.id, ...args];
    return mainnet ? callMainnetWorkflow(state.network, { caller: address, method, args: params, amount: 0 }, state)
      : callRealm(state.network, address, method, params);
  }

  async function execute(method: string, args: string[], evidence?: string, publication?: WorkflowEvidence) {
    if (!task) throw new Error("Load a bounty first.");
    const tx = await sign(method, args);
    setNotice(`Transaction ${tx} sent. Check the updated bounty state before signing again.`);
    if (publication || method === "SubmitRevision" || method === "CommitPanelVote" || method === "RevealPanelVote") {
      try {
        await publishCircuit(circuitApi, publication ? { ...publication, id: task.id, tx, address } : method === "SubmitRevision"
          ? { action: "submission", id: task.id, value: evidence, tx }
          : { action: "receipt", id: task.id, tx });
      } catch {
        setNotice(`Transaction ${tx} sent. Check the chain for confirmation before retrying publication.`);
      }
    } else if (evidence) {
      try {
        await requestJson(endpoint, { payload: { id: task.id, content: evidence, ...(method === "RequestRevision" ? { tx } : {}) } });
      } catch {
        setNotice(`Transaction ${tx} sent. Republish its evidence text once the commitment is visible.`);
      }
    }
    await refresh(task.id, false).catch(() => setNotice(`Transaction ${tx} sent. Refresh chain state before signing again.`));
  }

  function submit(event: FormEvent<HTMLFormElement>, type: "apply" | "assign" | "request" | "revision" | "recover") {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = parseSubmission(data.get("text"));
    if (!task) return;
    void run(async () => {
      if (type === "assign") {
        const wallet = String(data.get("wallet")).trim();
        const until = Math.floor(Date.parse(String(data.get("until"))) / 1000);
        if (!validGnoAddress(wallet) || wallet === task.poster || wallet === state?.config?.verifier ||
          !Number.isSafeInteger(until) || until <= now || until > task.deadline)
          throw new Error("Use a valid wallet and reserve it until a time within the submission window.");
        return execute("AssignWorker", [wallet, String(until)]);
      }
      if (!text) throw new Error("Enter evidence text.");
      if (type === "recover") {
        await requestJson(endpoint, { payload: { id: task.id, content: text } });
        if (hashSubmissionHex(text) === task.submissionHash)
          await publishCircuit(circuitApi, { action: "submission", id: task.id, value: text });
        setNotice("Published evidence matching the chain commitment.");
        return;
      }
      const hash = hashSubmissionHex(text);
      if (type === "apply") return execute("ApplyForBounty", [hash], text);
      if (type === "request") return execute("RequestRevision", [task.submissionHash, String(data.get("reason")), hash], text);
      return execute("SubmitRevision", [hash], text);
    });
  }

  function evidence(hash: string) {
    if (!task) return;
    void run(async () => {
      const data = await requestJson<{ content: string | null }>(endpoint + "?" + new URLSearchParams({ id: task.id, evidence: hash }));
      setOpenEvidence({ hash, text: data.content ?? "The committed evidence text has not been published." });
    });
  }

  function panelVote(event: FormEvent<HTMLFormElement>, reveal: boolean) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!task || !state) return;
    void run(async () => {
      // Check the phase before reading a private ballot or replacing a local copy.
      const latest = await readWorkflow(endpoint, v24, v25, task.id, false, address);
      if (latest.network.chainId !== state.network.chainId || latest.network.realm !== state.network.realm ||
          latest.task?.proposedHash !== task.proposedHash || latest.task?.disputeHash !== task.disputeHash)
        throw new Error("The dispute changed. Reload this bounty before voting.");
      setState(latest);
      if (panelVoteAction(latest, address) !== (reveal ? "reveal" : "commit"))
        throw new Error("This vote is no longer available. Check the current voting window and reviewer access.");
      const key = [state.network.chainId, state.network.realm, task.id, address].join("|");
      const backup = "rubric.panel." + key;
      if (reveal) {
        const ballot = JSON.parse(String(data.get("ballot")).trim() || localStorage.getItem(backup) || "null");
        if (!ballot || ballot.key !== key || typeof ballot.approve !== "boolean" ||
          !hashPattern.test(ballot.evidence) || !idPattern.test(ballot.nonce))
          throw new Error("The matching ballot backup is required.");
        return execute("RevealPanelVote", [String(ballot.approve), ballot.evidence, ballot.nonce]);
      }
      const text = parseSubmission(data.get("text"));
      if (!text) throw new Error("Enter evidence for the vote.");
      const approve = data.get("decision") === "approve";
      const evidence = hashSubmissionHex(text);
      const nonce = crypto.randomUUID().replaceAll("-", "");
      const digest = toHex(sha256Bytes(["rubric-panel-v1", state.network.realm, task.id, task.proposedHash, task.disputeHash,
        address, String(approve), evidence, nonce].join("|")));
      const ballot = JSON.stringify({ key, approve, evidence, nonce });
      localStorage.setItem(backup, ballot);
      try {
        await execute("CommitPanelVote", [digest]);
      } finally {
        const a = document.createElement("a");
        const url = URL.createObjectURL(new Blob([ballot], { type: "application/json" }));
        a.href = url;
        a.download = "rubric-private-ballot-" + task.id + ".json";
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    });
  }

  const task = state?.task;
  const workflow = state?.workflow;
  const now = state?.now ?? 0;
  const panel = state?.panel;
  const selected = workflow?.selected === address;
  const live = Boolean(state?.version && (mainnet || state.network.chainId !== "gnoland-1"));
  const retired = !!state && isRetiredRealm(state.network);
  const fundingError = state?.fundingError || (state?.config && v25 ? v25FundingError(state.config) : undefined)
    || (state?.config?.paused ? "New bounties are paused." : undefined);
  const poster = task?.poster === address;
  const open = Boolean(task && task.status === "OPEN" && task.deadline > now);
  const reserved = Boolean(workflow?.reservedUntil && workflow.reservedUntil > now);
  const pending = workflow?.revisions.at(-1)?.after === "";
  const quorum = state?.quorum;
  const independent = independentReviewer(state, address);
  const voteAction = panelVoteAction(state, address);

  function submitVerifierReport(event: FormEvent<HTMLFormElement>, publishOnly: boolean) {
    event.preventDefault();
    const raw = String(new FormData(event.currentTarget).get("assessment") ?? "");
    if (!task || !state || !quorum) return;
    void run(async () => {
      let input: unknown;
      try { input = JSON.parse(raw); } catch { throw new Error("Enter a valid JSON report."); }
      const parsed = verifierAssessmentSchema.safeParse(input);
      if (!parsed.success) throw new Error("Paste the assessment object from the verifier report.");
      const assessment = parsed.data;
      if (assessment.bounty !== task.id || assessment.realm !== state.network.realm ||
        assessment.chainId !== state.network.chainId || assessment.rubric !== task.rubricHash ||
        assessment.submission !== task.submissionHash) throw new Error("This assessment is for a different submission.");
      let tx: string | undefined;
      if (!publishOnly) {
        if (assessment.verifier !== address) throw new Error("Connect the wallet named in the report.");
        tx = await sign("CastVerifierVote", [
          task.submissionHash, hashVerdictHex(assessment), String(assessment.approved), String(assessment.confidence),
        ]);
      }
      try {
        await requestJson(api + "/quorum", { payload: { assessment, tx } });
        setNotice("The report matches the on-chain vote and has been published.");
      } catch (error) {
        if (!tx) throw error;
        setNotice(`Vote transaction ${tx} was sent. Recheck chain state and publish the same report after confirmation.`);
      }
      await refresh(task.id, false);
    });
  }

  return <div className="wrap dash">
    <DashboardHeader label={mainnet ? "MAINNET · REAL GNOT" : "VERSIONED ESCROW"} title="Workflow Garage" description={retired
      ? "Manage existing reservations, team shares and reviews on their original realm."
      : "Fund milestone projects, work with reservations and teams, or review a disputed bounty."}>
      {live && <button type="button" className="button outline" disabled={busy} onClick={() => void run(async () => {
        if (!state) return;
        const account = await connectWallet(state.network);
        await refresh(opened.id, opened.project, account);
        setAddress(account);
      })}>{address ? `Reconnect ${address.slice(0, 9)}…${address.slice(-4)}` : "Connect Adena"}</button>}
    </DashboardHeader>
    {mainnet && <section className="panel form">
      <h2>Mainnet · Independent escrow</h2>
      <p>Applications, invitations, team splits, milestones and revisions require independent decisions.
        Existing panels can commit and reveal votes. New panels need automated proposals, which are disabled on mainnet.</p>
      <p>Every transaction uses real GNOT. Confirm your role, storage deposit and final fee in Adena.</p>
      <div className="actions"><Link href="/mainnet/circuit">Standard AI bounties</Link>
        <Link href="/mainnet/proof">Proof Explorer</Link><Link href="/mainnet">Mainnet dashboard</Link></div>
      <MainnetReviewerCheck />
    </section>}
    {state && <p className="muted artifact-digest">{state.network.chainId} · {state.network.realm || "No realm configured"}</p>}
    <p role="status">{notice || (!state ? "Checking the configured workflow realm…" : "")}</p>
    {!state && notice && <button className="button outline" type="button" disabled={busy}
      onClick={() => void run(async () => {
        await refresh("", false);
        setOpened({ id: "", project: false });
      })}>Reload workflow search</button>}
    {retired ? <p className="message">New workflow funding has moved.{" "}
      <Link href="/v25/workflows">Open Onyx V25 workflows</Link>.</p>
      : fundingError && <p className="message">{fundingError}</p>}
    {state && !state.version && <section className="panel form">
      <h2>Workflows require the versioned realm</h2>
      <p>The configured {state.network.chainId} realm supports the standard bounty flow.</p>
      {!retired && !v24 && state.network.chainId === "onyx-1" && state.network.realm + "/v24" === onyxV24Realm && (
        <Link href="/v24/workflows" className="button primary">Open Onyx V24 workflows</Link>
      )}
      <Link href={prefix + "/circuit"} className="button primary">Open live bounties</Link>
    </section>}
    {state?.version && <div className="dash-grid">
      <div className="form">
        {live && address && state.config && state.now ? <WorkflowFunding
          key={state.network.realm + ":" + address} fundingError={fundingError}
          network={state.network} wallet={address} config={state.config} now={state.now} quorumAvailable={Boolean(state.quorumCapability)}
          onFunded={(ref, project, message) => {
            if (project) setProjectId(ref); else setId(ref);
            setOpened({ id: ref, project });
            void refresh(ref, project).then(() => setNotice(message))
              .catch(error => setNotice(`${message} ${error.message}`));
          }} /> : <section className="panel form"><h2>{retired ? "Manage existing work" : "Fund a workflow"}</h2>
            <p>{!live ? "Funding is unavailable on this read-only realm."
              : retired || fundingError ? "Connect Adena to manage existing work or recover saved criteria."
              : "Connect Adena to create a project, assign contributors or fund a bounty."}</p></section>}
        <section className="panel form">
          <h2>Look up a project or bounty</h2>
          <form className="form" onSubmit={e => load(e, false)}>
            <label>Bounty ID<input value={id} maxLength={32} onChange={e => setId(e.target.value)} /></label>
            <button className="button outline" type="submit" disabled={busy || !id}>Load bounty</button>
          </form>
          <form className="form" onSubmit={e => load(e, true)}>
            <label>Milestone project ID<input value={projectId} maxLength={32} onChange={e => setProjectId(e.target.value)} /></label>
            <button className="button outline" type="submit" disabled={busy || !projectId}>Load project</button>
          </form>
        </section>
      </div>
      <div className="form">
        {state.project && <section className="panel form">
          <h2>Milestone Manager</h2>
          <p>{gnot(state.project.total)} GNOT funded · {state.project.sequential ? "Sequential" : "Independent"} release</p>
          <MilestoneProgressViz
            milestones={state.project.milestones.map((part, index) => ({
              index,
              title: `Milestone ${index + 1}`,
              amountLabel: `${gnot(part.amount)} GNOT`,
              status: part.status,
              deadlineLabel: timestamp(part.deadline),
            }))}
          />
          <ol>{state.project.milestones.map(part => <li key={part.id}>
            <Link href={`${prefix}/${mainnet ? "workflows" : "circuit"}?id=${part.id}`}>{part.status} · {gnot(part.amount)} GNOT</Link>
            <p>Due {timestamp(part.deadline)}</p>
          </li>)}</ol>
        </section>}
        {task && <section className="panel form">
          <h2>{workflow ? "Bounty workflow" : "Bounty"}</h2>
          <p className="artifact-digest">{task.id}</p>
          <p>{task.status} · {gnot(task.amount)} GNOT · Due {timestamp(task.deadline)}</p>
          <Link href={`${prefix}/circuit?id=${task.id}`}>Open standard evidence and settlement controls</Link>
          {mainnet && <MainnetWorkflowControls key={task.id + address + task.submissionHash} state={state}
            address={address} busy={busy} onAction={(method, args, publication) =>
              void run(() => execute(method, args, undefined, publication))} />}
          {quorum && <section className="form">
            <h3>Verifier quorum</h3>
            <QuorumProgressViz
              verifiers={quorum.members}
              threshold={quorum.threshold}
              votes={quorum.votes.map(v => ({ verifier: v.verifier, verdict: v.approved ? "Approved" : "Rejected" }))}
              challengeWindowLabel={`Vote until ${timestamp(quorum.voteUntil)} · ${quorum.challengeSeconds / 3600}h challenge`}
            />
            <p>{quorum.threshold} of 3 signatures required · Voting closes {timestamp(quorum.voteUntil)} · {quorum.challengeSeconds / 3600}h challenge</p>
            <ul>{quorum.members.map(wallet => {
              const verdict = quorum.votes.find(vote => vote.verifier === wallet);
              return <li key={wallet} className="artifact-digest">
                <Link href={`${api}/quorum?wallet=${wallet}`}>{wallet}</Link> · {verdict ? verdict.approved ? "Approved" : "Rejected" : "Awaiting vote"}
              </li>;
            })}</ul>
            <Link href={`${api}/quorum?id=${task.id}`}>Read committed verifier evidence</Link>
            {quorum.referable && live && address && <button className="button outline" type="button" disabled={busy}
              onClick={() => void run(async () => {
                const tx = await sign("ReferVerifierQuorum", []);
                if (tx) await publishCircuit(circuitApi, { action: "receipt", id: task.id, tx });
                await refresh(task.id, false);
              })}>Refer to independent review</button>}
            {live && quorum.members.includes(address) && task.status === "SUBMITTED" &&
              now < quorum.voteUntil && !quorum.votes.some(vote => vote.verifier === address) &&
              <form className="form" onSubmit={event => submitVerifierReport(event, false)}>
                <label>Prepared verifier report JSON<textarea name="assessment" rows={4} maxLength={22000} required /></label>
                <button className="button primary" disabled={busy}>Sign verifier vote in Adena</button>
              </form>}
            {quorum.votes.length > 0 && <details><summary>Publish a committed verifier report</summary>
              <form className="form" onSubmit={event => submitVerifierReport(event, true)}>
                <label>Original verifier report JSON<textarea name="assessment" rows={4} maxLength={22000} required /></label>
                <button className="button outline" disabled={busy}>Publish matching report</button>
              </form>
            </details>}
          </section>}
          {workflow && <>
            <h3>{workflow.mode === "team" ? "Team escrow" : "Participation"}</h3>
            <p>{workflow.mode}</p>
            {workflow.selected && <p>{mainnet ? <code>{workflow.selected}</code> : <Link href={`${prefix}/passport/${workflow.selected}`}>{workflow.selected}</Link>} ·
              {workflow.accepted ? " accepted" : " awaiting acceptance"} until {timestamp(workflow.reservedUntil)}</p>}
            {workflow.applications.length > 0 && <ul className="form">{workflow.applications.map(app => <li key={app.wallet}>
              {mainnet ? <code>{app.wallet}</code> : <Link href={`${prefix}/passport/${app.wallet}`}>{app.wallet}</Link>} · {app.status}
              <button className="button outline" type="button" onClick={() => evidence(app.proposal)} disabled={busy}>Read proposal</button>
              {open && address && app.status === "pending" && (poster || app.wallet === address) &&
                !(reserved && workflow.selected === app.wallet) && <button className="button outline" type="button"
                  onClick={() => void run(() => execute("CloseApplication", [app.wallet]))} disabled={busy}>{poster ? "Reject" : "Withdraw"}</button>}
            </li>)}</ul>}
            {open && address && workflow.mode === "selection" && !poster && address !== state.config?.verifier && !workflow.applications.some(app => app.wallet === address) &&
              <form className="form" onSubmit={e => submit(e, "apply")}>
                <label>Public proposal and relevant skills<textarea name="text" maxLength={1400} required /></label>
                <button className="button primary" disabled={busy}>Apply with Adena</button>
              </form>}
            {open && poster && !reserved && ["selection", "invitation"].includes(workflow.mode) &&
              <form className="form" onSubmit={e => submit(e, "assign")}>
                <label>Worker wallet{workflow.mode === "selection" ? <select name="wallet" required>
                  <option value="">Choose applicant</option>{workflow.applications.filter(app => app.status === "pending")
                    .map(app => <option key={app.wallet}>{app.wallet}</option>)}
                </select> : <input name="wallet" maxLength={40} required />}</label>
                <label>Reservation expires (local time)<input type="datetime-local" name="until" required /></label>
                <button className="button primary" disabled={busy}>Reserve assignment</button>
              </form>}
            {open && address && reserved && selected && !workflow.accepted &&
              <button type="button" className="button primary" disabled={busy} onClick={() => void run(() => execute("AcceptAssignment", []))}>Accept assignment</button>}
            {open && address && workflow.selected && (selected || poster && (!reserved || !workflow.accepted)) &&
              <button type="button" className="button outline" disabled={busy} onClick={() => void run(() => execute("ReleaseAssignment", []))}>Release reservation</button>}
            {workflow.shares.length > 0 && <>
              <p>All invited contributors must accept their sealed shares before the lead can submit.</p>
              <ul>{workflow.shares.map(share => <li key={share.wallet}>
                {mainnet ? <code>{share.wallet}</code> : <Link href={`${prefix}/passport/${share.wallet}`}>{share.wallet}</Link>} · {gnot(share.amount)} GNOT ·
                {workflow.teamAccepted.includes(share.wallet) ? " accepted" : " awaiting consent"}
              </li>)}</ul>
              {open && workflow.shares.some(share => share.wallet === address) &&
                <button className="button outline" type="button" disabled={busy} onClick={() => void run(() =>
                  execute("SetTeamAcceptance", [String(!workflow.teamAccepted.includes(address))]))}>
                  {workflow.teamAccepted.includes(address) ? "Withdraw team consent" : "Accept my team share"}
                </button>}
            </>}
            {workflow.maxRevisions > 0 && <>
              <h3>Revision history</h3>
              <p>{workflow.revisions.length} of {workflow.maxRevisions} requested · Revision by {timestamp(workflow.revisionUntil)} · Review by {timestamp(workflow.reviewUntil)}</p>
              <ol>{workflow.revisions.map(revision => <li key={revision.before}>
                <p>{revision.reason} · {revision.after ? "Resubmitted for review" : "Waiting for revision"}</p>
                {[["Original evidence", revision.before], ["Reviewer reason", revision.detail], ["Updated evidence", revision.after]]
                  .filter(([, hash]) => hash).map(([label, hash]) => <button key={label} className="button outline" type="button"
                    onClick={() => evidence(hash)} disabled={busy}>{label}</button>)}
              </li>)}</ol>
              {task.status === "HELD" && now < workflow.revisionUntil && independent && !pending && workflow.revisions.length < workflow.maxRevisions &&
                <form className="form" onSubmit={e => submit(e, "request")}>
                  <label>Revision reason<select name="reason">
                    {["requirements", "evidence"].filter(reason => workflow.revisionReasons === "both" || workflow.revisionReasons === reason)
                      .map(reason => <option key={reason}>{reason}</option>)}
                  </select></label>
                  <label>Public reviewer feedback<textarea name="text" required maxLength={1400} /></label>
                  <button className="button primary" disabled={busy}>Request revision</button>
                </form>}
              {task.status === "HELD" && pending && now < workflow.revisionUntil && task.worker === address &&
                <form className="form" onSubmit={e => submit(e, "revision")}>
                  <label>Revised public submission<textarea name="text" required maxLength={16000} /></label>
                  <button className="button primary" disabled={busy}>Submit revision</button>
                </form>}
            </>}
            {openEvidence && <pre tabIndex={0} aria-label={`Evidence ${openEvidence.hash}`}>{openEvidence.text}</pre>}
            {live && (workflow.applications.length > 0 || workflow.revisions.length > 0) && <details>
              <summary>Republish text matching a commitment</summary>
              <form className="form" onSubmit={e => submit(e, "recover")}>
                <label>Exact evidence text<textarea name="text" maxLength={16000} required /></label>
                <button className="button outline" disabled={busy}>Republish evidence</button>
              </form>
            </details>}
          </>}
          {panel && <>
            <h3>Stewards Room</h3>
            <PanelProgress panel={panel} task={task} observedAt={now} live passportBase={mainnet ? undefined : prefix + "/passport"} />
            {voteAction === "commit" &&
              <form key={"commit" + task.id + address} className="form" onSubmit={e => panelVote(e, false)}>
                <label>Vote<select name="decision"><option value="approve">Approve payout</option><option value="reject">Refund escrow</option></select></label>
                <label>Evidence text to commit<textarea name="text" maxLength={1400} required /></label>
                <button className="button primary" disabled={busy}>Commit vote and save private ballot</button>
              </form>}
            {voteAction === "reveal" &&
              <form key={"reveal" + task.id + address} className="form" onSubmit={e => panelVote(e, true)}>
                <label>Ballot backup (leave blank to use this browser’s ballot)<textarea name="ballot" maxLength={1500} /></label>
                <button className="button primary" disabled={busy}>Reveal vote</button>
              </form>}
          </>}
          <button className="button outline" type="button" disabled={busy} onClick={() => void run(() => refresh(task.id, false))}>Refresh chain state</button>
        </section>}
      </div>
    </div>}
  </div>;
}
