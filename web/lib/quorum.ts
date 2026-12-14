import * as z from "zod";
import { addressPattern, hashPattern, idPattern } from "./circuit";
import { hashVerdictHex } from "./hash";

export const quorumPolicy = "rubric-quorum-v1" as const;
export const quorumHoldReason = "The sealed verifier agreement was not reached. An independent reviewer must decide.";
const wallet = z.string().regex(addressPattern);
const digest = z.string().regex(hashPattern);
const threshold = z.union([z.literal(2), z.literal(3)]);
const vote = z.strictObject({
  approved: z.boolean(), confidence: z.number().int().min(70).max(100), evidence: digest, verifier: wallet,
});
const votes = z.array(vote).max(3).refine(items => new Set(items.map(item => item.verifier)).size === items.length);

export const quorumSchema = z.strictObject({
  members: z.array(wallet).length(3).refine(items => new Set(items).size === 3),
  threshold, votes, voteUntil: z.number().int().nonnegative(),
  challengeSeconds: z.number().int().min(6 * 3600).max(48 * 3600), referable: z.boolean(),
}).refine(value => value.votes.every(item => value.members.includes(item.verifier)));
export type VerifierQuorum = z.infer<typeof quorumSchema>;

export const quorumProfileSchema = z.strictObject({
  active: z.boolean(), votes: z.number().int().nonnegative(), approvals: z.number().int().nonnegative(),
  decisive: z.number().int().nonnegative(), lastVote: z.number().int().nonnegative(),
});

export const quorumTranscriptSchema = z.strictObject({
  approved: z.boolean(), id: z.string().regex(idPattern), policy: z.literal(quorumPolicy), realm: z.string().min(1).max(240),
  rubric: digest, submission: digest, threshold, votes,
});
export type QuorumTranscript = z.infer<typeof quorumTranscriptSchema>;

export const verifierAssessmentSchema = z.strictObject({
  policy: z.literal(quorumPolicy), evaluationPolicy: z.string().min(1).max(70),
  chainId: z.string().min(1).max(35), realm: z.string().min(1).max(240), bounty: z.string().regex(idPattern),
  rubric: digest, submission: digest, verifier: wallet, approved: z.boolean(), confidence: z.number().int().min(70).max(100),
  evaluatedAt: z.string().datetime(), model: z.string().min(1).max(140),
  clauses: z.array(z.strictObject({
    index: z.number().int().min(0).max(7), passed: z.boolean(), reason: z.string().min(1).max(700),
    evidence: z.string().max(600).optional(),
  })).min(1).max(8).refine(items => items.every((item, index) => item.index === index)),
}).refine(value => value.approved === value.clauses.every(clause => clause.passed));
export type VerifierAssessment = z.infer<typeof verifierAssessmentSchema>;

export function validateAssessment(assessment: VerifierAssessment, binding: {
  chainId: string; realm: string; bounty: string; rubric: string; submission: string;
}, quorum: VerifierQuorum) {
  return Object.entries(binding).every(([key, expected]) => assessment[key as keyof typeof binding] === expected) &&
    quorum.votes.some(item => item.verifier === assessment.verifier && item.approved === assessment.approved &&
      item.confidence === assessment.confidence && item.evidence === hashVerdictHex(assessment));
}
