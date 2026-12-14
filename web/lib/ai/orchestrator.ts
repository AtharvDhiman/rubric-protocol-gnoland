import { hashRubricHex, hashSubmissionHex, type Rubric } from "../hash";
import { classifyError, runWithFallback } from "../judge-resilience";
import {
  buildUserMessage,
  confidenceThreshold,
  JudgePayloadSchema,
  makeNonce,
  requiresPromptReview,
  withDeadline,
  type ClauseRuling,
  type JudgePayload,
  type VerdictOutcome,
} from "../verifier";
import {
  runPolicyEngine,
  runRequirementAgent,
  runSecurityAgent,
  runTechnicalAgentSync,
} from "./agents";
import {
  getProviderRegistry,
  type AIProviderAdapter,
  type AIProviderId,
} from "./providers";
import {
  aiCacheKey,
  MemoryRequestCache,
  sharedCircuitBreaker,
  type ProviderCircuitBreaker,
} from "./resilience";

export type ProviderEvaluationResult = {
  provider: AIProviderId;
  independentGroup: string;
  model: string;
  status: "answered" | "refused" | "unavailable" | "circuit_open";
  outcome: VerdictOutcome;
  approved: boolean;
  confidence: number;
  durationMs: number;
  cached: boolean;
  heldReason?: string;
  errorKind?: string;
  clauses: ClauseRuling[];
};

export type ModelComparisonReport = {
  policy: "rubric-multi-provider-v1";
  rubricHash: string;
  submissionHash: string;
  evaluatedAt: string;
  independence: "independent-providers" | "same-provider-corroboration" | "single-provider" | "deterministic-only";
  agreement: "unanimous" | "disagreement" | "single-result" | "no-ruling";
  disagreementClauses: number[];
  finalPolicyOutcome: VerdictOutcome;
  securityObservations: string[];
  runs: ProviderEvaluationResult[];
};

const comparisonCache = new MemoryRequestCache<ProviderEvaluationResult>(200);

export function clearComparisonCache() {
  comparisonCache.clear();
}

export type OrchestratorDeps = {
  registry?: Record<AIProviderId, AIProviderAdapter>;
  breaker?: ProviderCircuitBreaker;
  cache?: MemoryRequestCache<ProviderEvaluationResult>;
  recordTelemetry?: (entry: {
    provider: string;
    model: string;
    agentRole: string;
    status: "ok" | "cached" | "refused" | "quota" | "timeout" | "unreachable" | "unusable" | "circuit_open";
    latencyMs: number;
    cached?: boolean;
    errorKind?: string;
    detail?: string;
  }) => Promise<unknown> | void;
  trustedCriteria?: ReadonlyMap<number, ClauseRuling>;
  threshold?: number;
  useCache?: boolean;
  budgetMs?: number;
};

export async function evaluateWithAdapter(
  adapter: AIProviderAdapter,
  rubric: Rubric,
  submission: { content: string; workerAddress: string },
  deps: OrchestratorDeps = {},
): Promise<ProviderEvaluationResult> {
  const started = Date.now();
  const threshold = Math.max(70, deps.threshold ?? confidenceThreshold());
  const breaker = deps.breaker ?? sharedCircuitBreaker;
  const cache = deps.cache ?? comparisonCache;
  const model = adapter.defaultModel();
  const rubricHash = hashRubricHex(rubric);
  const submissionHash = hashSubmissionHex(submission.content);
  const reqAnalysis = runRequirementAgent(rubric);
  const sec = runSecurityAgent(submission.content);

  if (sec.blockedByFormatting || !rubric.clauses.length || !submission.content.trim()) {
    return {
      provider: adapter.id,
      independentGroup: adapter.independentGroup,
      model: "input-validation",
      status: "answered",
      outcome: "needs_manual_review",
      approved: false,
      confidence: 0,
      durationMs: Date.now() - started,
      cached: false,
      heldReason: "Missing criteria or empty, oversized or incorrectly formatted submission.",
      clauses: [],
    };
  }

  const deterministic = runTechnicalAgentSync(rubric, submission.content, reqAnalysis.requirements, deps.trustedCriteria);
  if (deterministic.size === rubric.clauses.length) {
    const clauses = rubric.clauses.map((_, idx) => deterministic.get(idx)!);
    const uncertain = clauses.some((c) => c.status === "uncertain");
    const approved = !uncertain && clauses.every((c) => c.passed);
    return {
      provider: "deterministic",
      independentGroup: "deterministic-rules",
      model: "rubric-adapters-v2",
      status: "answered",
      outcome: uncertain ? "needs_manual_review" : approved ? "approved" : "rejected",
      approved,
      confidence: uncertain ? 0 : 100,
      durationMs: Date.now() - started,
      cached: false,
      heldReason: uncertain ? "Deterministic adapter could not verify all external references." : undefined,
      clauses,
    };
  }

  const promptReview = requiresPromptReview(rubric, submission.content);
  if (adapter.id === "deterministic" || promptReview) {
    const clauses = rubric.clauses.map((_, idx) =>
      deterministic.get(idx) ?? {
        index: idx,
        passed: false,
        status: "uncertain" as const,
        confidence: 0,
        evidence: "",
        reason: "Semantic clause requires an authorized model or independent reviewer.",
      },
    );
    return {
      provider: adapter.id,
      independentGroup: adapter.independentGroup,
      model: promptReview ? "input-validation" : model,
      status: "answered",
      outcome: "needs_manual_review",
      approved: false,
      confidence: 0,
      durationMs: Date.now() - started,
      cached: false,
      heldReason: promptReview ? "The submission or rubric triggered a security check and requires independent review."
        : "Deterministic-only verification leaves semantic clauses for manual or LLM review.",
      clauses,
    };
  }

  const key = aiCacheKey({
    policy: JSON.stringify(["rubric-multi-provider-v1", threshold, [...deterministic]]),
    provider: adapter.id,
    model,
    rubricHash,
    submissionHash,
  });

  if (deps.useCache !== false) {
    const hit = cache.get(key);
    if (hit) {
      await deps.recordTelemetry?.({
        provider: adapter.id,
        model,
        agentRole: "orchestrator",
        status: "cached",
        latencyMs: 0,
        cached: true,
      });
      return { ...hit, cached: true, durationMs: Date.now() - started };
    }
  }

  const breakerKey = `${adapter.id}:${model}`;
  if (!breaker.allowRequest(breakerKey)) {
    await deps.recordTelemetry?.({
      provider: adapter.id,
      model,
      agentRole: "orchestrator",
      status: "circuit_open",
      latencyMs: Date.now() - started,
      errorKind: "circuit_open",
      detail: "Circuit breaker open due to recent provider failures.",
    });
    return {
      provider: adapter.id,
      independentGroup: adapter.independentGroup,
      model,
      status: "circuit_open",
      outcome: "needs_manual_review",
      approved: false,
      confidence: 0,
      durationMs: Date.now() - started,
      cached: false,
      errorKind: "circuit_open",
      heldReason: `${adapter.label} circuit breaker is open during cooldown.`,
      clauses: [],
    };
  }

  const userMessage = buildUserMessage(rubric, submission, makeNonce());
  const attemptTimeoutMs = Math.min(20_000, Math.max(1, deps.budgetMs ?? 20_000));
  const resilience = await runWithFallback<JudgePayload>(
    [
      {
        label: `${adapter.id}:${model}`,
        ask: async () => {
          try {
            const resp = await withDeadline(
              adapter.generateStructured({ userMessage, model, timeoutMs: attemptTimeoutMs }), attemptTimeoutMs,
            );
            if (resp.kind !== "ok") return resp;
            const parsed = JudgePayloadSchema.safeParse(resp.value);
            if (!parsed.success) return { kind: "unusable", reason: "Provider response failed schema validation." };
            return { kind: "ok", value: parsed.data };
          } catch (error) {
            const classified = classifyError(error);
            if (classified.cause === "quota" || classified.cause === "timeout" || classified.cause === "unreachable") {
              breaker.recordFailure(breakerKey, classified.cause);
            }
            throw error;
          }
        },
      },
    ],
    {
      attemptsPerRoute: 2,
      budgetMs: deps.budgetMs ?? 45_000,
      attemptTimeoutMs,
      baseBackoffMs: 400,
      maxBackoffMs: 2_000,
      quotaMaxWaitMs: 2_500,
    },
    {
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      now: Date.now,
      random: Math.random,
    },
  );

  const durationMs = Date.now() - started;
  if (resilience.kind === "refused") {
    breaker.recordSuccess(breakerKey);
    await deps.recordTelemetry?.({
      provider: adapter.id,
      model,
      agentRole: "critic",
      status: "refused",
      latencyMs: durationMs,
      detail: "Model refused evaluation.",
    });
    return {
      provider: adapter.id,
      independentGroup: adapter.independentGroup,
      model,
      status: "refused",
      outcome: "needs_manual_review",
      approved: false,
      confidence: 0,
      durationMs,
      cached: false,
      heldReason: "The provider declined to evaluate the submission.",
      clauses: [],
    };
  }

  if (resilience.kind === "unavailable") {
    if (resilience.cause === "unusable" || resilience.routesTried.length === 0)
      breaker.recordFailure(breakerKey, resilience.cause);
    await deps.recordTelemetry?.({
      provider: adapter.id,
      model,
      agentRole: "orchestrator",
      status: resilience.cause,
      latencyMs: durationMs,
      errorKind: resilience.cause,
      detail: resilience.lastUnusableReason ?? resilience.cause,
    });
    return {
      provider: adapter.id,
      independentGroup: adapter.independentGroup,
      model,
      status: "unavailable",
      outcome: "needs_manual_review",
      approved: false,
      confidence: 0,
      durationMs,
      cached: false,
      errorKind: resilience.cause,
      heldReason: resilience.lastUnusableReason ?? `Provider unavailable (${resilience.cause}).`,
      clauses: [],
    };
  }

  breaker.recordSuccess(breakerKey);
  const policy = runPolicyEngine(resilience.value, rubric, submission.content, threshold, deterministic, true);
  const finalResult: ProviderEvaluationResult = {
    provider: adapter.id,
    independentGroup: adapter.independentGroup,
    model,
    status: "answered",
    outcome: policy.outcome,
    approved: policy.approved,
    confidence: resilience.value.confidence,
    durationMs,
    cached: false,
    heldReason: policy.heldReason,
    clauses: policy.clauses,
  };
  await deps.recordTelemetry?.({
    provider: adapter.id,
    model,
    agentRole: "policy",
    status: "ok",
    latencyMs: durationMs,
  });
  if (deps.useCache !== false) {
    cache.set(key, finalResult);
  }
  return finalResult;
}

export async function runMultiProviderComparison(
  rubric: Rubric,
  submission: { content: string; workerAddress: string },
  providerIds: AIProviderId[],
  deps: OrchestratorDeps = {},
): Promise<ModelComparisonReport> {
  const registry = deps.registry ?? getProviderRegistry();
  const uniqueProviders = Array.from(new Set(providerIds)).slice(0, 4);
  const results = await Promise.all(
    uniqueProviders.map((id) => evaluateWithAdapter(registry[id], rubric, submission, deps)),
  );
  // A single deterministic evaluation repeated for several selected providers is one result.
  const runs = results.filter((run, index) => results.findIndex(other => other.provider === run.provider) === index);
  const observations = [...new Set([submission.content, rubric.title, ...rubric.clauses]
    .flatMap(text => runSecurityAgent(text).observations))];
  const answeredLlm = runs.filter((r) => r.status === "answered" && r.provider !== "deterministic" && r.model !== "input-validation");
  const distinctGroups = new Set(answeredLlm.map((r) => r.independentGroup));

  const independence: ModelComparisonReport["independence"] =
    answeredLlm.length === 0
      ? "deterministic-only"
      : distinctGroups.size >= 2
        ? "independent-providers"
        : answeredLlm.length >= 2
          ? "same-provider-corroboration"
          : "single-provider";

  const decisive = runs.filter((r) => r.status === "answered" && r.outcome !== "needs_manual_review");
  const disagreementClauses: number[] = [];
  if (decisive.length >= 2) {
    for (let i = 0; i < rubric.clauses.length; i++) {
      const states = new Set(decisive.map((r) => r.clauses.find((c) => c.index === i)?.passed));
      if (states.size > 1) disagreementClauses.push(i);
    }
  }

  let agreement: ModelComparisonReport["agreement"] = "no-ruling";
  let finalPolicyOutcome: VerdictOutcome = "needs_manual_review";
  const missingResponse = runs.some(r => r.provider !== "deterministic" &&
    (r.status !== "answered" || r.outcome === "needs_manual_review"));
  if (!missingResponse && decisive.length === 1) {
    agreement = "single-result";
    finalPolicyOutcome = decisive[0].outcome;
  } else if (decisive.length >= 2) {
    const outcomes = new Set(decisive.map((r) => r.outcome));
    if (outcomes.size === 1 && disagreementClauses.length === 0 && !missingResponse) {
      agreement = "unanimous";
      finalPolicyOutcome = decisive[0].outcome;
    } else {
      agreement = "disagreement";
      finalPolicyOutcome = "needs_manual_review";
    }
  }

  return {
    policy: "rubric-multi-provider-v1",
    rubricHash: hashRubricHex(rubric),
    submissionHash: hashSubmissionHex(submission.content),
    evaluatedAt: new Date().toISOString(),
    independence,
    agreement,
    disagreementClauses,
    finalPolicyOutcome,
    securityObservations: observations,
    runs,
  };
}
