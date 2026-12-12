import * as z from "zod";
import { addressPattern, idPattern, matchesRubric, matchesSubmission, parseRubric, parseSubmission, type Task, type TaskView } from "@/lib/circuit";
import { hashVerdictHex } from "@/lib/hash";
import { buildReviewedVerdict, decisionApproves, reviewHoldHash, validateDecision } from "@/lib/review";
import { chainTime, getSettings, getStats, getTask, getTasks, isReviewer, network, scope } from "@/lib/server/chain";
import { dueSubmissions, judgeAttempt, readEvidence, saveEvidence } from "@/lib/server/storage";
import { operator, verify } from "@/lib/server/verify";
import { readBoundedJson } from "@/lib/server/bounded-json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, status: number) => reply({ error: message }, status);

function expand(task: Task): TaskView {
  const key = scope();
  const rubric = readEvidence<TaskView["rubric"]>(key, task.id, "rubric", task.rubricHash);
  const submission = readEvidence<string>(key, task.id, "submission", task.submissionHash);
  const verdict = readEvidence<NonNullable<TaskView["verdict"]>>(key, task.id, "verdict", task.verdictHash);
  const hold = readEvidence<string>(key, task.id, "hold", task.holdHash);
  return {
    ...task, rubric: matchesRubric(task, rubric) ? rubric : null,
    submission: matchesSubmission(task, submission) ? submission : null,
    verdict: verdict && hashVerdictHex(verdict) === task.verdictHash ? verdict : null,
    hold: hold && reviewHoldHash(hold) === task.holdHash ? hold : null,
    judgeNote: task.status === "SUBMITTED" ? judgeAttempt(key, task.id)?.note ?? null : null,
  };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const viewer = params.get("viewer");
  const page = Number(params.get("page") ?? 0);
  if ((id !== null && !idPattern.test(id)) || !Number.isSafeInteger(page) || page < 0 || page > 100_000) return error("Invalid query.", 400);
  const net = network();
  if (!net.realm) return reply({ serverTime: Date.now() / 1000, network: net, ready: false, tasks: [], task: null, stats: null, config: null, reviewer: false });
  try {
    const [now, config, stats, records, reviewer] = await Promise.all([
      chainTime(), getSettings(), getStats(), id ? getTask(id) : getTasks(page * 12), viewer ? isReviewer(viewer) : false,
    ]);
    if (id && !records) return error("Task was not found in the realm.", 404);
    return reply({
      serverTime: now, network: net, ready: true, config, stats, reviewer,
      task: records && !Array.isArray(records) ? expand(records) : null,
      tasks: Array.isArray(records) ? records.map(expand) : [],
    });
  } catch {
    return error("The Gno.land realm or the evidence database is unavailable.", 503);
  }
}

const command = z.object({
  action: z.enum(["rubric", "submission", "review", "hold", "verify", "monitor"]),
  id: z.string().regex(idPattern).optional(), address: z.string().regex(addressPattern).optional(), value: z.unknown().optional(),
});

export async function POST(request: Request) {
  const body = await readBoundedJson(request, 130_000);
  if (!body.ok) return error("Invalid or oversized JSON.", body.status);
  const parsed = command.safeParse(body.value);
  if (!parsed.success) return error("Invalid request.", 400);
  const { action, id, address, value } = parsed.data;
  if ((action === "verify" || action === "monitor") && !operator(request)) return error("Operator authorization required.", 401);
  if (action !== "monitor" && !id) return error("A task ID is required.", 400);
  try {
    if (action === "monitor") {
      await getSettings();
      const results = [];
      for (const { task } of dueSubmissions(scope(), 1)) results.push({ id: task, result: await verify(task) });
      return reply({ results });
    }
    if (action === "verify") return reply({ result: await verify(id!) });
    const task = await getTask(id!);
    if (!task) return error("Wait for the task to be confirmed on Gno.land.", 409);
    const key = scope();
    if (action === "rubric") {
      const rubric = parseRubric(value);
      if (!matchesRubric(task, rubric)) return error("Criteria do not match the sealed hash.", 409);
      saveEvidence(key, task.id, "rubric", task.rubricHash, rubric);
    }
    if (action === "submission") {
      const submission = parseSubmission(value);
      if (!matchesSubmission(task, submission)) return error("Work does not match the committed hash.", 409);
      saveEvidence(key, task.id, "submission", task.submissionHash, submission);
    }
    if (action === "hold" || action === "review") {
      if (!address || !await isReviewer(address) || address === task.poster || address === task.worker) return error("An independent reviewer is required.", 403);
      if (action === "hold") {
        const reason = typeof value === "string" ? value.trim() : "";
        if (!reason || reason.length > 600 || !task.holdHash || reviewHoldHash(reason) !== task.holdHash) return error("Hold does not match the signed commitment.", 409);
        saveEvidence(key, task.id, "hold", task.holdHash, reason);
      } else {
        const rubric = expand(task).rubric;
        if (!rubric || task.method !== "human" || task.signer !== address) return error("A confirmed human verdict is required.", 409);
        const result = validateDecision(value, rubric.clauses.length);
        if (!result.ok) return error(result.error, 400);
        const verdict = buildReviewedVerdict({
          decision: result.value, outcome: decisionApproves(result.value) ? "approved" : "rejected",
          reviewerAddress: address, rubricTitle: rubric.title, clauseCount: rubric.clauses.length,
        });
        if (hashVerdictHex(verdict) !== task.verdictHash) return error("Verdict does not match the signed commitment.", 409);
        saveEvidence(key, task.id, "verdict", task.verdictHash, verdict);
      }
    }
    return reply({ task: expand(task) });
  } catch {
    return error("The Gno.land realm or the evidence database is unavailable.", 503);
  }
}
