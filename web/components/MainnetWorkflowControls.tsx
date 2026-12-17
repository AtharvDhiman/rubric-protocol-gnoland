"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { gnot, parseSubmission } from "@/lib/circuit";
import { validGnoAddress } from "@/lib/adena";
import { assertRouteNetwork } from "@/lib/realm-paths";
import { requestJson } from "@/lib/wallet-web";
import { hashSubmissionHex, hashVerdictHex } from "@/lib/hash";
import { isWorkflowTask, workflowReviewer, type WorkflowState } from "@/lib/mainnet-workflow";
import {
  buildReviewedVerdict, challengeHash, decisionApproves, reviewHoldHash, validateDecision, validateReviewHoldReason,
} from "@/lib/review";

export type WorkflowEvidence = { action: "review" | "hold" | "challenge" | "submission" | "receipt"; value?: unknown };

export function MainnetReviewerCheck() {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState("");
  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wallet = String(new FormData(event.currentTarget).get("wallet") ?? "").trim();
    if (checking) return;
    if (!validGnoAddress(wallet)) return setResult("Enter a valid public Gno.land address.");
    setChecking(true);
    setResult("");
    try {
      const current = await requestJson<WorkflowState>("/api/mainnet/workflows?viewer=" + wallet);
      assertRouteNetwork(current.network, false, false, true);
      const config = current.config;
      if (!config || current.viewer !== wallet || typeof current.reviewer !== "boolean")
        throw new Error("Mainnet reviewer status is unavailable.");
      setResult(!current.reviewer ? "No active mainnet reviewer grant for this address." :
        [config.admin, config.verifier, config.feeRecipient].includes(wallet) ?
          "This wallet has an operator role and cannot independently review work." :
          "Active mainnet reviewer. Eligibility still depends on involvement in the specific bounty.");
    } catch {
      setResult("Could not verify mainnet reviewer access. Retry before funding.");
    } finally { setChecking(false); }
  }
  return <details>
    <summary>Check reviewer access without connecting a wallet</summary>
    <form className="form" onSubmit={check}>
      <label>Public reviewer address<input autoComplete="off" name="wallet" required maxLength={40}
        readOnly={checking} onChange={() => setResult("")} /></label>
      <button className="button outline" type="submit" disabled={checking}>{checking ? "Checking…" : "Check reviewer"}</button>
      {result && <p role="status">{result}</p>}
    </form>
  </details>;
}

export function MainnetWorkflowControls({ state, address, busy, onAction }: {
  state: WorkflowState; address: string; busy: boolean;
  onAction: (method: string, args: string[], evidence: WorkflowEvidence) => void;
}) {
  const [error, setError] = useState("");
  const { task, config, now, details, workflow, quorum } = state;
  if (!task || !config || !now || !details || !isWorkflowTask(state)) return null;
  const poster = task.poster === address;
  const open = task.status === "OPEN" && now < task.deadline;
  const reserved = !!workflow?.accepted && now < workflow.reservedUntil;
  const teamReady = !!workflow?.shares.length && workflow.shares.every(share => workflow.teamAccepted.includes(share.wallet));
  const maySubmit = open && details.unlocked && !poster && address !== config.verifier && !quorum?.members.includes(address) &&
    !task.panelSize && (!task.challenge || !!quorum) &&
    (!workflow || workflow.mode === "open" || (workflow.mode === "team"
      ? teamReady && workflow.shares[0]?.wallet === address : reserved && workflow.selected === address));
  const inReview = now < task.deadline + config.grace;
  const reviewer = inReview && workflowReviewer(state, address);
  const pending = workflow?.revisions.at(-1)?.after === "";
  const human = reviewer && (task.status === "HELD" && (!pending || now >= workflow!.revisionUntil) ||
    task.status === "DISPUTED" && !task.panelSize);
  const canDecide = human && (task.status === "DISPUTED" ? !!details.dispute :
    !!details.hold || !!workflow?.revisions.at(-1)?.after);
  const { rubric, submission } = details;
  const fee = Math.floor(task.amount * config.feeBps / 10000);
  const final = task.status === "REFUNDED" || task.status === "SETTLED";

  function send(event: FormEvent<HTMLFormElement>, method: "SubmitWork" | "OpenDispute" | "RecordHold" | "RecordVerdict") {
    event.preventDefault();
    setError("");
    if (!task || !rubric && method !== "OpenDispute") return;
    const form = new FormData(event.currentTarget);
    if (method === "SubmitWork") {
      const work = parseSubmission(form.get("text"));
      if (!work) return setError("Enter the public work to commit.");
      return onAction(method, [hashSubmissionHex(work)], { action: "submission", value: work });
    }
    if (method === "RecordVerdict" && rubric) {
      const result = validateDecision({
        clauses: rubric.clauses.map((_, index) => ({
          index, passed: form.get("pass" + index) === "yes", reason: form.get("reason" + index),
        })), summary: form.get("summary"),
      }, rubric.clauses.length);
      if (!result.ok) return setError(result.error);
      const approved = decisionApproves(result.value);
      if (pending && approved) return setError("The pending revision cannot be approved. Only a justified refund is possible after expiry.");
      const verdict = buildReviewedVerdict({ decision: result.value, reviewerAddress: address, rubricTitle: rubric.title,
        clauseCount: rubric.clauses.length, outcome: approved ? "approved" : "rejected" });
      return onAction(method, [task.submissionHash, hashVerdictHex(verdict), String(approved), "100"],
        { action: "review", value: result.value });
    }
    const reason = validateReviewHoldReason(form.get("reason"));
    if (!reason) return setError("Give a public reason within 600 characters.");
    if (method === "RecordHold") return onAction(method, [task.submissionHash, reviewHoldHash(reason)], { action: "hold", value: reason });
    if (method === "OpenDispute" && task.proposedHash) return onAction(method, [task.proposedHash,
      challengeHash(state.network.chainId, state.network.realm, task.id, task.proposedHash, reason)],
      { action: "challenge", value: reason });
  }

  return <section className="form" aria-label="Mainnet workflow decisions">
    {details.projectId && <Link href={"/mainnet/workflows?project=" + details.projectId}>View all project milestones</Link>}
    <h3>{rubric?.title ?? "Sealed criteria"}</h3>
    {rubric ? <ol>{rubric.clauses.map((clause, i) => <li key={i}>{clause}</li>)}</ol> :
      <p>The committed criteria must be published before work or review.</p>}
    <p>Approval pays {gnot(task.amount - fee)} GNOT to the worker or team and {gnot(fee)} GNOT in protocol fees.
      Rejection returns {gnot(task.amount)} GNOT to the creator.</p>
    {submission && <details open><summary>Submission matching the on-chain hash</summary><pre>{submission}</pre></details>}
    {details.hold && <p>Hold · {details.hold}</p>}
    {details.dispute && <p>Dispute · {details.dispute}</p>}
    {final ? <Link href={"/mainnet/proof/" + task.id}>Open mainnet proof</Link> : <>
      <p>Work and review reasons are public. Unresolved submissions can be reclaimed from{" "}
        {new Date((task.deadline + config.grace) * 1000).toLocaleString()}.</p>
      {!details.unlocked && open && <p>Settle the previous milestone before submitting.</p>}
      {open && task.challenge && !quorum && <p>This escrow needs a verifier proposal. Automated proposals are unavailable for this workflow.</p>}
      {!address && <p>Connect Adena to check your available actions.</p>}
      {address && maySubmit && rubric && <form className="form" onSubmit={event => send(event, "SubmitWork")}>
        <label>Public work<textarea name="text" required maxLength={16000} rows={5} /></label>
        <button className="button primary" disabled={busy}>Review mainnet submission</button>
      </form>}
      {task.status === "SUBMITTED" && !quorum && !task.challenge &&
        (reviewer && rubric && submission ? <form className="form" onSubmit={event => send(event, "RecordHold")}>
          <label>Public reason for independent review<textarea name="reason" maxLength={600} required /></label>
          <button className="button outline" disabled={busy}>Place on hold for review</button>
        </form> : <p>An independent authorized reviewer must place the committed work on hold before deciding.</p>)}
      {human && (!canDecide || !rubric || !submission) && <p>Publish the matching submission and review evidence to enable a decision.</p>}
      {canDecide && rubric && submission && <form className="form" onSubmit={event => send(event, "RecordVerdict")}>
        <h3>Independent decision</h3>
        <p>Every requirement must pass for payout. A failed requirement refunds the creator. Settlement is immediate.</p>
        {rubric.clauses.map((clause, i) => <fieldset className="form" key={i}>
          <legend>{clause}</legend>
          <label>Finding<select name={"pass" + i} required defaultValue="">
            <option value="" disabled>Select finding</option><option value="yes">Pass</option><option value="no">Fail</option>
          </select></label>
          <label>Public reason<textarea name={"reason" + i} maxLength={400} required /></label>
        </fieldset>)}
        <label>Public summary<textarea name="summary" required maxLength={600} /></label>
        <button className="button primary" disabled={busy}>Review and settle in Adena</button>
      </form>}
      {task.status === "PROPOSED" && task.challengeUntil && task.proposedHash && <>
        <p>Proposed {task.proposedApproved ? "payout" : "refund"} · Challenge deadline {new Date(task.challengeUntil * 1000).toLocaleString()}</p>
        {address && (now >= task.challengeUntil ?
          <button type="button" className="button primary" disabled={busy}
            onClick={() => onAction("FinalizeVerdict", [task.proposedHash!], { action: "receipt" })}>Finalize proposed decision</button>
          : (task.proposedApproved ? poster : task.worker === address) && <form className="form" onSubmit={event => send(event, "OpenDispute")}>
            <label>Public reason for challenge<textarea name="reason" required maxLength={600} /></label>
            <button className="button outline" disabled={busy}>Challenge proposal</button>
          </form>)}
      </>}
      {poster && open && !reserved && !teamReady && <button className="button outline" disabled={busy} type="button"
        onClick={() => onAction("CancelBounty", [], { action: "receipt" })}>Cancel open bounty and refund</button>}
      {poster && (task.status === "OPEN" ? now >= task.deadline : task.status !== "PROPOSED" && !inReview) &&
        <button className="button outline" disabled={busy} type="button"
          onClick={() => onAction("Reclaim", [], { action: "receipt" })}>Reclaim expired escrow</button>}
      {error && <p role="alert">{error}</p>}
    </>}
  </section>;
}
