import * as z from "zod";
import { addressPattern, hashPattern, legacyPanelCommitSeconds, testPanelCommitSeconds } from "./circuit";
import { onyxV24Realm } from "./onyx-v24";
import { hashVerdictHex } from "./hash";
import type { ProofBundle } from "./proof";

const digest = z.string().regex(hashPattern);
const decisionSchema = z.strictObject({
  policy: z.literal("rubric-panel-v1"),
  approved: z.boolean(),
  proposal: digest,
  dispute: digest,
  quorum: z.number().int().min(2).max(5),
  votes: z.array(z.strictObject({
    reviewer: z.string().regex(addressPattern), approved: z.boolean(), evidence: digest,
  })).min(2).max(5),
});

// Check consistency offline. Only an independent realm read can authenticate
// the member list and confirm that Gno accepted each commit and reveal.
export function verifyPanelEvidence({ task, panel, network, receipts, evidence }: ProofBundle) {
  const events = receipts.filter(r => r.method === "CommitPanelVote" || r.method === "RevealPanelVote");
  // Older exports for undisputed bounties (including cancellations) omitted the panel.
  if (!panel) return !events.length && task.method !== "panel" && !(task.panelSize && task.disputeHash);
  const { members, quorum, commitUntil, revealUntil } = panel;
  const seconds = panel.commitSeconds ?? legacyPanelCommitSeconds;
  const fastNetwork = network.chainId === "dev" || (network.chainId === "onyx-1" &&
    network.realm !== onyxV24Realm && network.realm !== onyxV24Realm.replace(/\/v24$/, ""));
  if (seconds !== legacyPanelCommitSeconds && !(fastNetwork && seconds === testPanelCommitSeconds)) return false;
  if (panel.status !== task.status || members.length !== task.panelSize ||
      new Set(members.map(m => m.wallet)).size !== members.length ||
      quorum <= members.length / 2 || quorum > members.length || revealUntil <= commitUntil ||
      Boolean(task.disputeHash) !== (commitUntil > 0)) return false;
  if (!task.disputeHash) return !events.length && task.method !== "panel" && members.every(m => !m.committed && !m.revealed);

  const dispute = receipts.find(r => r.method === "OpenDispute" && r.task === task.id && r.commitment === task.disputeHash);
  if (!dispute || Math.floor(dispute.time / 1000) + seconds !== commitUntil) return false;
  const commits = new Map<string, string>();
  const reveals = new Map<string, string>();
  for (const row of events) {
    const at = Math.floor(row.time / 1000);
    const commit = row.method === "CommitPanelVote";
    const index = commit ? commits : reveals;
    if (row.task !== task.id || !hashPattern.test(row.commitment) ||
        !members.some(m => m.wallet === row.signer) || index.has(row.signer) ||
        row.height < dispute.height || row.time < dispute.time ||
        (commit ? at >= commitUntil : at < commitUntil || at >= revealUntil)) return false;
    index.set(row.signer, row.commitment);
  }
  if (members.some(m => m.committed !== commits.has(m.wallet) || m.revealed !== reveals.has(m.wallet) ||
      (m.revealed && !m.committed))) return false;
  if (task.method !== "panel") return task.status === "DISPUTED" || task.method === "expiry";

  const parsed = decisionSchema.safeParse(evidence.verdict);
  if (!parsed.success || !["SETTLED", "REFUNDED"].includes(task.status)) return false;
  const decision = parsed.data;
  const finalReveal = events.find(r => r.method === "RevealPanelVote" && r.signer === task.signer);
  if (!finalReveal || !receipts.some(r => r.method === "RecordVerdict" && r.task === task.id &&
      r.hash === finalReveal.hash && r.height === finalReveal.height && r.time === finalReveal.time &&
      r.commitment === task.verdictHash)) return false;
  // The realm omits reviewers revoked before settlement from its decision.
  // Their earlier receipts remain part of the public participation history.
  return decision.proposal === task.proposedHash && decision.dispute === task.disputeHash &&
    decision.quorum === quorum && decision.approved === (task.status === "SETTLED") &&
    new Set(decision.votes.map(v => v.reviewer)).size === decision.votes.length &&
    decision.votes.every(v => reveals.get(v.reviewer) === v.evidence) &&
    decision.votes.some(v => v.reviewer === task.signer && v.approved === decision.approved) &&
    decision.votes.filter(v => v.approved === decision.approved).length >= quorum &&
    hashVerdictHex(decision) === task.verdictHash;
}
