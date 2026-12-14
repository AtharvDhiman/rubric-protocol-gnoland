import * as z from "zod";
import { addressPattern, hashPattern } from "@/lib/circuit";
import {
  AGENT_CAPABILITIES,
  matchBountyToCapabilities,
  runBoundedAgentPipeline,
} from "@/lib/agents/pipeline";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { scope } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { readEvidence, taskPage } from "@/lib/server/storage";
import {
  agentPerformanceMetrics,
  claimAgentJob,
  enqueueAgentJob,
  finishAgentJob,
  listAgentExecutions,
  listAgentJobs,
  recoverStaleAgentJobs,
} from "@/lib/server/storage-ops";
import type { Rubric } from "@/lib/hash";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

const capEnum = z.enum(AGENT_CAPABILITIES);
const postSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("enqueue"),
    task: z.string().regex(hashPattern),
    capability: capEnum,
    priority: z.number().int().min(0).max(10).optional(),
    deadlineMinutes: z.number().int().min(5).max(1440).optional(),
    idempotencyKey: z.string().min(4).max(80).optional(),
  }),
  z.strictObject({
    action: z.literal("claim"),
    capability: capEnum.optional(),
  }),
  z.strictObject({
    action: z.literal("execute"),
    task: z.string().regex(hashPattern),
    capability: capEnum,
    evidenceText: z.string().min(1).max(64_000),
    jobId: z.string().max(64).optional(),
    leaseToken: z.string().max(64).optional(),
  }),
  z.strictObject({
    action: z.literal("recover"),
  }),
]);

export async function GET(request: Request) {
  if (throttle(request, "agent-jobs-read", 40)) return reply({ error: "Agent jobs endpoint rate limited." }, 429);
  const url = new URL(request.url);
  const walletParam = url.searchParams.get("wallet")?.trim() ?? "";
  if (walletParam && !addressPattern.test(walletParam)) {
    return reply({ error: "Invalid Gno wallet filter." }, 400);
  }
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days") ?? 30) || 30));

  try {
    const key = scope();
    await recoverStaleAgentJobs(key);
    const [jobs, executions, performance, openPage] = await Promise.all([
      listAgentJobs(key, walletParam || undefined),
      listAgentExecutions(key, walletParam || undefined),
      agentPerformanceMetrics(key, Date.now() - days * 86_400_000),
      taskPage(key, { status: "OPEN", limit: 15 }),
    ]);

    const matchedBounties = await Promise.all(
      openPage.tasks.map(async (task) => {
        const rubric = await readEvidence<Rubric>(key, task.id, "rubric", task.rubricHash);
        const capabilities = rubric ? matchBountyToCapabilities(rubric.clauses, rubric.category) : [];
        return {
          id: task.id,
          title: rubric?.title ?? task.id.slice(0, 12),
          category: rubric?.category ?? "Uncategorized",
          amount: task.amount,
          deadline: task.deadline,
          capabilities,
        };
      }),
    );

    return reply({
      capabilities: AGENT_CAPABILITIES,
      matchedBounties,
      jobs,
      executions,
      performance,
    });
  } catch {
    return reply({ error: "Agent scheduler is temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "agent-jobs-write", 20)) return reply({ error: "Agent requests rate limited." }, 429);

  const body = await readBoundedJson(request, 72_000);
  if (!body.ok) return reply({ error: "Invalid agent job payload." }, body.status);
  const parsed = postSchema.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Check agent job request fields." }, 400);

  const session = await currentWalletSession(request);
  if (!session) return reply({ error: "Sign in with your wallet to schedule or run agents." }, 401);

  const key = scope();
  try {
    if (parsed.data.action === "recover") {
      const recovered = await recoverStaleAgentJobs(key);
      return reply({ recovered });
    }

    if (parsed.data.action === "enqueue") {
      const deadlineAt = Date.now() + (parsed.data.deadlineMinutes ?? 120) * 60_000;
      const id = await enqueueAgentJob(key, {
        task: parsed.data.task,
        agentWallet: session.wallet,
        capability: parsed.data.capability,
        priority: parsed.data.priority ?? 1,
        deadlineAt,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return reply({ enqueued: Boolean(id), jobId: id }, 201);
    }

    if (parsed.data.action === "claim") {
      await recoverStaleAgentJobs(key);
      const leased = await claimAgentJob(key, session.wallet, parsed.data.capability);
      return reply({ claimed: Boolean(leased), job: leased });
    }

    // execute
    const { task, capability, evidenceText, jobId, leaseToken } = parsed.data;
    const open = await taskPage(key, { search: task, limit: 1 });
    const record = open.tasks.find((t) => t.id === task);
    if (!record) return reply({ error: "Bounty task not found in local index." }, 404);
    const rubric = await readEvidence<Rubric>(key, task, "rubric", record.rubricHash);
    if (!rubric) return reply({ error: "Bounty rubric evidence is unavailable locally." }, 404);

    const output = await runBoundedAgentPipeline(key, {
      taskId: task,
      rubric,
      evidenceText,
      agentWallet: session.wallet,
      capability,
      jobId: jobId ?? null,
    });

    if (jobId && leaseToken) {
      await finishAgentJob(
        key,
        jobId,
        leaseToken,
        output.readyToSubmit ? "completed" : "retry",
        { pipelineId: output.pipelineId, readyToSubmit: output.readyToSubmit },
        output.readyToSubmit ? "" : "Pre-submission clause check failed; queued for retry.",
        Date.now() + 60_000,
      );
    }

    return reply({ pipeline: output });
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : "Agent execution failed." }, 500);
  }
}
