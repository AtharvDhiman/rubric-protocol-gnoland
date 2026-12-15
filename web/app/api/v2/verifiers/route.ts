import * as z from "zod";
import { addressPattern, dailyLimit, idPattern, matchesRubric, matchesSubmission } from "@/lib/circuit";
import { categories, hashVerdictHex, type Rubric } from "@/lib/hash";
import { quorumPolicy, verifierAssessmentSchema } from "@/lib/quorum";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { chainTime, getSettings, getTask, getVerifierQuorum, network, quorumVersion, scope } from "@/lib/server/chain";
import { mutationError, throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { consumeDailyQuota, dbRun, dbFirst, readEvidence } from "@/lib/server/storage";
import { verifierResources } from "@/lib/server/realm-context";
import {
  claimVerifierJob,
  recoverStaleVerifierJobs,
  releaseVerifierJob,
  upsertVerifierProfile,
} from "@/lib/server/storage-ops";
import { runVerification, verificationPolicy } from "@/lib/server/verification-policy";
import { buildVerifierNetworkOverview } from "@/lib/server/verifiers";
import { criterionKind } from "@/lib/v2-evidence";
import { inputReviewReason, judgeConfigured, type JudgeProvider } from "@/lib/verifier";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

const registerSchema = z.strictObject({
  action: z.literal("register"),
  name: z.string().trim().min(2).max(60),
  capabilities: z.array(z.string().trim().min(1).max(60)).min(1).max(12),
  categories: z.array(z.enum(categories)).min(1).max(4),
  providerMode: z.enum(["gemini", "openai-compatible", "ollama", "deterministic"]).default("gemini"),
  operatorNote: z.string().trim().max(240).default(""),
  available: z.boolean().default(true),
});

const heartbeatSchema = z.strictObject({
  action: z.literal("heartbeat"),
  available: z.boolean(),
});

const claimSchema = z.strictObject({
  action: z.literal("claim"),
  taskId: z.string().regex(idPattern),
});

const releaseSchema = z.strictObject({
  action: z.literal("release"),
  taskId: z.string().regex(idPattern),
  token: z.string().uuid(),
  reason: z.string().max(240).optional(),
});

const recoverSchema = z.strictObject({
  action: z.literal("recover-timeouts"),
});

const prepareVoteSchema = z.strictObject({
  action: z.literal("prepare-vote"),
  taskId: z.string().regex(idPattern),
  token: z.string().uuid().optional(),
  provider: z.enum(["gemini", "anthropic"]).default("gemini"),
  consent: z.boolean().default(false),
});

const postSchema = z.discriminatedUnion("action", [
  registerSchema,
  heartbeatSchema,
  claimSchema,
  releaseSchema,
  recoverSchema,
  prepareVoteSchema,
]);

export async function GET(request: Request) {
  if (throttle(request, "verifiers-read", 45)) return reply({ error: "Verifier queries are rate limited." }, 429);
  const wallet = new URL(request.url).searchParams.get("wallet");
  if (wallet !== null && !addressPattern.test(wallet)) {
    return reply({ error: "Enter a valid Gno wallet address." }, 400);
  }
  try {
    return reply(await buildVerifierNetworkOverview(wallet ?? undefined));
  } catch {
    return reply({ error: "Verifier network telemetry is temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  // This wallet request has a 45-second limit including the lease and evidence reads.
  const judgeDeadlineMs = Date.now() + 39_000;
  const denied = sessionMutationError(request) ?? mutationError(request);
  if (denied) return reply({ error: "Use a same-origin JSON request." }, denied);
  if (throttle(request, "verifiers-write", 20)) return reply({ error: "Verifier actions are rate limited." }, 429);

  const raw = await readBoundedJson(request, 12_000);
  if (!raw.ok) return reply({ error: "Invalid verifier request." }, raw.status);
  const parsed = postSchema.safeParse(raw.value);
  if (!parsed.success) return reply({ error: "Check verifier request fields." }, 400);

  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Sign in with Adena to perform verifier network actions." }, 401);
    const key = scope();
    const wallet = session.wallet;
    const data = parsed.data;

    if (data.action === "register") {
      await upsertVerifierProfile(key, wallet, {
        name: data.name,
        capabilities: Array.from(new Set(data.capabilities)),
        categories: Array.from(new Set(data.categories)),
        providerMode: data.providerMode,
        operatorNote: data.operatorNote,
        available: data.available,
      });
      return reply({ registered: true, wallet });
    }

    if (data.action === "heartbeat") {
      const now = Date.now();
      const updated = await dbRun(
        "UPDATE verifier_profiles SET available=?, last_heartbeat=?, updated_at=? WHERE scope=? AND wallet=?",
        data.available ? 1 : 0, now, now, key, wallet,
      );
      if (!updated) return reply({ error: "Register a verifier profile before updating availability." }, 404);
      return reply({ available: data.available, wallet });
    }

    if (data.action === "recover-timeouts") {
      const expired = await recoverStaleVerifierJobs(key);
      return reply({ recoveredLeases: expired });
    }

    if (data.action === "release") {
      const released = await releaseVerifierJob(key, data.taskId, wallet, data.token, data.reason ?? "Released by verifier.");
      return released ? reply({ released: true }) : reply({ error: "Active claim lease not found for this wallet." }, 409);
    }

    // Both claim & prepare-vote require compatible quorum realm + interested-party checks
    const net = network();
    if (!["dev", "onyx-1"].includes(net.chainId)) return reply({ error: "This network is read-only." }, 403);
    if (!(await quorumVersion())) {
      return reply({ error: "This realm does not support independent verifier quorum." }, 409);
    }
    const [task, quorum, config, now] = await Promise.all([
      getTask(data.taskId),
      getVerifierQuorum(data.taskId),
      getSettings(),
      chainTime(),
    ]);
    if (!task || !quorum) return reply({ error: "Quorum bounty not found." }, 404);
    if (
      wallet === task.poster ||
      wallet === task.worker ||
      wallet === config.admin ||
      wallet === config.verifier ||
      wallet === config.feeRecipient ||
      task.teamShares?.some((s) => s.wallet === wallet)
    ) {
      return reply({ error: "Interested parties cannot participate in quorum verification for this bounty." }, 403);
    }
    if (!quorum.members.includes(wallet)) {
      return reply({ error: "This wallet is not in the sealed three-verifier roster for this bounty." }, 403);
    }
    if (task.status !== "SUBMITTED" || now >= quorum.voteUntil || quorum.referable) {
      return reply({ error: "Quorum voting window is closed or already referable." }, 409);
    }
    if (quorum.votes.some((v) => v.verifier === wallet)) {
      return reply({ error: "This wallet has already recorded a vote on-chain." }, 409);
    }

    if (data.action === "claim") {
      const claim = await claimVerifierJob(key, task.id, wallet);
      if (!claim) return reply({ error: "This verification job is currently claimed or completed." }, 409);
      return reply({ claim });
    }

    // Preparing a report neither sends a vote nor consumes a lease.
    if (data.token && !await dbFirst(
      "SELECT 1 FROM verifier_jobs WHERE scope=? AND task=? AND verifier=? AND status='claimed' AND lease_token=? AND lease_until>?",
      key, task.id, wallet, data.token, Date.now(),
    )) return reply({ error: "Reclaim this verification job before preparing a vote." }, 409);
    const [rubric, submission] = await Promise.all([
      readEvidence<Rubric>(key, task.id, "rubric", task.rubricHash),
      readEvidence<string>(key, task.id, "submission", task.submissionHash),
    ]);
    if (!rubric || !submission || !matchesRubric(task, rubric) || !matchesSubmission(task, submission)) {
      return reply({ error: "Matching rubric and submission evidence must be published first." }, 409);
    }
    const needsLlm = rubric.clauses.some((clause) => criterionKind(clause) === "semantic");
    if (needsLlm) {
      if (!data.consent) return reply({ error: "Explicit consent is required to invoke an AI model for semantic clauses." }, 400);
      const review = inputReviewReason(rubric, submission);
      if (review) return reply({ error: review, outcome: "needs_manual_review", confidence: 0 }, 422);
      if (!judgeConfigured(data.provider as JudgeProvider)) {
        return reply({ error: `Provider ${data.provider} is not configured on this server.` }, 503);
      }
      const quota = verifierResources(key);
      const ok = await consumeDailyQuota(quota + ":verifier-prep:" + wallet, 4) && await consumeDailyQuota(quota, dailyLimit);
      if (!ok) return reply({ error: "Free-tier model quota exhausted. Prepare vote locally with verifier-runner.ts." }, 429);
    }

    const result = await runVerification(rubric, { content: submission, workerAddress: task.worker }, {
      provider: data.provider, judgeDeadlineMs,
    });
    if (result.outcome === "needs_manual_review" || result.confidence < 70) {
      return reply({
        error: result.heldReason || "Verification could not produce a decisive high-confidence verdict. Refer or leave for independent review.",
        outcome: result.outcome,
        confidence: result.confidence,
      }, 422);
    }

    const assessment = verifierAssessmentSchema.parse({
      policy: quorumPolicy,
      evaluationPolicy: verificationPolicy,
      chainId: net.chainId,
      realm: net.realm,
      bounty: task.id,
      rubric: task.rubricHash,
      submission: task.submissionHash,
      verifier: wallet,
      approved: result.outcome === "approved",
      confidence: result.confidence,
      evaluatedAt: new Date().toISOString(),
      model: result.model,
      clauses: result.clauses.map(({ index, passed, reason, evidence }) => ({ index, passed, reason, evidence })),
    });
    const digest = hashVerdictHex(assessment);
    return reply({
      assessment,
      digest,
      method: "CastVerifierVote",
      args: [task.id, task.submissionHash, digest, String(assessment.approved), String(assessment.confidence)],
    });
  } catch {
    return reply({ error: "Verifier network action failed." }, 503);
  }
}
