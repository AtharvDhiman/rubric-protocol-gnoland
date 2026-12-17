import { dailyLimit, mainnetBountyCap, requiredFunds, type Funds, type TaskView, type RealmConfig, type Receipt } from "../circuit";
import { creator } from "../mainnet-deployment.mjs";
import { fundedAttempts, mainnetBudget } from "./mainnet-budget";
import { confidenceThreshold, judgeConfigured, judgeModel } from "../verifier";
import { chainHead, getStats, getTasks, scope, walletFunds } from "./chain";
import { standardBounty } from "../mainnet-review";
import { standardMainnetTask } from "./mainnet-review";
import { mainnetAutopayEnabled, network, supportsOnyxV24, supportsOnyxV25, verifierResources } from "./realm-context";
import { onyxV24Realm } from "../onyx-v24";
import { isRetiredRealm, isV25Realm, v25FundingError } from "../realm-release";
import { keyAddress, mainnetSignerMatches, signingKey, verifierConfigured } from "./gnokey";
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
  const reviewed = new Set(events.filter((r) => r.method === "RecordHold" && r.signer === viewer).map((r) => r.task));
  for (const note of notes) reviewed.add(note.task);
  const activity = new Map<string, { label: string; time: number; hash?: string }[]>();
  function add(task: string, label: string, time: number, hash?: string) {
    const rows = activity.get(task) ?? [];
    rows.push({ label, time, hash });
    activity.set(task, rows);
  }
  if (mine && viewer) {
    const byID = new Map(tasks.map((t) => [t.id, t]));
    const verdicts = new Map(events.filter(r => r.method === "RecordVerdict").map(r => [r.task, r.hash]));
    for (const r of events) {
      const task = byID.get(r.task);
      if (!task) continue;
      if (r.method === "Seal" && task.poster === viewer) add(r.task, "Funded", r.time, r.hash);
      if (r.method === "SubmitWork" && task.worker === viewer) add(r.task, "Work submitted", r.time, r.hash);
      if (r.method === "RecordHold" && r.signer === viewer) add(r.task, "Placed on hold", r.time, r.hash);
      if (task.panelSize && r.signer === viewer && viewer !== task.poster && viewer !== task.worker &&
          (r.method === "CommitPanelVote" || r.method === "RevealPanelVote")) {
        reviewed.add(r.task);
        // The deciding reveal emits RecordVerdict in the same transaction.
        // Keep its existing signed verdict entry instead of showing it twice.
        if (r.method === "CommitPanelVote") add(r.task, "Committed panel vote", r.time, r.hash);
        else if (task.signer !== viewer || verdicts.get(r.task) !== r.hash)
          add(r.task, "Revealed panel vote", r.time, r.hash);
      }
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
      (t.signer === viewer || reviewed.has(t.id)) && "Reviewed",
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
  if (net.chainId === "gnoland-1") {
    if (!mainnetAutopayEnabled() || (process.env.RUBRIC_MONITOR_MAINNET ?? "both") !== "both") return "off";
    return ready && (process.env.CRON_SECRET?.trim().length ?? 0) >= 24 ? "configured" : "unavailable";
  }
  if (net.chainId !== "onyx-1") return "off";
  if (!supportsOnyxV24()) return "unavailable";
  if (net.realm === onyxV24Realm && process.env.RUBRIC_REALM !== onyxV24Realm &&
      process.env.RUBRIC_MONITOR_V24 !== "both") return "off";
  if (isV25Realm(net) && (!supportsOnyxV25() || process.env.RUBRIC_MONITOR_V25 !== "both")) return "off";
  if (!ready || (process.env.CRON_SECRET?.trim().length ?? 0) < 24) return "unavailable";
  return "configured";
}

let cached: { until: number; address: Promise<string | undefined> } | undefined;
async function verifierStatus(config: RealmConfig, refresh = false) {
  const verifier = verifierConfigured();
  if (network().chainId === "gnoland-1") {
    if (!mainnetAutopayEnabled()) return { signerMatches: false, funded: false, funds: null };
    const [signerMatches, funds, budget] = await Promise.all([
      verifier && mainnetSignerMatches(config.verifier),
      verifier ? walletFunds(config.verifier).catch(() => null) : null,
      mainnetBudget(),
    ]);
    const funded = fundedAttempts(budget.remaining, funds) > 0;
    return { signerMatches, funded, funds };
  }
  if (verifier && (refresh || !cached || cached.until < Date.now())) {
    cached = {
      until: Date.now() + 60_000,
      address: signingKey()
        .then((key) => (key ? keyAddress(key) : undefined))
        .catch(() => undefined),
    };
  }
  const [funds, signer] = await Promise.all([
    walletFunds(config.verifier).catch(() => null),
    verifier ? cached?.address : undefined,
  ]);
  const signerMatches = Boolean(verifier && signer && signer === config.verifier);
  const funded = !!funds && funds.balance >= requiredFunds(funds, 0) && funds.fee <= 20_000;
  return { signerMatches, funded, funds };
}

// Only the admission of new escrow depends on this policy. Existing work must
// still be recoverable, reviewable and payable after a release change.
export async function fundingError(
  config: RealmConfig, check?: "preflight" | { signerMatches: boolean; funded: boolean; funds?: Funds | null },
): Promise<string | undefined> {
  const net = network();
  if (net.chainId === "gnoland-1") {
    if (config.paused) return "Mainnet deposits are paused on chain.";
    if (config.admin !== creator || config.feeRecipient !== creator || config.verifier === creator ||
        config.feeBps !== 200 || config.maxBounty !== mainnetBountyCap || config.grace !== 604800 ||
        config.challengeWindow !== 86400 || config.panelCommitSeconds !== 43200)
      return "Mainnet funding is closed until the independent verifier and escrow terms are confirmed.";
    if (!mainnetAutopayEnabled() || !verifierConfigured() || !judgeConfigured())
      return "The mainnet verifier is not available for new bounties.";
    const capacity = await Promise.all([
      mainnetBudget(), getStats(), typeof check === "object" ? check : verifierStatus(config),
    ]).catch(() => null);
    if (!capacity) return "Cannot confirm mainnet verification capacity. Refresh before funding.";
    const [{ remaining }, stats, status] = capacity;
    if (!status.signerMatches) return "The mainnet signer does not match the contract verifier.";
    const funded = fundedAttempts(remaining, status.funds);
    let pending = stats.open + stats.submitted;
    if (pending && pending <= 12 && funded > 0 && pending >= funded) {
      // The realm counts manually reviewed workflows too. Only discount known
      // nonstandard tasks when the live rows account for every outstanding item.
      // For larger or changing sets retain the conservative total.
      const rows = (await getTasks(0).catch(() => [])).filter(t => t.status === "OPEN" || t.status === "SUBMITTED");
      if (rows.length === pending && new Set(rows.map(t => t.id)).size === pending) {
        const candidates = rows.filter(standardBounty);
        // Milestones only expose their parent project in the canonical detail
        // view. Count an inconclusive read against capacity.
        pending = candidates.length < funded ? candidates.length :
          (await Promise.all(candidates.map(t => standardMainnetTask(t).catch(() => true)))).filter(Boolean).length;
      }
    }
    if (remaining <= pending)
      return "The current mainnet verification budget cannot cover another bounty.";
    if (!status.funded || funded <= pending)
      return "The mainnet verifier needs more gas and storage reserve to cover another bounty.";
    return;
  }
  if (isRetiredRealm(net)) return "This realm is closed to new bounties. Use Onyx V25 for new work.";
  if (!isV25Realm(net)) return;
  const blocked = v25FundingError(config);
  if (blocked) return blocked;
  if (!supportsOnyxV25() || !verifierConfigured() || !judgeConfigured())
    return "The Onyx V25 verifier is not configured for new bounties.";
  // A dashboard already queried the signer and gas. A new wallet preflight
  // always checks them again, independently of the dashboard's last read.
  const { signerMatches, funded } = typeof check === "object" ? check : await verifierStatus(config, check === "preflight");
  if (!signerMatches) return "The configured verifier does not match the Onyx V25 operator.";
  if (!funded) return "The Onyx V25 verifier gas reserve could not be confirmed.";
}

export async function health(config: RealmConfig) {
  const [{ signerMatches, funded, funds }, used, monitor, jobs, head] = await Promise.all([
    verifierStatus(config),
    quotaUsed(verifierResources(scope())),
    monitorState(scope()).catch(() => null),
    queueCounts(scope()),
    Promise.resolve().then(chainHead).catch(() => null),
  ]);
  const height = head && Number.isSafeInteger(head.height) && head.height > 0 ? head.height : null;
  const indexed = monitor && Number.isSafeInteger(monitor.height) && monitor.height > 0 ? monitor.height : 0;
  // A newer checkpoint than the RPC sample is inconclusive, never proof of zero lag.
  const lagBlocks = height !== null && indexed > 0 && indexed <= height ? height - indexed : null;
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
