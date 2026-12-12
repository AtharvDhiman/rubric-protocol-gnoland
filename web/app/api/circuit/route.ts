import { after } from "next/server";
import * as z from "zod";
import {
  addressPattern,
  idPattern,
  matchesRubric,
  matchesSubmission,
  parseRubric,
  parseSubmission,
  type Task,
  type TaskView,
} from "@/lib/circuit";
import { hashVerdictHex } from "@/lib/hash";
import { buildReviewedVerdict, decisionApproves, reviewHoldHash, validateDecision } from "@/lib/review";
import {
  awaitingRealmApproval,
  chainTime,
  getSettings,
  getStats,
  getTask,
  isReviewer,
  network,
  scope,
  walletFunds,
} from "@/lib/server/chain";
import { allTasks, analytics, health, queue, selectTasks } from "@/lib/server/dashboard";
import { verifiedNote } from "@/lib/server/notes";
import { capture, matchesEvent } from "@/lib/server/receipts";
import {
  checkDatabase,
  reviewActivity,
  heartbeat,
  receipts,
  holdNotes,
  saveNote,
  judgeAttempt,
  readEvidence,
  saveEvidence,
} from "@/lib/server/storage";
import { operator, verify } from "@/lib/server/verify";
import { runMonitor } from "@/lib/server/monitor";
import { verifierConfigured } from "@/lib/server/gnokey";
import { readBoundedJson } from "@/lib/server/bounded-json";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, status: number) => reply({ error: message }, status);

async function evidenceStorageAvailable() {
  try {
    await checkDatabase();
    return true;
  } catch {
    return false;
  }
}

async function expand(task: Task): Promise<TaskView> {
  const key = scope();
  const [rubric, submission, verdict, hold, attempt] = await Promise.all([
    readEvidence<TaskView["rubric"]>(key, task.id, "rubric", task.rubricHash),
    readEvidence<string>(key, task.id, "submission", task.submissionHash),
    readEvidence<NonNullable<TaskView["verdict"]>>(key, task.id, "verdict", task.verdictHash),
    readEvidence<string>(key, task.id, "hold", task.holdHash),
    task.status === "SUBMITTED" ? judgeAttempt(key, task.id) : undefined,
  ]);
  return {
    ...task,
    rubric: matchesRubric(task, rubric) ? rubric : null,
    submission: matchesSubmission(task, submission) ? submission : null,
    verdict: verdict && hashVerdictHex(verdict) === task.verdictHash ? verdict : null,
    hold: hold && reviewHoldHash(hold) === task.holdHash ? hold : null,
    judgeNote: attempt?.note ?? null,
  };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const viewer = params.get("viewer");
  const page = Number(params.get("page") ?? 0);
  if ((id !== null && !idPattern.test(id)) || !Number.isSafeInteger(page) || page < 0 || page > 100_000)
    return error("Invalid query.", 400);
  const net = network();
  const offline = (awaitingApproval: boolean) =>
    reply({
      serverTime: Date.now() / 1000,
      network: net,
      ready: false,
      awaitingApproval,
      tasks: [],
      task: null,
      stats: null,
      config: null,
      reviewer: false,
    });
  if (!net.realm) return offline(false);
  try {
    if (viewer && !addressPattern.test(viewer)) return error("Invalid address.", 400);
    if (params.has("funds") && viewer) {
      if (!(await evidenceStorageAvailable()))
        return error("Bounty signing requires a writable evidence database.", 503);
      return reply(await walletFunds(viewer));
    }
    const pending = net.chainId === "onyx-1" && (await awaitingRealmApproval().catch(() => false));
    if (pending) return offline(true);
    const [now, config, stats, detail, reviewer, funds] = await Promise.all([
      chainTime(),
      getSettings(),
      getStats(),
      id ? getTask(id) : null,
      viewer ? isReviewer(viewer) : false,
      viewer ? walletFunds(viewer).catch(() => null) : null,
    ]);
    if (!(await evidenceStorageAvailable())) return error("The evidence database is unavailable.", 503);
    if (id && !detail) return error("Task was not found in the realm.", 404);
    const view = params.get("view");
    const overview = view === "stats" || view === "monitor";
    const records = id || view === "create" ? [] : await Promise.all((await allTasks(stats)).map(expand));
    const events = detail
      ? (await receipts(scope(), detail.id)).filter((r) => matchesEvent(detail, r))
      : view === "mine" && viewer
        ? await receipts(scope())
        : [];
    const pageData = selectTasks(
      records,
      params,
      viewer,
      events,
      view === "mine" && viewer ? await reviewActivity(scope(), viewer) : [],
    );
    return reply({
      serverTime: now,
      network: net,
      ready: true,
      config,
      stats,
      reviewer,
      funds,
      task: detail ? await expand(detail) : null,
      ...pageData,
      receipts: detail ? events : [],
      notes: detail ? await holdNotes(scope(), detail.id) : [],
      ...(overview
        ? {
            analytics: analytics(records, config.feeBps),
            health: await health(config),
            queue: await queue(records),
          }
        : {}),
    });
  } catch {
    return error("The Gno.land realm or the evidence database is unavailable.", 503);
  }
}

const command = z.object({
  action: z.enum(["rubric", "submission", "review", "hold", "verify", "monitor", "note", "receipt"]),
  tx: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  id: z.string().regex(idPattern).optional(),
  address: z.string().regex(addressPattern).optional(),
  value: z.unknown().optional(),
});

export async function POST(request: Request) {
  const body = await readBoundedJson(request, 130_000);
  if (!body.ok) return error("Invalid or oversized JSON.", body.status);
  const parsed = command.safeParse(body.value);
  if (!parsed.success) return error("Invalid request.", 400);
  const { action, id, address, value } = parsed.data;
  if ((action === "verify" || action === "monitor") && !operator(request))
    return error("Operator authorization required.", 401);
  if (action !== "monitor" && !id) return error("A task ID is required.", 400);
  try {
    if (action === "monitor") return reply(await runMonitor());
    if (action === "verify") return reply({ result: await verify(id!) });
    const task = await getTask(id!);
    if (!task) return error("Wait for the task to be confirmed on Gno.land.", 409);
    const key = scope();
    if (action === "note") {
      if (
        !address ||
        task.status !== "HELD" ||
        task.poster === address ||
        task.worker === address ||
        !(await isReviewer(address)) ||
        (await chainTime()) >= task.deadline + (await getSettings()).grace
      )
        return error("An independent reviewer and an active hold are required.", 403);
      const url = new URL(request.url);
      // Next may normalize loopback URLs to localhost. Adena signs the visible origin.
      const host = request.headers.get("host") ?? "";
      const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && network().chainId === "dev";
      const origin = process.env.RUBRIC_ORIGIN || (local ? `${url.protocol}//${host}` : url.origin);
      const verified = verifiedNote(task, network(), origin, address, value);
      if (!verified) return error("Invalid or expired review signature.", 403);
      if (!(await saveNote(key, task.id, verified.nonce, verified.note)))
        return error("This signed note was already recorded.", 409);
    }
    if (action === "receipt" && !parsed.data.tx) return error("Missing transaction hash.", 400);
    if (action === "rubric") {
      const rubric = parseRubric(value);
      if (!matchesRubric(task, rubric)) return error("Criteria do not match the sealed hash.", 409);
      await saveEvidence(key, task.id, "rubric", task.rubricHash, rubric);
    }
    if (action === "submission") {
      const submission = parseSubmission(value);
      if (!matchesSubmission(task, submission)) return error("Work does not match the committed hash.", 409);
      const saved = await saveEvidence(key, task.id, "submission", task.submissionHash, submission);
      if (saved && process.env.VERCEL === "1" && process.env.GEMINI_API_KEY && verifierConfigured()) {
        after(async () => {
          try {
            const result = await verify(task.id);
            await heartbeat(key, true, result);
          } catch {
            await heartbeat(key, false, "Verification could not complete. The monitor will retry.").catch(
              () => undefined,
            );
          }
        });
      }
    }
    if (action === "hold" || action === "review") {
      if (!address || !(await isReviewer(address)) || address === task.poster || address === task.worker)
        return error("An independent reviewer is required.", 403);
      if (action === "hold") {
        const reason = typeof value === "string" ? value.trim() : "";
        if (!reason || reason.length > 600 || !task.holdHash || reviewHoldHash(reason) !== task.holdHash)
          return error("Hold does not match the signed commitment.", 409);
        await saveEvidence(key, task.id, "hold", task.holdHash, reason);
      } else {
        const rubric = (await expand(task)).rubric;
        if (!rubric || task.method !== "human" || task.signer !== address)
          return error("A confirmed human verdict is required.", 409);
        const result = validateDecision(value, rubric.clauses.length);
        if (!result.ok) return error(result.error, 400);
        const verdict = buildReviewedVerdict({
          decision: result.value,
          outcome: decisionApproves(result.value) ? "approved" : "rejected",
          reviewerAddress: address,
          rubricTitle: rubric.title,
          clauseCount: rubric.clauses.length,
        });
        if (hashVerdictHex(verdict) !== task.verdictHash)
          return error("Verdict does not match the signed commitment.", 409);
        await saveEvidence(key, task.id, "verdict", task.verdictHash, verdict);
      }
    }
    if (parsed.data.tx) {
      const found = await capture(task, parsed.data.tx).catch(() => false);
      if (action === "receipt" && !found) return error("Transaction does not match this task.", 409);
    }
    return reply({ task: await expand(task) });
  } catch {
    if (action === "monitor")
      await heartbeat(scope(), false, "Monitor could not complete the cycle.").catch(() => undefined);
    return error("The Gno.land realm or the evidence database is unavailable.", 503);
  }
}
