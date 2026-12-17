import * as z from "zod";
import { categories, type Rubric, hashRubricHex, hashSubmissionHex, normalizeText, validateRubric } from "./hash";
import type { VerdictResult } from "./verifier";

// Browser schemas must work under a CSP that blocks dynamic code generation.
if (typeof window !== "undefined") z.config({ jitless: true });

export const idPattern = /^[a-f0-9]{32}$/;
export const addressPattern = /^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/;
export const hashPattern = /^[a-f0-9]{64}$/;
export const participationModes = ["open", "selection", "invitation", "team"] as const;
export const teamShare = z.strictObject({ wallet: z.string().regex(addressPattern), amount: z.number().int().min(1).max(1_000_000_000) });

export const taskSchema = z.object({
  id: z.string().regex(idPattern),
  poster: z.string().regex(addressPattern),
  worker: z.string().regex(addressPattern).or(z.literal("")),
  signer: z.string().regex(addressPattern).or(z.literal("")),
  rubricHash: z.string().regex(hashPattern),
  submissionHash: z.string().regex(hashPattern).or(z.literal("")),
  holdHash: z.string().regex(hashPattern).or(z.literal("")),
  verdictHash: z.string().regex(hashPattern).or(z.literal("")),
  amount: z.number().int().positive(),
  deadline: z.number().int(),
  decidedAt: z.number().int(),
  confidence: z.number().int().min(0).max(100),
  status: z.enum(["OPEN", "SUBMITTED", "HELD", "PROPOSED", "DISPUTED", "SETTLED", "REFUNDED"]),
  method: z.enum(["", "human", "ai", "expiry", "cancel", "panel", "quorum"]),
  quorumThreshold: z.union([z.literal(2), z.literal(3)]).optional(),
  panelSize: z.number().int().min(0).max(5).optional(),
  challenge: z.boolean().optional(),
  challengeUntil: z.number().int().optional(),
  proposedHash: z.string().regex(hashPattern).or(z.literal("")).optional(),
  proposedSigner: z.string().regex(addressPattern).or(z.literal("")).optional(),
  proposedApproved: z.boolean().optional(),
  disputeHash: z.string().regex(hashPattern).or(z.literal("")).optional(),
  challenger: z.string().regex(addressPattern).or(z.literal("")).optional(),
  participation: z.enum(participationModes).optional(),
  revisionLimit: z.number().int().min(0).max(3).optional(),
  teamShares: z.array(teamShare).min(2).max(5).optional(),
});

// The original and V24 deployments omit the field and use the long window.
export const legacyPanelCommitSeconds = 12 * 60 * 60;
export const testPanelCommitSeconds = 5 * 60;
export const panelCommitSecondsSchema = z.union([
  z.literal(legacyPanelCommitSeconds), z.literal(testPanelCommitSeconds),
]);
export const configSchema = z.object({
  admin: z.string().regex(addressPattern),
  verifier: z.string().regex(addressPattern),
  feeRecipient: z.string().regex(addressPattern),
  maxBounty: z.number().int().positive(),
  paused: z.boolean(),
  feeBps: z.number().int(),
  grace: z.number().int(),
  challengeWindow: z.number().int().positive().optional(),
  panelCommitSeconds: panelCommitSecondsSchema.optional(),
});

export const statsSchema = z.object({
  open: z.number(),
  submitted: z.number(),
  held: z.number(),
  settled: z.number(),
  refunded: z.number(),
  locked: z.number(),
  paid: z.number(),
  proposed: z.number().optional(),
  disputed: z.number().optional(),
  returned: z.number().optional(),
  fees: z.number().optional(),
});

export type Task = z.infer<typeof taskSchema>;
export type RealmConfig = z.infer<typeof configSchema>;
export type Stats = z.infer<typeof statsSchema>;
export type TaskView = Task & {
  rubric: Rubric | null;
  submission: string | null;
  verdict: VerdictResult["published"] | null;
  proposal?: VerdictResult["published"] | null;
  disputeReason?: string | null;
  hold: string | null;
  judgeNote: string | null;
};
export type CircuitNetwork = { chainId: string; rpc: string; realm: string; explorer: string };

export const maxSubmission = 16_000;
const rubricSchema = z.object({
  category: z.enum(categories).optional(),
  title: z.string().max(2000),
  clauses: z.array(z.string().max(2000)).max(8),
});

export function parseRubric(value: unknown) {
  const raw = rubricSchema.safeParse(value);
  if (!raw.success) return null;
  const rubric = {
    ...(raw.data.category ? { category: raw.data.category } : {}),
    title: normalizeText(raw.data.title),
    clauses: raw.data.clauses.map(normalizeText).filter(Boolean),
  };
  return validateRubric(rubric).length ? null : rubric;
}

export function parseSubmission(value: unknown) {
  if (typeof value !== "string" || value.length > maxSubmission) return null;
  return value.normalize("NFC").replace(/\r\n?/g, "\n").trim() || null;
}

export function matchesRubric(task: Task, value: ReturnType<typeof parseRubric>) {
  return value !== null && hashRubricHex(value) === task.rubricHash;
}

export function matchesSubmission(task: Task, value: string | null) {
  return value !== null && hashSubmissionHex(value) === task.submissionHash;
}

export function gnot(amount: number) {
  return (amount / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

export function toUgnot(amount: string) {
  if (!/^\d{1,7}(\.\d{1,6})?$/.test(amount)) return 0;
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
}

export type Receipt = {
  task: string;
  method: string;
  hash: string;
  height: number;
  time: number;
  signer: string;
  commitment: string;
};
export type HoldNote = { signer: string; reason: string; time: number; proof: string };
export type Funds = { balance: number; fee: number };
export const maxDeposit = 5_000_000;
export const mainnetGasFee = 22_000;
export const mainnetBountyCap = 100_000;
export function storageLimit(send: number, chainId?: string) {
  return chainId === "gnoland-1" ? (send > 0 ? 1_000_000 : 500_000) : maxDeposit;
}
export const gasWanted = 12_000_000;
export const dailyLimit = 12;
export const notePurpose = "rubric/ReviewHold";
export const disputePurpose = "rubric/OpenDispute";
export function requiredFunds(funds: Funds, send: number, chainId?: string) {
  return send + storageLimit(send, chainId) + funds.fee;
}

export function noteText(realm: string, task: Task, reason: string, nonce: string, expires: number) {
  return `Keep escrow on hold for ${realm} task ${task.id}. Submission ${task.submissionHash}. Referral ${task.holdHash}. Reason: ${reason} | Nonce ${nonce} | Expires ${expires}`;
}

export function disputeText(realm: string, task: Task, reason: string, nonce: string, expires: number) {
  return `Request independent review for ${realm} task ${task.id}. Submission ${task.submissionHash}. Reason: ${reason} | Nonce ${nonce} | Expires ${expires}`;
}

export function transactionHash(value: unknown) {
  if (typeof value !== "string") return;
  if (/^(0x)?[a-f0-9]{64}$/i.test(value)) return value.replace(/^0x/i, "").toLowerCase();
  if (/^[a-zA-Z0-9+/]{43}=$/.test(value)) {
    return Array.from(atob(value), (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  }
}
