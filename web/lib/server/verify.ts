import { timingSafeEqual } from "node:crypto";
import * as z from "zod";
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
import { judgeCutoff } from "../judge-resilience";
import { capture } from "./receipts";
import { isMainnetScope, verifierResources } from "./realm-context";
import { budgetWaitNote, mainnetBudget, resumeMainnetJobs } from "./mainnet-budget";
import { standardMainnetTask } from "./mainnet-review";
import { dailyLimit, hashPattern, idPattern, legacyPanelCommitSeconds, matchesRubric, matchesSubmission, parseRubric, parseSubmission,
  type RealmConfig, type Task } from "../circuit";
import { hashVerdictHex } from "../hash";
import { reviewHoldHash } from "../review";
import { keyAddress, mainnetSignerMatches, signingKey, verifierConfigured } from "./gnokey";
import { applyVerdictGuards, ClauseRulingSchema, confidenceThreshold, groundedRuling, inputReviewReason,
  judgeConfigured, judgeProvider, type VerdictResult } from "../verifier";
import { runVerification, verificationPolicy } from "./verification-policy";
import { criterionKind } from "../v2-evidence";
import type { Rubric } from "../hash";

export function authorized(request: Request, secret: string | undefined) {
  if (!secret || secret.trim().length < 24) return false;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret.trim()}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function operator(request: Request) {
  return authorized(request, process.env.RUBRIC_OPERATOR_TOKEN);
}

export async function verify(id: string, judgeDeadlineMs = judgeCutoff()) {
  if (!idPattern.test(id)) return "Invalid bounty identifier.";
  const key = scope();
  const initial = await getTask(id);
  if (initial?.status === "SUBMITTED" && initial.id === id && !initial.quorumThreshold) {
    await enqueue(key, id);
  } else if (!await jobStatus(key, id)) {
    return initial?.quorumThreshold ? "This bounty uses independent on-chain verifier votes." :
      "The submission is not awaiting the verifier.";
  }
  const lease = await acquireLease(verifierResources(key));
  if (!lease) return "A verifier run is already in progress.";
  try {
    const job = await claimJob(key, id) ??
      (isMainnetScope() && await resumeMainnetJobs(id) ? await claimJob(key, id) : null);
    if (!job) return (await jobStatus(key, id))?.detail || "The verification job is waiting.";
    async function renew() {
      return (await Promise.all([lease!.renew(), job!.renew()])).every(Boolean);
    }
    const timer = setInterval(() => { void renew().catch(() => undefined); }, 30_000);
    try {
      const result = await evaluate(id, key, renew, job.tries, judgeDeadlineMs);
      const attempt = await judgeAttempt(key, id);
      if (isMainnetScope() && result === budgetWaitNote) {
        await job.finish("budget_wait", result);
      } else if (attempt?.retry_at === 8_640_000_000_000_000) {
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

const digest = z.string().regex(hashPattern);
const binding = [z.string().regex(idPattern), digest, digest] as const;
const pendingSchema = z.discriminatedUnion("method", [
  z.strictObject({ method: z.literal("RecordHold"), hash: digest, args: z.tuple(binding), tx: digest.optional() }),
  z.strictObject({ method: z.literal("RecordVerdict"), hash: digest, tx: digest.optional(),
    args: z.tuple([...binding, z.enum(["true", "false"]), z.string().regex(/^(?:[7-9]\d|100)$/)]) }),
]);

function eligibleVerifier(task: Task, verifier: string) {
  return verifier !== task.poster && verifier !== task.worker && !task.teamShares?.some(share => share.wallet === verifier);
}

function needsReviewTime(task: Task, config: RealmConfig, now: number) {
  if (!task.challenge) return false;
  if (!config.challengeWindow) return true;
  // Match fitsChallengeWindow in the realm. A dispute may open at the end
  // of the challenge window, so reserve both the commit and reveal phases.
  const minPanelReveal = 12 * 60 * 60;
  const panelTime = task.panelSize ? (config.panelCommitSeconds ?? legacyPanelCommitSeconds) + minPanelReveal : 0;
  return now + config.challengeWindow + panelTime + 120 >= task.deadline + config.grace;
}

function confirmed(task: Task, pending: Settlement) {
  return task.id === pending.args[0] && task.submissionHash === pending.args[1] &&
    (pending.method === "RecordHold" ? task.holdHash === pending.hash :
      task.verdictHash === pending.hash || task.proposedHash === pending.hash);
}

// A retry is an instruction to verify the saved assessment again, never arbitrary signer input.
async function validatePending(key: string, task: Task, rubric: Rubric, submission: string, raw: unknown) {
  const pending = pendingSchema.parse(raw);
  if (pending.args[0] !== task.id || pending.args[1] !== task.submissionHash || pending.args[2] !== pending.hash)
    throw new Error("Invalid saved settlement binding.");
  let assessmentHash = pending.hash;
  if (pending.method === "RecordHold") {
    const reason = await readEvidence<string>(key, task.id, "hold", pending.hash);
    const reference = typeof reason === "string" && / Assessment SHA-256 ([a-f0-9]{64})$/.exec(reason);
    if (!reason || !reference || reviewHoldHash(reason) !== pending.hash) throw new Error("Saved referral mismatch.");
    assessmentHash = reference[1];
  }
  const report = await readEvidence<VerdictResult["published"]>(key, task.id, "verdict", assessmentHash);
  const trace = report?.trace;
  if (!report || hashVerdictHex(report) !== assessmentHash || !trace || trace.scope !== key ||
      trace.bounty !== task.id || trace.submissionHash !== task.submissionHash || trace.rubricHash !== task.rubricHash ||
      report.outcome !== trace.decision || report.clauseCount !== rubric.clauses.length)
    throw new Error("Saved assessment mismatch.");
  if (pending.method === "RecordVerdict" && (trace.policy !== verificationPolicy ||
      (task.revisionLimit ?? 0) > 0 || report.outcome === "needs_manual_review" ||
      String(report.approved) !== pending.args[3] || String(report.confidence) !== pending.args[4] ||
      applyVerdictGuards(report, rubric.clauses.length, confidenceThreshold()).outcome !== report.outcome ||
      report.clauses.some(clause => criterionKind(rubric.clauses[clause.index]) === "semantic" &&
        (!ClauseRulingSchema.safeParse(clause).success || !groundedRuling(clause, submission, true)))))
    throw new Error("Saved verdict does not authorize this settlement.");
  return pending;
}

async function evaluate(id: string, key: string, renew: () => Promise<boolean>, tries: number, judgeDeadlineMs: number) {
    const task = await getTask(id);
    if (task && task.id !== id) throw new Error("RPC returned a different bounty.");
    const attempt = await judgeAttempt(key, id);
    const saved = attempt?.pending ? pendingSchema.parse(JSON.parse(attempt.pending)) : null;
    if (saved?.tx && (!task || task.status === "SUBMITTED")) {
      const note = "The signed transaction is awaiting confirmation. No further signature will be issued.";
      await saveAttempt(key, id, note, Date.now() + 60_000, saved);
      return note;
    }
    if (!task || task.status !== "SUBMITTED") {
      if (task && saved && confirmed(task, saved)) {
        if (saved.tx) await capture(task, saved.tx).catch(() => false);
        await clearAttempt(key, id);
        return "The saved decision was confirmed on Gno.land.";
      }
      await clearAttempt(key, id);
      return "The submission is no longer awaiting the verifier.";
    }
    if (task.quorumThreshold) {
      await clearAttempt(key, id);
      return "This bounty uses independent on-chain verifier votes.";
    }
    if (isMainnetScope() && !await standardMainnetTask(task)) {
      await clearAttempt(key, id);
      return "This workflow requires an independent settlement outside automatic verification.";
    }
    const config = await getSettings();
    const now = await chainTime();
    if (now >= task.deadline + config.grace) {
      await clearAttempt(key, id);
      return "The verifier window closed. The poster may reclaim escrow.";
    }
    if (attempt && attempt.retry_at > Date.now() && !(isMainnetScope() && attempt.note === budgetWaitNote))
      return attempt.note;
    const [rubric, submission] = await Promise.all([
      readEvidence(key, id, "rubric", task.rubricHash).then(parseRubric),
      readEvidence(key, id, "submission", task.submissionHash).then(parseSubmission),
    ]);
    if (!rubric || !submission || !matchesRubric(task, rubric) || !matchesSubmission(task, submission)) {
      const note = "The verifier is waiting for evidence matching both on-chain commitments.";
      await saveAttempt(key, id, note, Date.now() + 60_000, saved ?? undefined);
      return note;
    }
    if (!verifierConfigured() || !eligibleVerifier(task, config.verifier)) {
      const note = "This submission is waiting for an independent verifier wallet.";
      await saveAttempt(key, id, note, Date.now() + 300_000, saved ?? undefined);
      return note;
    }
    const mainnet = isMainnetScope();
    if (mainnet) {
      const budget = await mainnetBudget(id);
      if (budget.attempted || !budget.remaining) {
        const note = budget.attempted
          ? "An attempt is recorded. Check the mainnet receipt before any manual action."
          : budgetWaitNote;
        await saveAttempt(key, id, note, budget.attempted ? 8_640_000_000_000_000 : 0, saved ?? undefined);
        return note;
      }
    }
    const signer = mainnet ? null : await signingKey();
    if (mainnet ? !await mainnetSignerMatches(config.verifier) : !signer || (await keyAddress(signer)) !== config.verifier) {
      const note = "The configured verifier wallet is not authorized by the realm.";
      await saveAttempt(key, id, note, Date.now() + 60_000, saved ?? undefined);
      return note;
    }
    let decision: Settlement;
    const semantic = rubric.clauses.some(clause => criterionKind(clause) === "semantic");
    const referral = semantic && inputReviewReason(rubric, submission);
    // Do not sign an old, unbroadcast automatic verdict if the current input
    // checks now require review. Broadcast transactions were handled above.
    if (saved && !(saved.method === "RecordVerdict" && referral)) {
      decision = saved;
    } else {
      const needsModel = semantic && !referral;
      if (needsModel && Date.now() >= judgeDeadlineMs) {
        const note = "The model time limit was reached before evaluation. Verification will retry.";
        await saveAttempt(key, id, note, Date.now() + 60_000);
        return note;
      }
      if (needsModel && (!judgeConfigured() || !(await consumeDailyQuota(verifierResources(key), dailyLimit)))) {
        const note = "The verifier is unavailable. The submission remains in escrow.";
        await saveAttempt(key, id, note, Date.now() + 900_000);
        return note;
      }
      const runId = await startVerificationRun(key, id, task.rubricHash, task.submissionHash, verificationPolicy, tries);
      const result = await runVerification(
        rubric,
        { content: submission, workerAddress: task.worker },
        { judgeDeadlineMs, secondaryModel: judgeProvider() === "gemini" ? process.env.GEMINI_REVIEW_MODEL : undefined,
          reserveSecondary: () => consumeDailyQuota(verifierResources(key), dailyLimit) },
      ).catch(async error => {
        await completeVerificationRun(key, runId, {
          outcome: "needs_manual_review", model: "", holdKind: "operational", heldReason: "Verification was interrupted.",
        });
        throw error;
      });
      if (result.published.trace) {
        result.published.trace.scope = key;
        result.published.trace.bounty = id;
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
      if (result.model !== "input-validation") await recordProviderTelemetry(key, {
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
      const needsTime = needsReviewTime(task, config, await chainTime());
      if (result.outcome === "needs_manual_review" || needsTime || (task.revisionLimit ?? 0) > 0 ||
        result.confidence < confidenceThreshold()) {
        const digest = hashVerdictHex(result.published);
        const reason = (result.heldReason ?? (needsTime ? "There is insufficient time for a full challenge window." :
          "The verifier referred this submission for human review.")).slice(0,450)
          + " Assessment SHA-256 " + digest;
        const hash = reviewHoldHash(reason);
        await saveEvidence(key,id,"verdict",digest,result.published);
        await saveEvidence(key, id, "hold", hash, reason);
        decision = { hash, method: "RecordHold", args: [id, task.submissionHash, hash] };
      } else {
        const hash = hashVerdictHex(result.published);
        await saveEvidence(key, id, "verdict", hash, result.published);
        decision = {
          hash,
          method: "RecordVerdict",
          args: [id, task.submissionHash, hash, String(result.approved), String(result.confidence)],
        };
      }
      await saveAttempt(key, id, "The verification decision is waiting for confirmation on Gno.land.", 0, decision);
    }
    let pending = await validatePending(key, task, rubric, submission, decision);
    // Re-read the commitment and submission state before a first broadcast or retry.
    const [current, settings, timestamp] = await Promise.all([getTask(id), getSettings(), chainTime()]);
    if (!current || current.id !== id || current.rubricHash !== task.rubricHash || current.worker !== task.worker ||
        current.poster !== task.poster || current.submissionHash !== task.submissionHash || current.quorumThreshold ||
        settings.verifier !== config.verifier || !eligibleVerifier(current, settings.verifier) || scope() !== key)
      throw new Error("Verifier configuration or task changed during assessment.");
    if (confirmed(current, pending)) {
      if (pending.tx) await capture(current, pending.tx).catch(() => false);
      await clearAttempt(key, id);
      return "The saved decision was already confirmed on Gno.land.";
    }
    if (current.status !== "SUBMITTED" || timestamp >= current.deadline + settings.grace) {
      await clearAttempt(key, id);
      return "The task changed before settlement. Reconciled with Gno.land.";
    }
    const note = "The verification decision is saved. A Gno.land confirmation is still pending.";
    if (!pending.tx) {
      if (pending.method === "RecordVerdict" && needsReviewTime(current, settings, timestamp)) {
        const reason = "There is insufficient time for a full challenge window. Assessment SHA-256 " + pending.hash;
        const hash = reviewHoldHash(reason);
        await saveEvidence(key, id, "hold", hash, reason);
        pending = await validatePending(key, current, rubric, submission, { method: "RecordHold", hash, args: [id, current.submissionHash, hash] });
        await saveAttempt(key, id, note, 0, pending);
      }
      if (!await renew()) throw new Error("Verifier ownership expired before signing.");
      try {
        pending.tx = mainnet ? await signSettlement(config.verifier, pending, task) : await signSettlement(config.verifier, pending);
      } catch {
        if (mainnet && (await mainnetBudget(id)).attempted) {
          const message = "A mainnet attempt was reserved. Inspect the chain before any manual action. No automatic rebroadcast.";
          await saveAttempt(key, id, message, 8_640_000_000_000_000, pending);
          return message;
        }
        await saveAttempt(key, id, note, Date.now() + 60_000, pending);
        return note;
      }
    }
    // A successful broadcast can precede the RPC state update. Store the transaction
    // before querying again so a delayed index never results in another signature.
    await saveAttempt(key, id, note, Date.now() + 60_000, pending);
    const settled = await getTask(id).catch(() => null);
    if (!settled || settled.rubricHash !== task.rubricHash || !confirmed(settled, pending)) return note;
    await capture(settled, pending.tx).catch(() => false);
    await clearAttempt(key, id);
    return "The verification decision is confirmed on Gno.land.";
}
