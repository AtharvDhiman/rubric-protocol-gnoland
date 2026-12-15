import { verifyReviewActivity, type ProofBundle } from "./proof";

const stageNames: Record<string, string> = {
  Seal: "Criteria sealed and escrow funded",
  SubmitWork: "Work committed",
  RequestRevision: "Independent reviewer requested a revision",
  SubmitRevision: "Revised work committed",
  RecordHold: "Independent review requested",
  CastVerifierVote: "Independent verifier vote confirmed",
  ProposeVerdict: "Verdict proposed",
  OpenDispute: "Challenge opened",
  CommitPanelVote: "Reviewer vote committed",
  RevealPanelVote: "Reviewer vote revealed",
  RecordVerdict: "Verdict confirmed",
  Reclaim: "Expired funds reclaimed",
  CancelBounty: "Bounty canceled and refunded",
};

export function replayEvents(bundle: ProofBundle) {
  const seen = new Set<string>();
  const receipts = bundle.receipts.flatMap(receipt => {
    const title = Object.hasOwn(stageNames, receipt.method) ? stageNames[receipt.method] : "";
    const id = receipt.hash + ":" + receipt.method;
    if (!title || seen.has(id) || receipt.task !== bundle.task.id || !Number.isFinite(new Date(receipt.time).getTime())) return [];
    seen.add(id);
    return [{ id, title, time: receipt.time, source: "chain" as const, receipt, signer: receipt.signer }];
  });
  const reviews = verifyReviewActivity(bundle).flatMap(({ record, signature }, index) =>
    signature && Number.isFinite(new Date(record.time).getTime()) ? [{
      id: "review:" + index, title: record.kind === "note" ? "Signed review note" : "Signed review request",
      time: record.time, source: "signed-offchain" as const, receipt: null, signer: record.signer,
    }] : []);
  return [...receipts, ...reviews].sort((a, b) =>
    a.time - b.time || (a.receipt?.height ?? 0) - (b.receipt?.height ?? 0) ||
    // The deciding reveal emits both events in a single transaction.
    Number(a.receipt?.method === "RecordVerdict") - Number(b.receipt?.method === "RecordVerdict"));
}
