"use client";

import { useState, type FormEvent } from "react";
import { addressPattern, parseRubric, toUgnot, type CircuitNetwork, type RealmConfig } from "@/lib/circuit";
import { callRealm } from "@/lib/adena";
import { categories, hashRubricHex } from "@/lib/hash";
import { requestJson } from "@/lib/wallet-web";

const newId = () => crypto.randomUUID().replaceAll("-", "");

export async function publishCircuit(payload: unknown) {
  let failure: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await requestJson("/api/circuit", { payload });
    } catch (error) {
      failure = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1250));
    }
  }
  throw failure;
}

export function WorkflowFunding({
  network, wallet, config, now, onFunded, quorumAvailable,
}: {
  network: CircuitNetwork; wallet: string; config: RealmConfig; now: number;
  quorumAvailable?: boolean;
  onFunded: (id: string, project: boolean, message: string) => void;
}) {
  const [mode, setMode] = useState("selection");
  const [count, setCount] = useState(2);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const project = mode === "milestones";

  async function fund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    const id = newId();
    let transaction: string | undefined;
    try {
      const length = project ? count : 1;
      const milestones = Array.from({ length }, (_, i) => {
        const rubric = parseRubric({ title: value(`title-${i}`), category: value("category"), clauses: value(`criteria-${i}`).split("\n") });
        const deadline = Math.floor(Date.parse(value(`deadline-${i}`)) / 1000);
        const bounty = toUgnot(value(`bounty-${i}`));
        if (!rubric || !bounty || !Number.isSafeInteger(deadline) || deadline <= now || deadline > now + 30 * 86400)
          throw new Error("Each bounty needs a valid rubric, funded amount and deadline within 30 days.");
        return { id: project ? newId() : id, rubric, deadline, bounty, hash: hashRubricHex(rubric) };
      });
      const total = milestones.reduce((sum, entry) => sum + entry.bounty, 0);
      if (total > config.maxBounty) throw new Error("Total escrow exceeds the configured bounty cap.");
      const [first] = milestones;
      let method = "SealWorkflow";
      let args = [id, first.hash, String(first.deadline), String(first.bounty)];
      if (project) {
        if (fields.has("sequential") && milestones.some((entry, index) => index > 0 && entry.deadline <= milestones[index - 1].deadline))
          throw new Error("Sequential milestone deadlines must increase in order.");
        method = "SealProject";
        const plan = milestones.map(entry => `${entry.id}:${entry.hash}:${entry.deadline}:${entry.bounty}`).join(",");
        args = [id, plan, String(fields.has("sequential")), String(fields.has("challenge"))];
      } else if (mode === "quorum") {
        const members = value("verifiers").split(/[,\s]+/).filter(Boolean);
        if (!quorumAvailable || members.length !== 3 || members.some(member => !addressPattern.test(member)) ||
          new Set(members).size !== 3) throw new Error("Provide three distinct registered verifier wallets.");
        method = "SealWithQuorum";
        args.push(members.join(","), value("threshold"), String(Number(value("window")) * 3600));
      } else if (mode === "panel") {
        method = "SealWithPanel";
        const members = value("reviewers").split(/[,\s]+/).filter(Boolean);
        const quorum = Number(value("quorum"));
        if (members.length < 3 || members.length > 5 || quorum <= members.length / 2 || quorum > members.length ||
          !Number.isInteger(quorum) || members.some(member => !addressPattern.test(member)) || new Set(members).size !== members.length)
          throw new Error("Choose three to five valid reviewer wallets and a majority quorum.");
        args.push(members.join(","), String(quorum));
      } else {
        const revisions = Number(value("revisions"));
        const until = revisions ? Math.floor(Date.parse(value("revisionDeadline")) / 1000) : 0;
        if (revisions && (!Number.isSafeInteger(until) || until <= first.deadline || until > first.deadline + config.grace - 86400))
          throw new Error("The revision deadline must leave at least one day for independent review.");
        const shares = mode === "team" ? value("shares").split("\n").filter(row => row.trim()).map(row => {
          const [account, amount, extra] = row.trim().split(/\s+/);
          const ugnot = toUgnot(amount ?? "");
          if (!addressPattern.test(account) || !ugnot || extra) throw new Error("Enter one wallet and GNOT amount per share.");
          return { account, ugnot };
        }) : [];
        if (mode === "team" && (shares.length < 2 || shares.length > 5 ||
          new Set(shares.map(part => part.account)).size !== shares.length ||
          shares.reduce((sum, part) => sum + part.ugnot, 0) !== total - Math.floor(total * config.feeBps / 10000)))
          throw new Error("Enter two to five unique team shares that equal escrow minus the exact protocol fee.");
        args.push(mode, String(revisions), String(until), revisions ? value("revisionReasons") : "",
          shares.map(part => `${part.account}:${part.ugnot}`).join(","));
      }
      // Retain recovery material before opening the wallet. A successful tx and failed mirror upload can be retried.
      localStorage.setItem("rubric.workflow-recovery", JSON.stringify({ id, project, milestones }));
      transaction = await callRealm(network, wallet, method, args, total);
      for (const entry of milestones)
        await publishCircuit({ action: "rubric", id: entry.id, value: entry.rubric, tx: transaction });
      onFunded(id, project, "Escrow confirmed and criteria published.");
    } catch (error) {
      const issue = error instanceof Error ? error.message : "Funding could not be completed.";
      setMessage(transaction ? `${issue} Transaction ${transaction} was sent for ${id}. Recover the saved criteria before trying to fund again.` : issue);
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (busy) return;
    setBusy(true);
    try {
      const previous = JSON.parse(localStorage.getItem("rubric.workflow-recovery") || "null");
      if (!previous) throw new Error("No saved funding draft is available on this device.");
      for (const item of previous.milestones) await publishCircuit({ action: "rubric", id: item.id, value: item.rubric });
      onFunded(previous.id, previous.project, "Recovered criteria matching the confirmed on-chain commitments.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not recover the criteria.");
    } finally { setBusy(false); }
  }

  return <section className="panel form">
    <h2>Fund a bounty or milestone project</h2>
    <form className="form" onSubmit={fund}>
      <label>Participation or escrow type<select value={mode} onChange={e => setMode(e.target.value)} disabled={busy}>
        <option value="selection">Open applications with creator selection</option>
        <option value="invitation">Invitation and protected reservation</option>
        <option value="open">Open to any worker</option>
        <option value="team">Team with exact payout splits</option>
        <option value="milestones">Milestone project</option>
        <option value="panel">Bounty with a fixed dispute panel</option>
        {quorumAvailable && <option value="quorum">Bounty with independent verifier signatures</option>}
      </select></label>
      <label>Category<select name="category">{categories.map(category => <option key={category}>{category}</option>)}</select></label>
      {project && <>
        <label>Milestones<select value={count} onChange={e => setCount(Number(e.target.value))}>{[2, 3, 4, 5, 6].map(n => <option key={n}>{n}</option>)}</select></label>
        <label><input type="checkbox" name="sequential" defaultChecked /> Previous milestone must settle before the next submission</label>
        <label><input type="checkbox" name="challenge" /> Give automated proposals a challenge window</label>
      </>}
      {Array.from({ length: project ? count : 1 }, (_, i) => <fieldset className="form" key={i}>
        <legend>{project ? `Milestone ${i + 1}` : "Sealed terms"}</legend>
        <label>Title<input name={`title-${i}`} maxLength={120} required /></label>
        <label>Mandatory criteria, one per line<textarea name={`criteria-${i}`} maxLength={2240} rows={3} required /></label>
        <label>Escrow amount (GNOT)<input name={`bounty-${i}`} inputMode="decimal" required /></label>
        <label>Submission deadline (local time)<input type="datetime-local" name={`deadline-${i}`} required /></label>
      </fieldset>)}
      {mode === "team" && <label>Fixed payout shares, one wallet and GNOT amount per line. The first wallet submits.
        <textarea name="shares" maxLength={270} rows={3} required />
      </label>}
      {mode === "panel" && <>
        <label>Three to five approved reviewer wallets<input name="reviewers" maxLength={220} required /></label>
        <label>Required majority<input name="quorum" type="number" min={2} max={5} defaultValue={2} required /></label>
      </>}
      {mode === "quorum" && <>
        <label>Three registered verifier wallets<input name="verifiers" maxLength={135} required /></label>
        <label>Agreement threshold<select name="threshold"><option value="2">Two of three</option><option value="3">Three of three</option></select></label>
        <label>Challenge window<select name="window" defaultValue="24"><option value="6">6 hours</option><option value="24">24 hours</option><option value="48">48 hours</option></select></label>
      </>}
      {!project && mode !== "panel" && mode !== "quorum" && <details>
        <summary>Optional independent revisions</summary>
        <label>Maximum revisions<select name="revisions" defaultValue="0">{[0, 1, 2, 3].map(n => <option key={n}>{n}</option>)}</select></label>
        <label>Revision deadline (local time)<input name="revisionDeadline" type="datetime-local" /></label>
        <label>Allowed reasons<select name="revisionReasons"><option value="both">Evidence or requirements</option><option value="evidence">Evidence</option><option value="requirements">Requirements</option></select></label>
        <p>Escrow with revisions requires an independent reviewer’s final decision.</p>
      </details>}
      <button type="submit" className="button primary" disabled={busy || config.paused}>{busy ? "Waiting for confirmation…" : "Approve terms and fund in Adena"}</button>
    </form>
    <button type="button" className="button outline" disabled={busy} onClick={restore}>Recover saved criteria</button>
    <p role="status">{message}</p>
  </section>;
}
