import { dailyLimit, requiredFunds, type TaskView, type RealmConfig, type Stats, type Receipt } from "../circuit";
import { confidenceThreshold, judgeModel } from "../verifier";
import { blockHeight, getTasks, scope, walletFunds } from "./chain";
import { keyAddress, signingKey, verifierConfigured } from "./gnokey";
import { judgeAttempt, monitorState, quotaUsed } from "./storage";

export async function allTasks(stats: Stats) {
  const count = stats.open + stats.submitted + stats.held + stats.settled + stats.refunded;
  const records = [];
  for (let offset = 0; offset < count; offset += 48) {
    const pages = Array.from({ length: Math.min(4, Math.ceil((count - offset) / 12)) }, (_, i) =>
      getTasks(offset + 12 * i),
    );
    records.push(...(await Promise.all(pages)).flat());
  }
  if (new Set(records.map((t) => t.id)).size !== count) throw new Error("Grid changed while reading.");
  return records;
}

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
      if (r.method === "RecordVerdict" && task.signer === viewer) add(r.task, "Signed verdict", r.time, r.hash);
      if (["RecordVerdict", "Reclaim"].includes(r.method) && [task.poster, task.worker].includes(viewer))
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
  const [used, monitor] = await Promise.all([quotaUsed(scope()), monitorState(scope())]);
  return {
    configured: Boolean(process.env.GEMINI_API_KEY),
    model: judgeModel("gemini"),
    threshold: confidenceThreshold(),
    signerMatches: signer === config.verifier,
    funds,
    funded: !!funds && funds.balance >= requiredFunds(funds, 0) && funds.fee <= 20_000,
    used,
    limit: dailyLimit,
    height: await blockHeight(),
    indexed: monitor?.height ?? 0,
    lastRun: monitor?.lastRun ?? null,
    lastWork: monitor?.lastWork ?? null,
    result: monitor?.result ?? null,
    monitor: !monitor?.lastRun
      ? "No heartbeat"
      : Date.now() - monitor.lastRun > 90_000
        ? "Stale"
        : monitor.healthy
          ? "Running"
          : "Error",
  };
}

export async function queue(tasks: TaskView[]) {
  return Promise.all(
    tasks
      .filter((t) => ["SUBMITTED", "HELD"].includes(t.status))
      .map(async (t) => {
        const attempt = await judgeAttempt(scope(), t.id);
        const retry = attempt?.retry_at ?? 0;
        return {
          id: t.id,
          title: t.rubric?.title ?? t.id,
          status: t.status,
          note: t.status === "HELD" ? t.hold : t.judgeNote,
          retry: t.status === "SUBMITTED" && retry > Date.now() && retry < 8_640_000_000_000_000 ? retry : null,
          pending: t.status === "SUBMITTED" && !!attempt?.pending,
        };
      }),
  );
}
