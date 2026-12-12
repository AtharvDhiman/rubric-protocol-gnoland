import { network, scope, getTask, getSettings, chainHead } from "./chain";
import { readEvidence, receipts } from "./storage";
import { matchesEvent } from "./receipts";
import { holdAssessmentDigest, type ProofBundle } from "../proof";

export async function chainProof(id: string): Promise<ProofBundle | null> {
  const task = await getTask(id);
  if (!task) return null;
  const key = scope();
  const [head, config, events, rubric, submission, hold, verdict] = await Promise.all([
    chainHead(),
    getSettings(),
    receipts(key, id),
    readEvidence(key, id, "rubric", task.rubricHash),
    readEvidence(key, id, "submission", task.submissionHash),
    readEvidence(key, id, "hold", task.holdHash),
    readEvidence(key, id, "verdict", task.verdictHash),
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
  };
}
