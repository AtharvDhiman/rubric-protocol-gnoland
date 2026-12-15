import * as z from "zod";
import {
  hashPattern,
  parseRubric,
  parseSubmission,
  taskSchema,
  type CircuitNetwork,
  type Receipt,
  type Task,
} from "./circuit";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex, stableStringify } from "./hash";
import { challengeHash, reviewHoldHash } from "./review";
import { archivedReviewSchema, verifyArchivedReview } from "./signed-review";
import { panelSchema, workflowSchema } from "./workflow";
import { verifyPanelEvidence } from "./panel-proof";
import { onyxV24Realm } from "./onyx-v24";
import { quorumSchema, quorumTranscriptSchema, validateAssessment, verifierAssessmentSchema } from "./quorum";

export const proofNoteLimit = 20;
export const proofReceiptLimit = 16;
export const onyxV25Realm = "gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v25";

const receiptSchema = z.object({
  task: z.string().max(32),
  method: z.string().max(30),
  hash: z.string().regex(hashPattern),
  height: z.number().int().positive(),
  time: z.number().int(),
  signer: z.string().max(50),
  commitment: z.string().max(64),
});
const bundleSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string().datetime(),
  network: z.object({
    chainId: z.string().max(35),
    realm: z.string().max(250),
    rpc: z.string().max(250),
    explorer: z.string().max(250),
  }),
  task: taskSchema,
  feeBps: z.number().int().nonnegative().max(10000),
  evidence: z.object({
    rubric: z.unknown(),
    submission: z.unknown(),
    hold: z.unknown(),
    verdict: z.unknown(),
    assessment: z.unknown().optional(),
    proposal: z.unknown().optional(),
    dispute: z.unknown().optional(),
  }),
  receipts: z.array(receiptSchema).max(proofReceiptLimit),
  panel: panelSchema.optional(),
  observedAt: z.number().nonnegative().optional(),
  workflow: workflowSchema.optional(),
  quorum: quorumSchema.optional(),
  quorumAssessments: z.array(verifierAssessmentSchema).max(3).optional(),
  reviewActivity: z
    .array(archivedReviewSchema)
    .max(proofNoteLimit + 2)
    .optional(),
});

export type ProofBundle = z.infer<typeof bundleSchema>;
export type EvidenceField = keyof ProofBundle["evidence"];
export type ProofCheck = {
  field: EvidenceField;
  status: "matching" | "missing" | "mismatch" | "uncommitted";
  digest: string;
};

export function parseBundle(value: unknown) {
  const parsed = bundleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function holdAssessmentDigest(reason: unknown, holdHash: string) {
  if (typeof reason !== "string" || !holdHash || reviewHoldHash(reason) !== holdHash) return "";
  return / Assessment SHA-256 ([0-9a-f]{64})$/.exec(reason)?.[1] ?? "";
}

function evidenceDigest(value: unknown) {
  if (!value || typeof value !== "object") return "";
  try {
    return hashVerdictHex(value);
  } catch {
    return "";
  }
}

// The bundle can reproduce digests offline. Obtain the reference commitments
// independently from Gno.land before treating those digests as chain evidence.
export function verifyBundle(bundle: ProofBundle): ProofCheck[] {
  const e = bundle.evidence;
  const rubric = parseRubric(e.rubric);
  const submission = parseSubmission(e.submission);
  const checks: [EvidenceField, string, unknown, string][] = [
    ["rubric", bundle.task.rubricHash, e.rubric, rubric ? hashRubricHex(rubric) : ""],
    ["submission", bundle.task.submissionHash, e.submission, submission ? hashSubmissionHex(submission) : ""],
    ["hold", bundle.task.holdHash, e.hold, typeof e.hold === "string" ? reviewHoldHash(e.hold) : ""],
    ["verdict", bundle.task.verdictHash, e.verdict, evidenceDigest(e.verdict)],
  ];
  const assessmentDigest = holdAssessmentDigest(e.hold, bundle.task.holdHash);
  if (assessmentDigest || e.assessment != null) {
    checks.push(["assessment", assessmentDigest, e.assessment, evidenceDigest(e.assessment)]);
  }
  if (bundle.task.proposedHash || e.proposal != null)
    checks.push(["proposal", bundle.task.proposedHash ?? "", e.proposal, evidenceDigest(e.proposal)]);
  if (bundle.task.disputeHash || e.dispute != null) {
    const actual = typeof e.dispute === "string" && bundle.task.proposedHash
      ? challengeHash(bundle.network.chainId, bundle.network.realm, bundle.task.id, bundle.task.proposedHash, e.dispute)
      : "";
    checks.push(["dispute", bundle.task.disputeHash ?? "", e.dispute, actual]);
  }
  return checks.map(([field, digest, value, actual]) => ({
    field,
    digest,
    status: !digest
      ? value == null
        ? "uncommitted"
        : "mismatch"
      : value == null
        ? "missing"
        : actual === digest
          ? "matching"
          : "mismatch",
  }));
}

const chainReferenceSchema = z.object({
  chainId: z.string(),
  realm: z.string(),
  block: z.number().int().positive(),
  feeBps: z.number().int().min(0).max(10000),
  task: taskSchema,
  receipts: z.array(receiptSchema.extend({ transfersMatch: z.boolean().optional() })).max(proofReceiptLimit),
  panel: panelSchema.optional(),
  workflow: workflowSchema.optional(),
  quorum: quorumSchema.optional(),
});

export function verifyChainReference(bundle: ProofBundle, reference: unknown) {
  const parsed = chainReferenceSchema.safeParse(reference);
  if (!parsed.success) throw new Error("The chain reference was unreadable.");
  const chain = parsed.data;
  if (chain.realm !== bundle.network.realm || chain.chainId !== bundle.network.chainId || chain.task.id !== bundle.task.id) {
    throw new Error("The configured chain or realm differs from this proof.");
  }
  const evidence = verifyBundle({ ...bundle, task: chain.task });
  const legacyPanel = !bundle.panel && !chain.task.disputeHash && chain.panel?.commitSeconds === undefined &&
    chain.panel?.commitUntil === 0 &&
    chain.panel.members.every(m => !m.committed && !m.revealed);
  const panelMatches = Boolean(chain.task.panelSize) === Boolean(chain.panel) &&
    (legacyPanel || stableStringify(chain.panel) === stableStringify(bundle.panel));
  const stateMatches = chain.feeBps === bundle.feeBps && stableStringify(chain.task) === stableStringify(bundle.task) &&
    panelMatches &&
    stableStringify(chain.workflow) === stableStringify(bundle.workflow) &&
    stableStringify(chain.quorum && { ...chain.quorum, referable: false }) ===
      stableStringify(bundle.quorum && { ...bundle.quorum, referable: false });
  const task = chain.task;
  // A single transaction can emit both a quorum vote and a proposal.
  const seen = new Set<string>();
  const confirmed = bundle.receipts.filter(saved => {
    const key = saved.hash + ":" + saved.method;
    if (saved.task !== task.id || seen.has(key)) return false;
    seen.add(key);
    return chain.receipts.some(current =>
      current.hash === saved.hash && current.method === saved.method && current.height === saved.height &&
      current.task === saved.task && current.time === saved.time && current.commitment === saved.commitment &&
      current.signer === saved.signer);
  });
  const allMatched = confirmed.length === bundle.receipts.length;
  const missingReceipts: string[] = [];
  // Consume each exported event once, even when two revisions have the same reason.
  function requireEvent(method: string, commitment?: string, signer?: string) {
    const index = confirmed.findIndex(row => row.method === method &&
      (commitment === undefined || row.commitment === commitment) &&
      (signer === undefined || row.signer === signer));
    if (index === -1) missingReceipts.push(method);
    else confirmed.splice(index, 1);
  }
  const revisions = chain.workflow?.revisions ?? [];
  requireEvent("Seal", task.rubricHash);
  if (task.submissionHash) requireEvent("SubmitWork", revisions[0]?.before ?? task.submissionHash);
  if (task.holdHash) requireEvent("RecordHold", task.holdHash);
  else if (revisions[0]?.after) requireEvent("RecordHold");
  if (task.proposedHash) requireEvent("ProposeVerdict", task.proposedHash, task.proposedSigner || undefined);
  if (task.disputeHash) requireEvent("OpenDispute", task.disputeHash, task.challenger || undefined);
  if (task.verdictHash) requireEvent("RecordVerdict", task.verdictHash);
  if (task.method === "expiry") requireEvent("Reclaim");
  if (task.method === "cancel") requireEvent("CancelBounty");
  for (const entry of revisions) {
    requireEvent("RequestRevision", entry.detail, entry.reviewer);
    if (entry.after) requireEvent("SubmitRevision", entry.after, task.worker);
  }
  for (const vote of chain.quorum?.votes ?? []) requireEvent("CastVerifierVote", vote.evidence, vote.verifier);
  for (const member of chain.panel?.members ?? []) {
    if (member.committed) requireEvent("CommitPanelVote", undefined, member.wallet);
    if (member.revealed) requireEvent("RevealPanelVote", undefined, member.wallet);
  }
  const receiptsMatch = allMatched && !missingReceipts.length;
  // Only the independently fetched reference can attest to bank transfers.
  // Older references and other deployments support receipt checks alone.
  const settlements = chain.receipts.filter(row => row.task === task.id && row.transfersMatch !== undefined);
  const panelPayment = task.method === "panel" && chain.chainId === "onyx-1" &&
    (chain.realm === onyxV24Realm || chain.realm === onyxV25Realm);
  const verdict = bundle.receipts.find(row => row.method === "RecordVerdict" && row.commitment === task.verdictHash);
  const transfersMatch = panelPayment && !settlements.some(row => row.method === "RecordVerdict" &&
    row.hash === verdict?.hash && row.height === verdict.height && row.time === verdict.time &&
    row.commitment === task.verdictHash && row.transfersMatch === true) ? false :
    settlements.length ? settlements.every(row => row.transfersMatch) : undefined;
  const invalidReview = verifyReviewActivity(bundle).some(review => !review.signature);
  const invalidQuorum = !verifyQuorumEvidence(bundle);
  const invalidPanel = !panelMatches || !verifyPanelEvidence({ ...bundle, panel: chain.panel, task: chain.task });
  return {
    block: chain.block,
    evidence,
    stateMatches,
    receiptsMatch,
    transfersMatch,
    missingReceipts,
    invalidReview,
    invalidQuorum,
    invalidPanel,
    verified: stateMatches && receiptsMatch && transfersMatch !== false && !invalidReview && !invalidQuorum && !invalidPanel &&
      evidence.every(check => check.status === "matching" || check.status === "uncommitted"),
  };
}

export function verifyQuorumEvidence(bundle: ProofBundle) {
  const { quorum, task, network, evidence } = bundle;
  if (!task.quorumThreshold) return !quorum && !bundle.quorumAssessments?.length;
  if (!quorum || quorum.threshold !== task.quorumThreshold) return false;
  if (bundle.quorumAssessments?.some(assessment => !validateAssessment(assessment, {
    chainId: network.chainId, realm: network.realm, bounty: task.id, rubric: task.rubricHash, submission: task.submissionHash,
  }, quorum))) return false;
  if (!task.proposedHash) return !evidence.proposal;
  const result = quorumTranscriptSchema.safeParse(evidence.proposal);
  return result.success && result.data.id === task.id && result.data.realm === network.realm &&
    result.data.rubric === task.rubricHash && result.data.submission === task.submissionHash &&
    result.data.threshold === quorum.threshold && result.data.approved === task.proposedApproved &&
    result.data.votes.filter(vote => vote.approved === result.data.approved).length >= quorum.threshold &&
    stableStringify(result.data.votes) === stableStringify(quorum.votes) &&
    hashVerdictHex(result.data) === task.proposedHash;
}

export function verifyReviewActivity(bundle: ProofBundle) {
  return (bundle.reviewActivity ?? []).map((record) => ({
    record,
    signature: verifyArchivedReview(record, bundle.task, bundle.network),
  }));
}

export function transfers(bundle: { task: Pick<Task, "status" | "amount">; feeBps: number }) {
  const { task, feeBps } = bundle;
  const fee = task.status === "SETTLED" ? Math.floor((task.amount * feeBps) / 10000) : 0;
  return {
    fee,
    payout: task.status === "SETTLED" ? task.amount - fee : 0,
    refund: task.status === "REFUNDED" ? task.amount : 0,
  };
}

export function receiptURL(net: CircuitNetwork, receipt: Receipt) {
  return `${net.rpc.replace(/\/$/, "")}/tx?hash=0x${receipt.hash}`;
}
