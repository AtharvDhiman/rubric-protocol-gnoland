import { chainHead, getSettings, network, realmStatus, scope } from "./chain";
import { indexBlocks } from "./receipts";
import { acquireLease, checkpoint, dueSubmissions, heartbeat } from "./storage";
import { backfillTasks } from "./task-index";
import { verify } from "./verify";

export type MonitorWork = "verify" | "index" | "both";

export async function runMonitor(work: MonitorWork = "both") {
  if (network().chainId === "gnoland-1") {
    if (work === "verify") return { results: [], indexed: false, index: null };
    work = "index";
  }
  const key = scope();
  const head = await chainHead();
  const state = await realmStatus();
  if (state === "pending") {
    // An inert public package cannot have emitted receipts before this head.
    if (work !== "verify") await checkpoint(key, head.height);
    return { results: [], indexed: false, awaitingApproval: true };
  }
  if (state !== "active") throw new Error("Realm cannot be monitored.");
  await getSettings();
  const results = [];
  if (work !== "index") {
    const configured = Number(process.env.RUBRIC_VERIFY_BATCH ?? 3);
    const batch = Number.isSafeInteger(configured) ? Math.min(6, Math.max(1, configured)) : 3;
    const started = Date.now();
    for (const { task } of await dueSubmissions(key, batch)) {
      if (Date.now() - started > 40_000) break;
      const result = await verify(task);
      if (result === "A verifier run is already in progress.") break;
      results.push({ id: task, result });
    }
    await heartbeat(key, true, results[0]?.result);
  }

  let index: Awaited<ReturnType<typeof indexBlocks>> | null = null;
  if (work !== "verify") {
    const lease = await acquireLease(key + ":index");
    if (lease) {
      try {
        index = await indexBlocks();
        await backfillTasks();
      } finally {
        await lease.release();
      }
    }
  }
  return { results, indexed: Boolean(index), index };
}
