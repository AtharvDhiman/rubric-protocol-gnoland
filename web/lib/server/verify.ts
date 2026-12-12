import { timingSafeEqual } from "node:crypto";
import { chainTime, getSettings, getTask, scope, signSettlement } from "./chain";
import { acquireLease, clearAttempt, consumeDailyQuota, judgeAttempt, readEvidence, saveAttempt, saveEvidence, type Settlement } from "./storage";
import { capture } from "./receipts";
import { dailyLimit, matchesRubric, matchesSubmission } from "../circuit";
import { hashVerdictHex } from "../hash";
import { reviewHoldHash } from "../review";
import { verifierKey } from "./gnokey";
import { runVerdict } from "../verifier";
import type { Rubric } from "../hash";

export function operator(request: Request) {
  const secret = process.env.RUBRIC_OPERATOR_TOKEN;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return !!secret && secret.length >= 24 && actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function verify(id: string) {
  const key = scope();
  const release = acquireLease(key);
  if (!release) return "A verifier run is already in progress.";
  try {
    const task = await getTask(id);
    if (!task || task.status !== "SUBMITTED") {
      clearAttempt(key, id);
      return "The submission is no longer awaiting the verifier.";
    }
    const config = await getSettings();
    if ((await chainTime()) >= task.deadline + config.grace) {
      clearAttempt(key, id);
      return "The verifier window closed. The poster may reclaim escrow.";
    }
    const attempt = judgeAttempt(key, id);
    if (attempt && attempt.retry_at > Date.now()) return attempt.note;
    const rubric = readEvidence<Rubric>(key, id, "rubric", task.rubricHash);
    const submission = readEvidence<string>(key, id, "submission", task.submissionHash);
    if (!rubric || !submission || !matchesRubric(task, rubric) || !matchesSubmission(task, submission)) {
      const note = "The verifier is waiting for evidence matching both on-chain commitments.";
      saveAttempt(key, id, note, Date.now() + 60_000);
      return note;
    }
    if (!verifierKey() || config.verifier === task.poster || config.verifier === task.worker) {
      const note = "This submission is waiting for an independent verifier wallet.";
      saveAttempt(key, id, note, Date.now() + 300_000);
      return note;
    }
    let pending: Settlement;
    if (attempt?.pending) {
      pending = JSON.parse(attempt.pending);
    } else {
      if (!process.env.GEMINI_API_KEY || !consumeDailyQuota(key, dailyLimit)) {
        const note = "The verifier is unavailable. The submission remains in escrow.";
        saveAttempt(key, id, note, Date.now() + 900_000);
        return note;
      }
      const result = await runVerdict(rubric, { content: submission, workerAddress: task.worker }, { provider: "gemini" });
      if (result.holdKind === "operational") {
        const note = result.heldReason ?? "The verifier is temporarily unavailable.";
        saveAttempt(key, id, note, Date.now() + 900_000);
        return note;
      }
      if (result.outcome === "needs_manual_review") {
        const reason = result.heldReason ?? "The verifier referred this submission for human review.";
        const hash = reviewHoldHash(reason);
        saveEvidence(key, id, "hold", hash, reason);
        pending = { hash, method: "RecordHold", args: [id, task.submissionHash, hash] };
      } else {
        const hash = hashVerdictHex(result.published);
        saveEvidence(key, id, "verdict", hash, result.published);
        pending = { hash, method: "RecordVerdict", args: [id, task.submissionHash, hash, String(result.approved), String(result.confidence)] };
      }
      saveAttempt(key, id, "The verification decision is waiting for confirmation on Gno.land.", 0, pending);
    }
    try {
      const hash = await signSettlement(config.verifier, pending);
      // Index lag must never trigger a duplicate settlement.
      await getTask(id).then(t=>t && capture(t,hash)).catch(()=>null);
    } catch {
      const note = "The verification decision is saved. A Gno.land confirmation is still pending.";
      saveAttempt(key, id, note, Date.now() + 60_000, pending);
      return note;
    }
    clearAttempt(key, id);
    return "The verification decision is confirmed on Gno.land.";
  } finally {
    release();
  }
}
