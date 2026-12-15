import { verifierResources } from "@/lib/server/realm-context";
import * as z from "zod";
import { dailyLimit, idPattern, matchesRubric, parseSubmission } from "@/lib/circuit";
import type { Rubric } from "@/lib/hash";
import { criterionKind } from "@/lib/v2-evidence";
import { inputReviewReason, runVerdict } from "@/lib/verifier";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { getTask, scope } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { consumeDailyQuota, readEvidence } from "@/lib/server/storage";

export const runtime = "nodejs";
const schema = z.strictObject({ id: z.string().regex(idPattern), content: z.string().max(16000), consent: z.literal(true) });
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  // The private review UI waits 30 seconds, including authentication and transport.
  const judgeDeadlineMs = Date.now() + 25_000;
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "private-audit", 4)) return reply({ error: "Audit requests are rate limited." }, 429);
  const raw = await readBoundedJson(request, 60_000);
  if (!raw.ok) return reply({ error: "Invalid audit request." }, raw.status);
  const parsed = schema.safeParse(raw.value);
  if (!parsed.success) return reply({ error: "Explicit consent is required for Gemini draft review." }, 400);
  const submission = parseSubmission(parsed.data.content);
  if (!submission) return reply({ error: "Provide a nonempty draft." }, 400);
  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Sign in with Adena for a private Gemini review." }, 401);
    const task = await getTask(parsed.data.id);
    const key = scope();
    const quota = verifierResources(key);
    const rubric = task && await readEvidence<Rubric>(key, task.id, "rubric", task.rubricHash);
    if (!task || !rubric || !matchesRubric(task, rubric)) return reply({ error: "Matching sealed criteria are unavailable." }, 404);
    const criteria = rubric.clauses.flatMap((clause, index) => criterionKind(clause) === "semantic" ? [{ clause, index }] : []);
    if (!criteria.length) return reply({ model: null, criteria: [] });
    const review = inputReviewReason(rubric, submission);
    if (review) return reply({ error: review, outcome: "needs_manual_review", advisory: true }, 422);
    if (!process.env.GEMINI_API_KEY) return reply({ error: "Gemini is unavailable. Use the browser-local checks." }, 503);
    const canRun = await consumeDailyQuota(quota + ":private-audit:" + session.wallet, 1) &&
      await consumeDailyQuota(quota + ":private-audit", 2) && await consumeDailyQuota(quota, dailyLimit);
    if (!canRun) return reply({ error: "The free review quota is used. Browser-local checks remain available." }, 429);
    const outcome = await runVerdict({ title: rubric.title, clauses: criteria.map(item => item.clause) },
      { content: submission, workerAddress: "" }, { provider: "gemini", requireGrounding: true, judgeDeadlineMs });
    if (outcome.holdKind === "operational") return reply({ error: "Gemini could not finish. Use the browser-local checks." }, 503);
    return reply({ model: outcome.model, criteria: outcome.clauses.map(clause => ({
      ...clause, index: criteria[clause.index]?.index ?? clause.index,
    })), advisory: true });
  } catch {
    return reply({ error: "The preliminary review is temporarily unavailable." }, 503);
  }
}
