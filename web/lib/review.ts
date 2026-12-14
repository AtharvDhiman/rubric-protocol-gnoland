import { normalizeText, sha256Bytes, stableStringify, toHex } from "./hash";

export const MAX_REASON_LENGTH = 400;
export const MAX_SUMMARY_LENGTH = 600;

export function validateReviewHoldReason(raw: unknown) {
  if (typeof raw !== "string") return null;
  const reason = normalizeText(raw);
  return reason.length > 0 && reason.length <= MAX_SUMMARY_LENGTH ? reason : null;
}

export function reviewHoldHash(reason: string): string {
  return toHex(sha256Bytes(stableStringify({ v: 1, hold: reason })));
}

export function challengeHash(chainId: string, realm: string, id: string, proposal: string, reason: string) {
  return toHex(sha256Bytes(stableStringify({ domain: "rubric/challenge", v: 1, chainId, realm, id, proposal, reason })));
}

/**
 * The confidence recorded on a human ruling. A person is not a model with an
 * uncertainty to report: they rule, or they do not. 100 also keeps the existing screens
 * (which print a confidence) coherent. The page labels the ruling as human, so this is
 * never mistaken for a measurement.
 */
export const REVIEW_CONFIDENCE = 100;

export interface ReviewClause {
  index: number;
  passed: boolean;
  reason: string;
}

export interface ReviewDecision {
  clauses: ReviewClause[];
  summary: string;
}

export type DecisionResult =
  | { ok: true; value: ReviewDecision }
  | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Validate and NORMALISE a ruling. The normalised form is what gets hashed, signed and
 * published, so the client and the server must both run this and get the same bytes:
 * the reviewer's browser calls it before signing, and the server calls it on what
 * arrives.
 */
export function validateDecision(raw: unknown, clauseCount: number): DecisionResult {
  if (!isRecord(raw)) return { ok: false, error: "The ruling is missing." };

  const clauses = raw.clauses;
  if (!Array.isArray(clauses) || clauses.length !== clauseCount) {
    return { ok: false, error: `Rule on every clause: expected ${clauseCount} rulings.` };
  }

  const seen = new Set<number>();
  const out: ReviewClause[] = [];
  for (const c of clauses) {
    if (
      !isRecord(c) ||
      typeof c.index !== "number" ||
      !Number.isInteger(c.index) ||
      typeof c.passed !== "boolean" ||
      typeof c.reason !== "string"
    ) {
      return { ok: false, error: "Each clause ruling needs an index, a pass or fail, and a reason." };
    }
    if (c.index < 0 || c.index >= clauseCount || seen.has(c.index)) {
      return { ok: false, error: "The clause rulings must cover each clause exactly once." };
    }
    seen.add(c.index);

    const reason = normalizeText(c.reason);
    if (reason.length === 0) {
      return { ok: false, error: `Clause ${c.index + 1} needs a reason. Rulings are public.` };
    }
    if (reason.length > MAX_REASON_LENGTH) {
      return { ok: false, error: `The reason for clause ${c.index + 1} is over ${MAX_REASON_LENGTH} characters.` };
    }
    out.push({ index: c.index, passed: c.passed, reason });
  }

  if (typeof raw.summary !== "string") return { ok: false, error: "The ruling needs a summary." };
  const summary = normalizeText(raw.summary);
  if (summary.length === 0) return { ok: false, error: "The ruling needs a summary." };
  if (summary.length > MAX_SUMMARY_LENGTH) {
    return { ok: false, error: `The summary is over ${MAX_SUMMARY_LENGTH} characters.` };
  }

  out.sort((a, b) => a.index - b.index);
  return { ok: true, value: { clauses: out, summary } };
}

/** Approved only if every clause passed. Never chosen by the reviewer. */
export function decisionApproves(decision: ReviewDecision): boolean {
  return decision.clauses.every((c) => c.passed);
}

/**
 * A hash of exactly this ruling, which the reviewer's signature binds. Without it a
 * signature captured for one ruling could be replayed to authorise a different one.
 */
export function decisionHash(decision: ReviewDecision): string {
  return toHex(sha256Bytes(`{"v":1,"review":${stableStringify(decision)}}`));
}


const HUMAN_PREFIX = "human:";

/** The `model` a human ruling is published under. It names the reviewer. */
export const reviewerModel = (address: string): string => `${HUMAN_PREFIX}${address}`;

/** The reviewer's address if this verdict's `model` marks a human ruling, else null. */
export function reviewerOfModel(model: unknown): string | null {
  return typeof model === "string" && model.startsWith(HUMAN_PREFIX) && model.length > HUMAN_PREFIX.length
    ? model.slice(HUMAN_PREFIX.length)
    : null;
}

/**
 * The published verdict, in exactly the shape the AI's has, so it hashes and renders
 * the same way. `outcome` comes from the caller (it went through the same guards the
 * AI's does), not from the reviewer.
 */
export function buildReviewedVerdict(params: {
  decision: ReviewDecision;
  outcome: "approved" | "rejected";
  reviewerAddress: string;
  rubricTitle: string;
  clauseCount: number;
}) {
  return {
    outcome: params.outcome,
    approved: params.outcome === "approved",
    confidence: REVIEW_CONFIDENCE,
    clauses: params.decision.clauses,
    summary: params.decision.summary,
    model: reviewerModel(params.reviewerAddress),
    rubricTitle: params.rubricTitle,
    clauseCount: params.clauseCount,
  };
}
