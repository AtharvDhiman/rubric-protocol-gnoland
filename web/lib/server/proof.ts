import { network, scope, getTask, getSettings, chainHead, getPanel, getPanelVerdict, getWorkflow, getQuorumTranscript, getVerifierQuorum } from "./chain";
import { disputes, holdNotes, readEvidence, receipts } from "./storage";
import { confirmReceipts, matchesProofEvent } from "./receipts";
import { holdAssessmentDigest, proofNoteLimit, proofReceiptLimit, type ProofBundle } from "../proof";
import { quorumHoldReason, verifierAssessmentSchema } from "../quorum";
import { reviewHoldHash } from "../review";

export async function chainProof(id: string): Promise<ProofBundle | null> {
  const task = await getTask(id);
  if (!task) return null;
  const key = scope();
  const [head, config, events, rubric, submission, savedHold, verdict, notes, requests, proposal, dispute, workflow, quorum, transcript, panel] = await Promise.all([
    chainHead(),
    getSettings(),
    receipts(key, id),
    readEvidence(key, id, "rubric", task.rubricHash),
    readEvidence(key, id, "submission", task.submissionHash),
    readEvidence(key, id, "hold", task.holdHash),
    task.method === "panel" ? getPanelVerdict(id).catch(() => null) : readEvidence(key, id, "verdict", task.verdictHash),
    task.holdHash ? holdNotes(key, id, proofNoteLimit) : [],
    task.holdHash ? disputes(key, id) : [],
    task.proposedHash ? readEvidence(key, id, "verdict", task.proposedHash) : null,
    task.disputeHash ? readEvidence(key, id, "hold", task.disputeHash) : null,
    task.participation ? getWorkflow(id) : null,
    task.quorumThreshold ? getVerifierQuorum(id) : null,
    task.quorumThreshold && task.proposedHash ? getQuorumTranscript(id) : null,
    task.panelSize ? getPanel(id) : null,
  ]);
  if (task.panelSize && (panel?.status !== task.status || panel.commitSeconds !== config.panelCommitSeconds))
    throw new Error("Panel changed while reading proof. Refresh to retry.");
  const hold = savedHold ?? (task.quorumThreshold && task.holdHash === reviewHoldHash(quorumHoldReason) ? quorumHoldReason : null);
  const quorumAssessments = (await Promise.all((quorum?.votes ?? []).map(async vote =>
    verifierAssessmentSchema.safeParse(await readEvidence(key, id, "verdict", vote.evidence)))))
    .flatMap(item => item.success ? [item.data] : []);
  const digest = holdAssessmentDigest(hold, task.holdHash);
  const assessment = digest ? await readEvidence(key, id, "verdict", digest) : null;
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    network: { ...network(), rpc: head.rpc },
    task,
    feeBps: config.feeBps,
    evidence: {
      rubric, submission, hold, verdict: task.method === "quorum" ? transcript : verdict,
      assessment, proposal: transcript ?? proposal, dispute,
    },
    receipts: events.filter(receipt => matchesProofEvent(task, receipt, workflow, quorum, panel)).slice(0, proofReceiptLimit),
    ...(panel ? { panel, observedAt: head.time } : {}),
    ...(workflow ? { workflow } : {}),
    ...(quorum ? { quorum, quorumAssessments } : {}),
    reviewActivity: [
      ...notes.map((note) => ({ ...note, kind: "note" as const })),
      ...requests.map((request) => ({ ...request, kind: "dispute" as const })),
    ].sort((a, b) => a.time - b.time),
  };
}

// A bundled archive can supply lookup hints without copying receipts into the
// production database. Every hash is still re-read from the selected chain.
export async function proofReference(id: string, archivedReceipts?: ProofBundle["receipts"]) {
  const task = await getTask(id);
  if (!task) return null;
  const [head, config, cached, workflow, quorum, panel] = await Promise.all([
    chainHead(), getSettings(), archivedReceipts ?? receipts(scope(), id), task.participation ? getWorkflow(id) : null,
    task.quorumThreshold ? getVerifierQuorum(id) : null,
    task.panelSize ? getPanel(id) : null,
  ]);
  if (task.panelSize && (panel?.status !== task.status || panel.commitSeconds !== config.panelCommitSeconds))
    throw new Error("Panel changed while reading proof. Refresh to retry.");
  const hints = Array.from(new Set(cached.filter(receipt => matchesProofEvent(task, receipt, workflow, quorum, panel)).map(receipt => receipt.hash)));
  const events = [];
  for (let offset = 0; offset < Math.min(hints.length, proofReceiptLimit); offset += 5)
    events.push(...(await Promise.all(hints.slice(offset, offset + 5).map(hash => confirmReceipts(task, hash, workflow, quorum, config.feeBps, panel)))).flat());
  const { realm, chainId } = network();
  return { realm, chainId, block: head.height, feeBps: config.feeBps, task, receipts: events.slice(0, proofReceiptLimit),
    ...(workflow ? { workflow } : {}), ...(quorum ? { quorum } : {}), ...(panel ? { panel } : {}) };
}
