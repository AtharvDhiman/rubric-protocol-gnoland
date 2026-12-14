export const REPUTATION_FORMULA_VERSION = "reputation-v2";

export type CategoryExperience = {
  category: string;
  paid: number;
  sharePct: number;
};

export type ReputationTaskSummary = {
  id: string;
  status: string;
  amount: number;
  poster: string;
  worker: string;
  signer: string;
  disputed?: boolean;
  resolvedUpheld?: boolean;
  decidedAt?: number;
};

export type VerifierJobSummary = {
  task: string;
  status: string;
  agreementMatched?: boolean | null;
  responseTimeMs?: number | null;
};

export type ReputationV2 = {
  formulaVersion: typeof REPUTATION_FORMULA_VERSION;
  contributorScore: number;
  sampleSufficiency: "none" | "low" | "moderate" | "strong";
  consistencyScore: number;
  diversityScore: number;
  categoryExperience: CategoryExperience[];
  disputeOutcomes: {
    disputed: number;
    settledAfterDispute: number;
    refundedAfterDispute: number;
  };
  reviewerReliability: {
    formulaVersion: typeof REPUTATION_FORMULA_VERSION;
    totalReviews: number;
    verifiedQuorumVotes: number;
    subjectiveAgreementRate: number | null;
    objectiveNonOverturnRate: number | null;
    avgResponseMs: number | null;
    reliabilityScore: number | null;
    sampleSufficiency: "none" | "low" | "moderate" | "strong";
    explanation: string;
  };
  limitations: string[];
};

function sufficiency(samples: number): "none" | "low" | "moderate" | "strong" {
  if (samples <= 0) return "none";
  if (samples < 3) return "low";
  if (samples < 10) return "moderate";
  return "strong";
}

/**
 * Compute transparent reputation-v2 metrics without volume-only inflation or flagging new wallets as risky.
 * Uses logarithmic counterparty diversity weighting and Laplace-smoothed low-sample shrinkage.
 */
export function computeReputationV2(input: {
  wallet: string;
  paid: number;
  counterparties: number;
  posted: number;
  expired: number;
  reviews: number;
  skills: { category: string; paid: number }[];
  tasks: ReputationTaskSummary[];
  verifierJobs?: VerifierJobSummary[];
}): ReputationV2 {
  const workedTasks = input.tasks.filter((t) => t.worker === input.wallet);
  const completedSamples = input.paid + input.posted + input.reviews;
  const sampleSufficiency = sufficiency(completedSamples);

  const settledWorked = workedTasks.filter((t) => t.status === "SETTLED").length;
  const refundedWorked = workedTasks.filter((t) => t.status === "REFUNDED").length;
  const disputedTasks = workedTasks.filter((t) => t.disputed);
  const settledAfterDispute = disputedTasks.filter((t) => t.status === "SETTLED").length;
  const refundedAfterDispute = disputedTasks.filter((t) => t.status === "REFUNDED").length;

  // Laplace smoothing shrinks low-sample wallets smoothly toward a neutral 50 baseline (never penalized)
  const totalDecisions = settledWorked + refundedWorked;
  const consistencyScore =
    totalDecisions === 0
      ? 50
      : Math.round(((settledWorked + 1) / (totalDecisions + 2)) * 100);

  // Counterparty diversity uses diminishing log2 scaling; ignores raw GNOT volume completely
  const diversityScore = Math.min(100, Math.round(Math.log2(1 + Math.max(0, input.counterparties)) * 32));
  const deliveryDepth = Math.min(100, Math.round(Math.log2(1 + Math.max(0, input.paid)) * 28));
  const rawContributor = Math.round(0.45 * consistencyScore + 0.35 * diversityScore + 0.2 * deliveryDepth);
  const contributorScore = sampleSufficiency === "none" ? 50 : rawContributor;

  const totalCategoryPaid = input.skills.reduce((sum, s) => sum + s.paid, 0);
  const categoryExperience = input.skills.map((s) => ({
    category: s.category,
    paid: s.paid,
    sharePct: totalCategoryPaid > 0 ? Math.round((s.paid * 100) / totalCategoryPaid) : 0,
  }));

  // Reviewer reliability: explicitly separates subjective quorum alignment from objective dispute outcomes
  const reviewedTasks = input.tasks.filter((t) => t.signer === input.wallet && t.worker !== input.wallet);
  const submittedJobs = (input.verifierJobs ?? []).filter((j) => j.status === "submitted");
  const matchedVotes = submittedJobs.filter((j) => j.agreementMatched === true).length;
  const measuredVotes = submittedJobs.filter((j) => j.agreementMatched !== null && j.agreementMatched !== undefined).length;
  const subjectiveAgreementRate = measuredVotes > 0 ? Math.round((matchedVotes * 100) / measuredVotes) : null;

  const objectiveDecisions = reviewedTasks.filter((t) => t.status === "SETTLED" || t.status === "REFUNDED");
  const nonOverturned = objectiveDecisions.filter((t) => !t.disputed || t.resolvedUpheld !== false).length;
  const objectiveNonOverturnRate =
    objectiveDecisions.length > 0
      ? Math.round(((nonOverturned + 1) / (objectiveDecisions.length + 2)) * 100)
      : null;

  const latencies = submittedJobs
    .map((j) => j.responseTimeMs)
    .filter((v): v is number => typeof v === "number" && v >= 0);
  const avgResponseMs = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;

  const reviewerSamples = input.reviews + submittedJobs.length;
  const reviewerScore =
    reviewerSamples === 0
      ? null
      : Math.round(
          0.6 * (objectiveNonOverturnRate ?? 60) + 0.4 * (subjectiveAgreementRate ?? 60),
        );

  return {
    formulaVersion: REPUTATION_FORMULA_VERSION,
    contributorScore,
    sampleSufficiency,
    consistencyScore,
    diversityScore,
    categoryExperience,
    disputeOutcomes: {
      disputed: disputedTasks.length,
      settledAfterDispute,
      refundedAfterDispute,
    },
    reviewerReliability: {
      formulaVersion: REPUTATION_FORMULA_VERSION,
      totalReviews: input.reviews,
      verifiedQuorumVotes: submittedJobs.length,
      subjectiveAgreementRate,
      objectiveNonOverturnRate,
      avgResponseMs,
      reliabilityScore: reviewerScore,
      sampleSufficiency: sufficiency(reviewerSamples),
      explanation:
        "Combines Laplace-adjusted objective post-review stability (60%) with subjective verifier quorum agreement rate (40%).",
    },
    limitations: [
      "Scores measure verified on-chain activity only and do not establish real-world identity.",
      "New or low-sample wallets remain unpenalized at neutral baselines until confirmed history accrues.",
    ],
  };
}

/** Deterministic leaderboard ranking score emphasizing counterparty diversity over raw payment size. */
export function podiumCompositeScore(paid: number, counterparties: number): number {
  const diversity = Math.log2(1 + Math.max(0, counterparties)) * 45;
  const delivery = Math.log2(1 + Math.max(0, paid)) * 25;
  return Math.round(Math.min(100, diversity + delivery));
}
