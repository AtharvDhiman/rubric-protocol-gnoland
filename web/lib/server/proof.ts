import { network, scope, getTask, getSettings, chainHead } from "./chain";
import { disputes, holdNotes, readEvidence, receipts } from "./storage";
import { matchesEvent } from "./receipts";
import { holdAssessmentDigest, proofNoteLimit, type ProofBundle } from "../proof";

export async function chainProof(id: string): Promise<ProofBundle | null> {
  const task = await getTask(id);
  if (!task) return null;
  const key = scope();
  const [head, config, events, rubric, submission, hold, verdict, notes, requests] = await Promise.all([
    chainHead(),
    getSettings(),
    receipts(key, id),
    readEvidence(key, id, "rubric", task.rubricHash),
    readEvidence(key, id, "submission", task.submissionHash),
    readEvidence(key, id, "hold", task.holdHash),
    readEvidence(key, id, "verdict", task.verdictHash),
    task.holdHash ? holdNotes(key, id, proofNoteLimit) : [],
    task.holdHash ? disputes(key, id) : [],
  ]);
  const digest = holdAssessmentDigest(hold, task.holdHash);
  const assessment = digest ? await readEvidence(key, id, "verdict", digest) : null;
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    network: { ...network(), rpc: head.rpc },
    task,
    feeBps: config.feeBps,
    evidence: { rubric, submission, hold, verdict, assessment },
    receipts: events.filter((receipt) => matchesEvent(task, receipt)),
    reviewActivity: [
      ...notes.map((note) => ({ ...note, kind: "note" as const })),
      ...requests.map((request) => ({ ...request, kind: "dispute" as const })),
    ].sort((a, b) => a.time - b.time),
  };
}
