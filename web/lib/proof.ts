import * as z from "zod";
import {
  hashPattern,
  parseRubric,
  parseSubmission,
  taskSchema,
  type CircuitNetwork,
  type Receipt,
} from "./circuit";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex } from "./hash";
import { reviewHoldHash } from "./review";
import { archivedReviewSchema, verifyArchivedReview } from "./signed-review";

export const proofNoteLimit = 20;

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
  }),
  receipts: z.array(receiptSchema).max(10),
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

export function verifyReviewActivity(bundle: ProofBundle) {
  return (bundle.reviewActivity ?? []).map((record) => ({
    record,
    signature: verifyArchivedReview(record, bundle.task, bundle.network),
  }));
}

export function transfers(bundle: ProofBundle) {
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
