import { network, scope, getTask, getSettings, chainHead, getPanelVerdict, getWorkflow } from "./chain";
import { disputes, holdNotes, readEvidence, receipts } from "./storage";
import { confirmReceipts, matchesProofEvent } from "./receipts";
import { holdAssessmentDigest, proofNoteLimit, proofReceiptLimit, type ProofBundle } from "../proof";

export async function chainProof(id: string): Promise<ProofBundle | null> {
  const task = await getTask(id);
  if (!task) return null;
  const key = scope();
  const [head, config, events, rubric, submission, hold, verdict, notes, requests, proposal, dispute, workflow] = await Promise.all([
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
  ]);
  const digest = holdAssessmentDigest(hold, task.holdHash);
  const assessment = digest ? await readEvidence(key, id, "verdict", digest) : null;
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    network: { ...network(), rpc: head.rpc },
    task,
    feeBps: config.feeBps,
    evidence: { rubric, submission, hold, verdict, assessment, proposal, dispute },
    receipts: events.filter(receipt => matchesProofEvent(task, receipt, workflow)).slice(0, proofReceiptLimit),
    ...(workflow ? { workflow } : {}),
    reviewActivity: [
      ...notes.map((note) => ({ ...note, kind: "note" as const })),
      ...requests.map((request) => ({ ...request, kind: "dispute" as const })),
    ].sort((a, b) => a.time - b.time),
  };
}

export async function proofReference(id: string) {
  const task = await getTask(id);
  if (!task) return null;
  const [head, config, cached, workflow] = await Promise.all([
    chainHead(), getSettings(), receipts(scope(), id), task.participation ? getWorkflow(id) : null,
  ]);
  const hints = Array.from(new Set(cached.filter(receipt => matchesProofEvent(task, receipt, workflow)).map(receipt => receipt.hash)));
  const events = [];
  for (let offset = 0; offset < Math.min(hints.length, proofReceiptLimit); offset += 5)
    events.push(...(await Promise.all(hints.slice(offset, offset + 5).map(hash => confirmReceipts(task, hash, workflow)))).flat());
  const { realm, chainId } = network();
  return { realm, chainId, block: head.height, feeBps: config.feeBps, task, receipts: events.slice(0, proofReceiptLimit), ...(workflow ? { workflow } : {}) };
}
