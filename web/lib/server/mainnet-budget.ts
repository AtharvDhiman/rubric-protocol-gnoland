import { idPattern } from "../circuit";
import { chain, realm } from "../mainnet-deployment.mjs";
import { isMainnetScope, mainnetAutopayEnabled } from "./realm-context";
import { dbDialect, dbRows, dbRun } from "./storage";

const budgetScope = chain + ":" + realm;
const slots = [1, 2, 3] as const;

// Scope is independent of verifier rotation, release version, job retries and day.
// A lost or failed broadcast consumes a slot too. Never retry a signature automatically.
export async function mainnetBudget(id?: string) {
  if (!isMainnetScope()) throw new Error("Mainnet route required.");
  const entries = await dbRows<{task: string}>("SELECT task FROM mainnet_signatures WHERE scope=?", budgetScope);
  return {
    remaining: Math.max(0, slots.length - entries.length),
    attempted: entries.some(row => row.task === id),
  };
}

export async function reserveMainnetAttempt(id: string) {
  if (!mainnetAutopayEnabled() || !idPattern.test(id) ||
      (process.env.NODE_ENV !== "test" && await dbDialect() !== "postgres"))
    throw new Error("A durable mainnet signing budget is required.");
  // Both unique constraints are enforced by the database across serverless workers.
  for (const slot of slots) {
    const booked = await dbRun(
      "INSERT INTO mainnet_signatures (scope, task, slot, reserved_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      budgetScope, id, slot, Date.now(),
    );
    if (booked === 1) return;
  }
  throw new Error("This bounty already consumed an attempt or the mainnet budget is exhausted.");
}
