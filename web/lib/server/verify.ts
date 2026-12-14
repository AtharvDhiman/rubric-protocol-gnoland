import { timingSafeEqual } from "node:crypto";
import { chainTime, getSettings, getTask, scope, signSettlement } from "./chain";
import {
  acquireLease,
  claimJob,
  enqueue,
  jobStatus,
  maxJobAttempts,
  retryDelay,
  clearAttempt,
  consumeDailyQuota,
  judgeAttempt,
  readEvidence,
  otherSubmissionCount,
  saveAttempt,
  saveEvidence,
  startVerificationRun,
  completeVerificationRun,
  pairSettlementCount,
  type Settlement,
} from "./storage";
import { recordProviderTelemetry } from "./storage-ops";
import { capture } from "./receipts";
import { dailyLimit, matchesRubric, matchesSubmission } from "../circuit";
import { hashVerdictHex } from "../hash";
import { reviewHoldHash } from "../review";
import { keyAddress, signingKey, verifierConfigured } from "./gnokey";
import { judgeConfigured, judgeProvider } from "../verifier";
import { runVerification, verificationPolicy } from "./verification-policy";
import { criterionKind } from "../v2-evidence";
import type { Rubric } from "../hash";

export function authorized(request: Request, secret: string | undefined) {
  if (!secret || secret.length < 24) return false;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret.trim()}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function operator(request: Request) {
  return authorized(request, process.env.RUBRIC_OPERATOR_TOKEN);
}

export async function verify(id: string) {
  const key = scope();
  if ((await getTask(id))?.quorumThreshold) return "This bounty uses independent on-chain verifier votes.";
  await enqueue(key, id);
  const lease = await acquireLease(key);
  if (!lease) return "A verifier run is already in progress.";
  try {
    const job = await claimJob(key, id);
    if (!job) return (await jobStatus(key, id))?.detail || "The verification job is waiting.";
    async function renew() {
      return (await Promise.all([lease!.renew(), job!.renew()])).every(Boolean);
    }
    const timer = setInterval(() => { void renew().catch(() => undefined); }, 30_000);
    try {
      const result = await evaluate(id, key, renew, job.tries);
      const attempt = await judgeAttempt(key, id);
      if (attempt?.retry_at === 8_640_000_000_000_000) {
        await job.finish("completed", result);
      } else {
        const status = job.tries >= maxJobAttempts ? "dead" : "retry";
        await job.finish(status, result, Math.max(attempt?.retry_at ?? 0, Date.now() + retryDelay(job.tries)));
      }
      return result;
    } catch {
      const result = "Verification interrupted. Review the attempt status before retrying.";
      await job.finish(job.tries >= maxJobAttempts ? "dead" : "retry", result, Date.now() + retryDelay(job.tries));
      return result;
    } finally {
      clearInterval(timer);
    }
  } finally {
    await lease.release();
  }
}

async function evaluate(id: string, key: string, renew: () => Promise<boolean>, tries: number) {
    const task = await getTask(id);
    if (!task || task.status !== "SUBMITTED") {
      await clearAttempt(key, id);
      return "The submission is no longer awaiting the verifier.";
    }
    if (task.quorumThreshold) {
      await clearAttempt(key, id);
      return "This bounty uses independent on-chain verifier votes.";
    }
    const config = await getSettings();
    const now = await chainTime();
    if (now >= task.deadline + config.grace) {
      await clearAttempt(key, id);
      return "The verifier window closed. The poster may reclaim escrow.";
    }
    const attempt = await judgeAttempt(key, id);
    if (attempt && attempt.retry_at > Date.now()) return attempt.note;
    const [rubric, submission] = await Promise.all([
      readEvidence<Rubric>(key, id, "rubric", task.rubricHash),
      readEvidence<string>(key, id, "submission", task.submissionHash),
    ]);
    if (!rubric || !submission || !matchesRubric(task, rubric) || !matchesSubmission(task, submission)) {
      const note = "The verifier is waiting for evidence matching both on-chain commitments.";
      await saveAttempt(key, id, note, Date.now() + 60_000);
      return note;
    }
    if (!verifierConfigured() || config.verifier === task.poster || config.verifier === task.worker) {
      const note = "This submission is waiting for an independent verifier wallet.";
      await saveAttempt(key, id, note, Date.now() + 300_000);
      return note;
    }
    const signer = await signingKey();
    if (!signer || (await keyAddress(signer)) !== config.verifier) {
      const note = "The configured verifier wallet is not authorized by the realm.";
      await saveAttempt(key, id, note, Date.now() + 60_000);
      return note;
    }
    let pending: Settlement;
    if (attempt?.pending) {
      pending = JSON.parse(attempt.pending);
    } else {
      const needsModel = rubric.clauses.some(clause => criterionKind(clause) === "semantic");
      if (needsModel && (!judgeConfigured() || !(await consumeDailyQuota(key, dailyLimit)))) {
        const note = "The verifier is unavailable. The submission remains in escrow.";
        await saveAttempt(key, id, note, Date.now() + 900_000);
        return note;
      }
      const runId = await startVerificationRun(key, id, task.rubricHash, task.submissionHash, verificationPolicy, tries);
      const result = await runVerification(
        rubric,
        { content: submission, workerAddress: task.worker },
        { secondaryModel: judgeProvider() === "gemini" ? process.env.GEMINI_REVIEW_MODEL : undefined,
          reserveSecondary: () => consumeDailyQuota(key,dailyLimit) },
      ).catch(async error => {
        await completeVerificationRun(key, runId, {
          outcome: "needs_manual_review", model: "", holdKind: "operational", heldReason: "Verification was interrupted.",
        });
        throw error;
      });
      if (result.published.trace) {
        const [repeated, pair] = await Promise.all([
          otherSubmissionCount(key, task.id, task.submissionHash).catch(() => 0),
          pairSettlementCount(key, task.id, task.poster, task.worker).catch(() => 0),
        ]);
        if (repeated > 0) {
          const detail = "Matching public submission digest in " + repeated + " other indexed bounties";
          result.published.trace.observations.push(detail);
          result.published.trace.findings?.push({ agent: "security", status: "observation", detail });
        }
        if (pair >= 3) {
          const detail = `Repeat collaboration: this wallet pair has ${pair} prior indexed settlements. Review in context.`;
          result.published.trace.observations.push(detail);
          result.published.trace.findings?.push({ agent: "security", status: "observation", detail });
        }
      }
      await completeVerificationRun(key, runId, {
        outcome: result.outcome, model: result.model, holdKind: result.holdKind, heldReason: result.heldReason,
        trace: result.published.trace,
      });
      await recordProviderTelemetry(key, {
        provider: result.published.metadata?.provider ?? judgeProvider(),
        model: result.model || "unknown",
        agentRole: "verifier",
        status: result.holdKind === "operational" ? "unreachable" : "ok",
        latencyMs: result.published.trace?.durationMs ?? 0,
        errorKind: result.holdKind === "operational" ? "operational" : "",
        detail: result.heldReason ?? "",
      }).catch(() => undefined);
      if (result.holdKind === "operational") {
        const note = result.heldReason ?? "The verifier is temporarily unavailable.";
        await saveAttempt(key, id, note, Date.now() + 900_000);
        return note;
      }
      const needsTime = task.challenge && config.challengeWindow &&
        now + config.challengeWindow * (task.panelSize ? 2 : 1) + 120 >= task.deadline + config.grace;
      if (result.outcome === "needs_manual_review" || needsTime || (task.revisionLimit ?? 0) > 0 ||
        (task.challenge && result.confidence < 65)) {
        const digest = hashVerdictHex(result.published);
        const reason = (result.heldReason ?? (needsTime ? "There is insufficient time for a full challenge window." :
          "The verifier referred this submission for human review.")).slice(0,450)
          + " Assessment SHA-256 " + digest;
        const hash = reviewHoldHash(reason);
        await saveEvidence(key,id,"verdict",digest,result.published);
        await saveEvidence(key, id, "hold", hash, reason);
        pending = { hash, method: "RecordHold", args: [id, task.submissionHash, hash] };
      } else {
        const hash = hashVerdictHex(result.published);
        await saveEvidence(key, id, "verdict", hash, result.published);
        pending = {
          hash,
          method: "RecordVerdict",
          args: [id, task.submissionHash, hash, String(result.approved), String(result.confidence)],
        };
      }
      await saveAttempt(key, id, "The verification decision is waiting for confirmation on Gno.land.", 0, pending);
    }
    // Re-read the commitment and submission state before a first broadcast or retry.
    const current = await getTask(id);
    if (current && [current.verdictHash, current.holdHash, current.proposedHash].includes(pending.hash)) {
      await clearAttempt(key, id);
      return "The saved decision was already confirmed on Gno.land.";
    }
    if (!current || current.status !== "SUBMITTED" || current.submissionHash !== task.submissionHash) {
      await clearAttempt(key, id);
      return "The task changed before settlement. Reconciled with Gno.land.";
    }
    if (!await renew()) throw new Error("Verifier ownership expired before signing.");
    try {
      const hash = await signSettlement(config.verifier, pending);
      // Index lag must never trigger a duplicate settlement.
      await getTask(id)
        .then((t) => t && capture(t, hash))
        .catch(() => null);
    } catch {
      const note = "The verification decision is saved. A Gno.land confirmation is still pending.";
      await saveAttempt(key, id, note, Date.now() + 60_000, pending);
      return note;
    }
    await clearAttempt(key, id);
    return "The verification decision is confirmed on Gno.land.";
}
