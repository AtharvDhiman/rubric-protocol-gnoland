import { dailyLimit, requiredFunds, type TaskView, type RealmConfig, type Receipt } from "../circuit";
import { confidenceThreshold, judgeConfigured, judgeModel } from "../verifier";
import { chainHead, scope, walletFunds } from "./chain";
import { network, supportsOnyxV24, verifierResources } from "./realm-context";
import { onyxV24Realm } from "../onyx-v24";
import { keyAddress, signingKey, verifierConfigured } from "./gnokey";
import { monitorState, quotaUsed, queueCounts, recentJobs } from "./storage";

export function selectTasks(
  tasks: TaskView[],
  params: URLSearchParams,
  viewer: string | null,
  events: Receipt[],
  notes: { task: string; time: number }[] = [],
) {
  const mine = params.get("view") === "mine";
  const category = params.get("category");
  const status = params.get("status");
  const role = params.get("role");
  const held = new Set(events.filter((r) => r.method === "RecordHold" && r.signer === viewer).map((r) => r.task));
  for (const note of notes) held.add(note.task);
  const activity = new Map<string, { label: string; time: number; hash?: string }[]>();
  function add(task: string, label: string, time: number, hash?: string) {
    const rows = activity.get(task) ?? [];
    rows.push({ label, time, hash });
    activity.set(task, rows);
  }
  if (mine && viewer) {
    const byID = new Map(tasks.map((t) => [t.id, t]));
    for (const r of events) {
      const task = byID.get(r.task);
      if (!task) continue;
      if (r.method === "Seal" && task.poster === viewer) add(r.task, "Funded", r.time, r.hash);
      if (r.method === "SubmitWork" && task.worker === viewer) add(r.task, "Work submitted", r.time, r.hash);
      if (r.method === "RecordHold" && r.signer === viewer) add(r.task, "Placed on hold", r.time, r.hash);
      if (r.method === "ProposeVerdict" && r.signer === viewer) add(r.task, "Proposed verdict", r.time, r.hash);
      if (r.method === "OpenDispute" && r.signer === viewer) add(r.task, "Challenged verdict", r.time, r.hash);
      if (r.method === "RecordVerdict" && task.signer === viewer) add(r.task, "Signed verdict", r.time, r.hash);
      if (["RecordVerdict", "Reclaim", "CancelBounty"].includes(r.method) && [task.poster, task.worker].includes(viewer))
        add(r.task, task.status === "SETTLED" ? "Payout" : "Refund", r.time, r.hash);
    }
    for (const note of notes) add(note.task, "Signed review note", note.time);
  }
  const visible = tasks.filter((t) => {
    if (category && category !== (t.rubric?.category ?? "Uncategorized")) return false;
    if (status && status !== t.status) return false;
    if (!mine) return true;
    if (!viewer) return false;
    const roles = [
      t.poster === viewer && "Posted",
      t.worker === viewer && "Worked",
      (t.signer === viewer || held.has(t.id)) && "Reviewed",
    ];
    return role ? roles.includes(role) : roles.some(Boolean);
  });
  for (const rows of activity.values()) rows.sort((a, b) => b.time - a.time);
  if (mine) visible.sort((a, b) => (activity.get(b.id)?.[0]?.time ?? 0) - (activity.get(a.id)?.[0]?.time ?? 0));
  const page = Number(params.get("page") ?? 0);
  const offset = 12 * page;
  const slice = visible.slice(offset, offset + 12);
  return {
    tasks: slice,
    activity: Object.fromEntries(slice.map((t) => [t.id, activity.get(t.id) ?? []])),
    total: visible.length,
    more: visible.length > offset + 12,
  };
}

export function analytics(tasks: TaskView[], feeBps: number) {
  const ai = tasks.filter((t) => t.method === "ai");
  const paid = tasks.filter((t) => t.status === "SETTLED");
  const decided = tasks.filter((t) => t.verdictHash);
  const sum = (rows: TaskView[]) => rows.reduce((n, t) => n + t.amount, 0);
  const groups = new Map<string, number>();
  for (const task of tasks) {
    const label = task.rubric?.category ?? "Uncategorized";
    groups.set(label, (groups.get(label) ?? 0) + 1);
  }
  return {
    total: tasks.length,
    volume: sum(tasks),
    returned: sum(tasks.filter((t) => t.status === "REFUNDED")),
    fees: paid.reduce((n, t) => n + Math.floor((t.amount * feeBps) / 10000), 0),
    posters: new Set(tasks.map((t) => t.poster)).size,
    workers: new Set(tasks.map((t) => t.worker).filter(Boolean)).size,
    ai: ai.length,
    humans: tasks.filter((t) => t.method === "human").length,
    expired: tasks.filter((t) => t.method === "expiry").length,
    approval: decided.length ? Math.round((paid.length * 100) / decided.length) : null,
    confidence: ai.length ? Math.round(ai.reduce((n, t) => n + t.confidence, 0) / ai.length) : null,
    categories: [...groups.entries()],
  };
}

// Report prerequisites only. A heartbeat may also come from immediate verification.
function scheduledRetries(ready: boolean): "configured" | "off" | "unavailable" {
  const net = network();
  if (net.chainId !== "onyx-1") return "off";
  if (!supportsOnyxV24()) return "unavailable";
  if (net.realm === onyxV24Realm && process.env.RUBRIC_REALM !== onyxV24Realm &&
      process.env.RUBRIC_MONITOR_V24 !== "both") return "off";
  if (!ready || (process.env.CRON_SECRET?.trim().length ?? 0) < 24) return "unavailable";
  return "configured";
}

let cached: { until: number; address: Promise<string | undefined> } | undefined;
export async function health(config: RealmConfig) {
  const verifier = verifierConfigured();
  if (verifier && (!cached || cached.until < Date.now())) {
    cached = {
      until: Date.now() + 60_000,
      address: signingKey()
        .then((key) => (key ? keyAddress(key) : undefined))
        .catch(() => undefined),
    };
  }
  const funds = await walletFunds(config.verifier).catch(() => null);
  const signer = verifier && cached ? await cached.address : undefined;
  const [used, monitor, jobs, head] = await Promise.all([
    quotaUsed(verifierResources(scope())),
    monitorState(scope()).catch(() => null),
    queueCounts(scope()),
    Promise.resolve().then(chainHead).catch(() => null),
  ]);
  const height = head && Number.isSafeInteger(head.height) && head.height > 0 ? head.height : null;
  const indexed = monitor && Number.isSafeInteger(monitor.height) && monitor.height > 0 ? monitor.height : 0;
  // A newer checkpoint than the RPC sample is inconclusive, never proof of zero lag.
  const lagBlocks = height !== null && indexed > 0 && indexed <= height ? height - indexed : null;
  const signerMatches = Boolean(verifier && signer && signer === config.verifier);
  const funded = !!funds && funds.balance >= requiredFunds(funds, 0) && funds.fee <= 20_000;
  const lastRun = monitor?.lastRun ?? null;
  const now = Date.now();
  const heartbeatUnavailable = monitor === null || (lastRun !== null &&
    (!Number.isSafeInteger(lastRun) || lastRun <= 0 || lastRun > now || ![0, 1].includes(monitor?.healthy ?? -1)));
  return {
    configured: judgeConfigured(),
    model: judgeModel(),
    threshold: confidenceThreshold(),
    signerMatches,
    funds,
    funded,
    used,
    limit: dailyLimit,
    height,
    rpcLatency: head?.latency ?? null,
    jobs,
    indexed,
    lagBlocks,
    scheduledRetries: scheduledRetries(height !== null && !heartbeatUnavailable && signerMatches && funded),
    lastRun: heartbeatUnavailable ? null : lastRun,
    lastWork: monitor?.lastWork ?? null,
    result: monitor?.result ?? null,
    monitor: heartbeatUnavailable ? "Unavailable" : !lastRun
      ? "No heartbeat"
      : now - lastRun > (process.env.VERCEL === "1" ? 2 * 3600_000 : 90_000)
        ? "Stale"
        : monitor?.healthy === 1
          ? "Running"
          : "Error",
  };
}

export async function queue() {
  return (await recentJobs(scope())).map(job => ({
    id: job.task, title: job.task, status: job.status, note: job.detail,
    retry: job.status === "retry" ? job.due_at : null, pending: job.status === "running",
    attempts: job.tries, queuedAt: job.queued_at,
  }));
}
