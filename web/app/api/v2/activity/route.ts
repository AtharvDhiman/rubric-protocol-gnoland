import * as z from "zod";
import { activityPreferences, candidateNotices, noticeId, taskNotices } from "@/lib/activity";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { chainTime, getPanel, getWorkflow, scope, workflowVersion } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import {
  listNotifications, markNotificationRead, notificationPreferences, receiptsForTasks, saveNotificationPreferences,
  storeNotifications, taskPage,
} from "@/lib/server/storage";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const input = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("refresh") }),
  z.strictObject({ action: z.literal("read"), id: z.string().regex(noticeId) }),
  z.strictObject({ action: z.literal("preferences"), preferences: activityPreferences }),
]);

export async function GET(request: Request) {
  if (throttle(request, "activity-list", 30)) return reply({ error: "Activity requests are rate limited." }, 429);
  const position = new URL(request.url).searchParams.get("after");
  const cursor = position ? /^(\d{13})\.(.+)$/.exec(position) : null;
  if (position && (!cursor || !noticeId.test(cursor[2]))) return reply({ error: "Invalid activity cursor." }, 400);
  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Wallet sign-in required." }, 401);
    const key = scope();
    const [page, preferences] = await Promise.all([
      listNotifications(key, session.wallet, cursor ? { time: Number(cursor[1]), id: cursor[2] } : undefined),
      notificationPreferences(key, session.wallet),
    ]);
    return reply({ ...page, preferences });
  } catch {
    return reply({ error: "Activity is temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "activity-write", 15)) return reply({ error: "Activity updates are rate limited." }, 429);
  const body = await readBoundedJson(request, 1800);
  if (!body.ok) return reply({ error: "Invalid activity request." }, body.status);
  const parsed = input.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Invalid activity request." }, 400);
  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Wallet sign-in required." }, 401);
    const key = scope();
    const wallet = session.wallet;
    const value = parsed.data;
    if (value.action === "read") {
      if (!await markNotificationRead(key, wallet, value.id)) return reply({ error: "Notification unavailable." }, 404);
      return reply({ read: true });
    }
    if (value.action === "preferences") {
      await saveNotificationPreferences(key, wallet, value.preferences);
      return reply({ preferences: value.preferences });
    }
    const preferences = await notificationPreferences(key, wallet);
    const now = Date.now();
    const [mine, ...matches] = await Promise.all([
      taskPage(key, { viewer: wallet, limit: 24 }),
      ...preferences.categories.map(category => taskPage(key, { category, status: "OPEN", limit: 8, sort: "reward" })),
    ]);
    const receipts = preferences.lifecycle ? await receiptsForTasks(key, mine.tasks.map(task => task.id)) : [];
    const notices = taskNotices(mine.tasks, receipts, wallet, preferences, now);
    for (const page of matches) for (const task of page.tasks) {
      if (task.poster !== wallet && task.deadline * 1000 > now) notices.push({ task: task.id, kind: "match" });
    }
    if (await workflowVersion()) {
      const nowChain = await chainTime();
      const [open, disputes] = await Promise.all([
        taskPage(key, { status: "OPEN", limit: 12 }), taskPage(key, { status: "DISPUTED", limit: 6 }),
      ]);
      const candidates = [...new Map([...mine.tasks, ...open.tasks, ...disputes.tasks]
        .filter(task => task.participation || task.panelSize).map(task => [task.id, task])).values()].slice(0, 16);
      for (let offset = 0; offset < candidates.length; offset += 4) {
        const noticesForTasks = await Promise.all(candidates.slice(offset, offset + 4).map(async task =>
          candidateNotices(task, task.participation ? await getWorkflow(task.id) : null,
            task.panelSize ? await getPanel(task.id) : null, wallet, preferences, nowChain)));
        notices.push(...noticesForTasks.flat());
      }
    }
    const added = await storeNotifications(key, wallet, notices);
    return reply({ added });
  } catch {
    return reply({ error: "Activity is temporarily unavailable." }, 503);
  }
}
