import { idPattern, type Funds } from "../circuit";
import { chain, realm } from "../mainnet-deployment.mjs";
import { isMainnetScope, mainnetAutopayEnabled } from "./realm-context";
import { dbDialect, dbRows, dbRun } from "./storage";

const budgetScope = chain + ":" + realm;
export const attemptReserve = 270_000; // 20,000 gas + 250,000 storage, in ugnot
// Keep the exact message used by the original release. It marked these jobs
// completed even when an assessment had never reached the signer.
export const budgetWaitNote = "The mainnet verification budget has been used. Automatic settlement is unavailable.";

export function mainnetAttemptLimit() {
  // This is a cumulative ceiling, never a fresh allowance per deployment.
  const setting = process.env.RUBRIC_MAINNET_ATTEMPT_LIMIT ?? "3";
  return /^(?:[0-9]|10|11)$/.test(setting) ? Number(setting) : 0;
}

export function fundedAttempts(remaining: number, funds?: Funds | null) {
  if (!funds || !Number.isSafeInteger(funds.balance) || funds.balance < 0 ||
      !Number.isSafeInteger(funds.fee) || funds.fee < 0 || funds.fee > 20_000) return 0;
  return Math.min(remaining, Math.floor(funds.balance / attemptReserve));
}

// Scope is independent of verifier rotation, release version, job retries and day.
// A lost or failed broadcast consumes a slot too. Never retry a signature automatically.
export async function mainnetBudget(id?: string) {
  if (!isMainnetScope()) throw new Error("Mainnet route required.");
  const entries = await dbRows<{task: string}>("SELECT task FROM mainnet_signatures WHERE scope=?", budgetScope);
  return {
    remaining: Math.max(0, mainnetAttemptLimit() - entries.length),
    attempted: entries.some(row => row.task === id),
  };
}

// Only the authenticated scheduler (or a verifier already holding its lease)
// may wake waiting jobs. Never clear a signature reservation, a pending tx or
// the retry history. The signer rechecks the cumulative ceiling atomically.
export async function resumeMainnetJobs(id?: string) {
  if (!mainnetAutopayEnabled() || (id !== undefined && !idPattern.test(id))) return 0;
  const { remaining } = await mainnetBudget();
  if (!remaining) return 0;
  return dbRun(`UPDATE verification_jobs SET status='queued',due_at=0,updated_at=?
    WHERE scope=? AND status IN ('budget_wait','completed') AND detail=? AND task IN (
      SELECT j.task FROM verification_jobs j
      JOIN attempts a ON a.scope=j.scope AND a.task=j.task
      WHERE j.scope=? AND j.status IN ('budget_wait','completed') AND j.detail=? AND a.note=?
        AND (a.pending IS NULL OR a.pending NOT LIKE '%"tx"%')
        AND NOT EXISTS (SELECT 1 FROM mainnet_signatures s WHERE s.scope=j.scope AND s.task=j.task)
        ${id ? "AND j.task=?" : ""}
      ORDER BY j.queued_at,j.task LIMIT ?
    )`, Date.now(), budgetScope, budgetWaitNote, budgetScope, budgetWaitNote, budgetWaitNote,
    ...(id ? [id] : []), remaining);
}

export async function reserveMainnetAttempt(id: string) {
  if (!mainnetAutopayEnabled() || !idPattern.test(id) ||
      (process.env.NODE_ENV !== "test" && await dbDialect() !== "postgres"))
    throw new Error("A durable mainnet signing budget is required.");
  // Both unique constraints are enforced by the database across serverless workers.
  const limit = mainnetAttemptLimit();
  const [last] = await dbRows<{used: number}>(
    "SELECT COALESCE(MAX(slot), 0) AS used FROM mainnet_signatures WHERE scope=?", budgetScope,
  );
  for (let slot = Number(last.used) + 1; slot <= limit; slot++) {
    const booked = await dbRun(
      "INSERT INTO mainnet_signatures (scope, task, slot, reserved_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      budgetScope, id, slot, Date.now(),
    );
    if (booked === 1) return;
  }
  throw new Error("This bounty already consumed an attempt or the mainnet budget is exhausted.");
}
