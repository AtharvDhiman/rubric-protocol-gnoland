import { chainHead, getSettings, network, realmStatus, scope } from "./chain";
import { mainnetVerifierAddress } from "./gnokey";
import { mainnetAutopayEnabled } from "./realm-context";
import { resumeMainnetJobs } from "./mainnet-budget";
import { indexBlocks } from "./receipts";
import { acquireLease, checkpoint, dueSubmissions, heartbeat } from "./storage";
import { backfillTasks } from "./task-index";
import { verify } from "./verify";
import { judgeCutoff } from "../judge-resilience";

export type MonitorWork = "verify" | "index" | "both";
export type MonitorSlot = {
  jobs: { remaining: number };
  judgeDeadlineMs: number;
  verifyUntil: number;
  indexUntil: number;
};

function verificationBatch() {
  const configured = Number(process.env.RUBRIC_VERIFY_BATCH ?? 3);
  return Number.isSafeInteger(configured) ? Math.min(6, Math.max(1, configured)) : 3;
}

// The authenticated scheduler shares one job allowance and one time budget.
// Never interrupt a started verifier or release its lock on a wall-clock timer.
export function monitorSlots(workloads: MonitorWork[]): MonitorSlot[] {
  const jobs = { remaining: verificationBatch() };
  const judgeDeadlineMs = judgeCutoff();
  let deadline = Date.now();
  const verifyMs = Math.floor(40_000 / Math.max(1, workloads.filter(work => work !== "index").length));
  const indexMs = Math.floor(40_000 / Math.max(1, workloads.filter(work => work !== "verify").length));
  return workloads.map(work => {
    if (work !== "index") deadline += verifyMs;
    const verifyUntil = deadline;
    if (work !== "verify") deadline += indexMs;
    return { jobs, judgeDeadlineMs, verifyUntil, indexUntil: deadline };
  });
}

export async function runMonitor(work: MonitorWork = "both", slot?: MonitorSlot) {
  const judgeDeadlineMs = slot?.judgeDeadlineMs ?? judgeCutoff();
  const mainnet = network().chainId === "gnoland-1";
  const verifier = mainnet && mainnetAutopayEnabled() && work !== "index" ? mainnetVerifierAddress() : undefined;
  if (mainnet && !verifier) {
    if (work === "verify") return { results: [], indexed: false, index: null };
    work = "index";
  }
  if (slot && (work === "verify" ? slot.jobs.remaining === 0 || Date.now() >= slot.verifyUntil : Date.now() >= slot.indexUntil))
    return { results: [], indexed: false, index: null, deferred: true };
  const key = scope();
  const head = await chainHead();
  const state = await realmStatus();
  if (state === "pending") {
    // An inert public package cannot have emitted receipts before this head.
    if (work !== "verify") await checkpoint(key, head.height);
    return { results: [], indexed: false, awaitingApproval: true };
  }
  if (state !== "active") throw new Error("Realm cannot be monitored.");
  const config = await getSettings();
  // A verifier rotation must not consume pending jobs under a different authority.
  if (mainnet && verifier && config.verifier !== verifier) {
    if (work === "verify") return { results: [], indexed: false, index: null, deferred: true };
    work = "index";
  }
  const results = [];
  let deferred = false;
  if (work !== "index") {
    const jobs = slot?.jobs ?? { remaining: verificationBatch() };
    const until = slot?.verifyUntil ?? Date.now() + 40_000;
    if (jobs.remaining === 0 || Date.now() >= until) deferred = true;
    else {
      if (mainnet) await resumeMainnetJobs();
      for (const { task } of await dueSubmissions(key, jobs.remaining)) {
        if (Date.now() >= until) {
          deferred = true;
          break;
        }
        jobs.remaining--;
        const result = await verify(task, judgeDeadlineMs);
        if (result === "A verifier run is already in progress.") break;
        results.push({ id: task, result });
      }
      if (!deferred || results.length) await heartbeat(key, true, results[0]?.result);
    }
  }

  let index: Awaited<ReturnType<typeof indexBlocks>> | null = null;
  if (work !== "verify") {
    if (slot && Date.now() >= slot.indexUntil) deferred = true;
    else {
      const lease = await acquireLease(key + ":index");
      if (lease) {
        try {
          index = await indexBlocks(slot?.indexUntil);
          if (!slot || Date.now() < slot.indexUntil) await backfillTasks(slot ? 1 : 4);
        } finally {
          await lease.release();
        }
      }
    }
  }
  return { results, indexed: Boolean(index), index, ...(deferred && { deferred: true }) };
}
