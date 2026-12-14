import * as z from "zod";
import { dailyLimit, idPattern, matchesRubric, matchesSubmission, parseRubric, parseSubmission } from "@/lib/circuit";
import type { Rubric } from "@/lib/hash";
import { runMultiProviderComparison } from "@/lib/ai/orchestrator";
import { inputReviewReason } from "@/lib/verifier";
import { getProviderRegistry, type AIProviderId } from "@/lib/ai/providers";
import { sharedCircuitBreaker } from "@/lib/ai/resilience";
import { trustedRulings } from "@/lib/server/verification-policy";
import { getTask, scope } from "@/lib/server/chain";
import { verifierResources } from "@/lib/server/realm-context";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { mutationError, throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { consumeDailyQuota, readEvidence } from "@/lib/server/storage";
import { recordProviderTelemetry, summarizeProviderTelemetry } from "@/lib/server/storage-ops";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

const providerEnum = z.enum(["gemini", "openai-compatible", "ollama", "anthropic", "deterministic"]);
const compareInput = z.strictObject({
  bountyId: z.string().regex(idPattern).optional(),
  title: z.string().min(1).max(120).optional(),
  clauses: z.array(z.string().min(1).max(250)).min(1).max(8).optional(),
  submission: z.string().min(1).max(16_000).optional(),
  providers: z.array(providerEnum).min(1).max(4).default(["deterministic"]),
  consent: z.boolean().default(false),
});

export async function GET(request: Request) {
  if (throttle(request, "ai-providers-read", 35)) return reply({ error: "Provider status queries are rate limited." }, 429);
  try {
    const registry = getProviderRegistry();
    const key = scope();
    const since = Date.now() - 7 * 86_400_000;
    const [providers, telemetry] = await Promise.all([
      Promise.all((Object.keys(registry) as AIProviderId[]).map((id) => registry[id].checkHealth())),
      summarizeProviderTelemetry(key, since).catch(() => []),
    ]);
    return reply({
      providers,
      circuitBreakers: sharedCircuitBreaker.snapshot(),
      telemetry,
      limits: {
        localModelRequired: false,
        freeTierNote: "Gemini runs under bounded daily quotas; deterministic verification runs offline without model APIs.",
      },
    });
  } catch {
    return reply({ error: "Provider telemetry is temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const denied = mutationError(request);
  if (denied) return reply({ error: "Use a same-site JSON request." }, denied);
  if (throttle(request, "ai-compare", 6)) return reply({ error: "Model comparisons are rate limited." }, 429);
  const raw = await readBoundedJson(request, 28_000);
  if (!raw.ok) return reply({ error: "Invalid comparison payload." }, raw.status);
  const parsed = compareInput.safeParse(raw.value);
  if (!parsed.success) return reply({ error: "Provide valid rubric, submission, and providers." }, 400);

  const key = scope();
  const { bountyId, providers, consent } = parsed.data;
  if (new Set(providers).size !== providers.length) return reply({ error: "Select each provider once." }, 400);
  const usesAnyLlm = providers.some((p) => p !== "deterministic");

  if (usesAnyLlm && !consent) {
    return reply({ error: "Explicit consent is required before sending text to an AI provider." }, 400);
  }

  let rubric: Rubric | null = null;
  let content: string | null = null;
  let workerAddress = "";

  try {
    if (bountyId) {
      const task = await getTask(bountyId);
      if (!task) return reply({ error: "Bounty not found." }, 404);
      const [storedRubric, storedSubmission] = await Promise.all([
        readEvidence<Rubric>(key, task.id, "rubric", task.rubricHash),
        readEvidence<string>(key, task.id, "submission", task.submissionHash),
      ]);
      if (!storedRubric || !storedSubmission || !matchesRubric(task, storedRubric) || !matchesSubmission(task, storedSubmission)) {
        return reply({ error: "Matching public rubric and submission evidence are unavailable for this bounty." }, 409);
      }
      rubric = storedRubric;
      content = storedSubmission;
      workerAddress = task.worker;
    } else {
      rubric = parseRubric({ title: parsed.data.title, clauses: parsed.data.clauses });
      content = parseSubmission(parsed.data.submission);
      if (!rubric || !content) return reply({ error: "Provide a valid title, criteria list, and submission text." }, 400);
    }

    if (usesAnyLlm) {
      if (sessionMutationError(request)) return reply({ error: "Use a same-origin session." }, 403);
      const session = await currentWalletSession(request);
      if (!session) return reply({ error: "Sign in with Adena to compare models." }, 401);
      if (!inputReviewReason(rubric, content)) {
        const registry = getProviderRegistry();
        if (providers.some(id => id !== "deterministic" && !registry[id].isConfigured()))
          return reply({ error: "A selected model is not configured." }, 503);
        const quota = verifierResources(key);
        if (!(await consumeDailyQuota(quota + ":compare:" + session.wallet, 3)) ||
            !(await consumeDailyQuota(quota, dailyLimit)))
          return reply({ error: "Daily comparison quota exhausted. Deterministic checks remain available." }, 429);
      }
    }

    const trusted = await trustedRulings(rubric, content);

    const report = await runMultiProviderComparison(
      rubric,
      { content, workerAddress },
      providers,
      {
        trustedCriteria: trusted,
        recordTelemetry: (entry) => recordProviderTelemetry(key, entry).catch(() => 0),
      },
    );
    return reply({ report });
  } catch {
    return reply({ error: "Multi-provider comparison failed." }, 503);
  }
}
