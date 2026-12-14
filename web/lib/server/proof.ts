import { network, scope, getTask, getSettings, chainHead, getPanelVerdict } from "./chain";
import { disputes, holdNotes, readEvidence, receipts } from "./storage";
import { confirmReceipts, matchesEvent } from "./receipts";
import { holdAssessmentDigest, proofNoteLimit, type ProofBundle } from "../proof";

export async function chainProof(id: string): Promise<ProofBundle | null> {
  const task = await getTask(id);
  if (!task) return null;
  const key = scope();
  const [head, config, events, rubric, submission, hold, verdict, notes, requests, proposal, dispute] = await Promise.all([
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
    receipts: events.filter((receipt) => matchesEvent(task, receipt)),
    reviewActivity: [
      ...notes.map((note) => ({ ...note, kind: "note" as const })),
      ...requests.map((request) => ({ ...request, kind: "dispute" as const })),
    ].sort((a, b) => a.time - b.time),
  };
}

export async function proofReference(id: string) {
  const task = await getTask(id);
  if (!task) return null;
  const [head, config, cached] = await Promise.all([chainHead(), getSettings(), receipts(scope(), id)]);
  const hints = Array.from(new Set(cached.filter(receipt => matchesEvent(task, receipt)).map(receipt => receipt.hash)));
  const events = (await Promise.all(hints.slice(0, 10).map(hash => confirmReceipts(task, hash)))).flat();
  const { realm, chainId } = network();
  return { realm, chainId, block: head.height, feeBps: config.feeBps, task, receipts: events };
}
