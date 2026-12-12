import { timingSafeEqual } from "node:crypto";
import { chainTime, getSettings, getTask, scope, signSettlement } from "./chain";
import {
  acquireLease,
  clearAttempt,
  consumeDailyQuota,
  judgeAttempt,
  readEvidence,
  saveAttempt,
  saveEvidence,
  type Settlement,
} from "./storage";
import { capture } from "./receipts";
import { dailyLimit, matchesRubric, matchesSubmission } from "../circuit";
import { hashVerdictHex } from "../hash";
import { reviewHoldHash } from "../review";
import { keyAddress, signingKey, verifierConfigured } from "./gnokey";
import { runVerdict } from "../verifier";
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
  const release = await acquireLease(key);
  if (!release) return "A verifier run is already in progress.";
  try {
    const task = await getTask(id);
    if (!task || task.status !== "SUBMITTED") {
      await clearAttempt(key, id);
      return "The submission is no longer awaiting the verifier.";
    }
    const config = await getSettings();
    if ((await chainTime()) >= task.deadline + config.grace) {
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
      if (!process.env.GEMINI_API_KEY || !(await consumeDailyQuota(key, dailyLimit))) {
        const note = "The verifier is unavailable. The submission remains in escrow.";
        await saveAttempt(key, id, note, Date.now() + 900_000);
        return note;
      }
      const result = await runVerdict(
        rubric,
        { content: submission, workerAddress: task.worker },
        { provider: "gemini" },
      );
      if (result.holdKind === "operational") {
        const note = result.heldReason ?? "The verifier is temporarily unavailable.";
        await saveAttempt(key, id, note, Date.now() + 900_000);
        return note;
      }
      if (result.outcome === "needs_manual_review") {
        const reason = result.heldReason ?? "The verifier referred this submission for human review.";
        const hash = reviewHoldHash(reason);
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
  } finally {
    await release();
  }
}
