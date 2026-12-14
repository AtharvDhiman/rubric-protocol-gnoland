import * as z from "zod";
import { categories, type Rubric } from "@/lib/hash";
import { scope, chainTime } from "@/lib/server/chain";
import { currentWalletSession } from "@/lib/server/session";
import { throttle } from "@/lib/server/request-policy";
import { findAgentProfile, notificationPreferences, readEvidence, reputation, taskPage } from "@/lib/server/storage";

export const runtime = "nodejs";
const querySchema = z.object({ category: z.enum(categories).optional(), q: z.string().trim().max(80).optional() });

export async function GET(request: Request) {
  const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
  if (throttle(request, "recommendations", 25)) return reply({ error: "Recommendation requests are rate limited." }, 429);
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return reply({ error: "Invalid category or title." }, 400);
  try {
    const key = scope();
    const session = await currentWalletSession(request);
    const [now, preferences, agent, history] = await Promise.all([
      chainTime(), session ? notificationPreferences(key, session.wallet) : null,
      session ? findAgentProfile(key, session.wallet) : null, session ? reputation(key, session.wallet) : null,
    ]);
    const active = new Set([...(preferences?.categories ?? []), ...(agent?.categories ?? []), ...(history?.skills.map(item => item.category) ?? [])]);
    const picked = query.data.category;
    const partitions = picked ? [picked] : [...active].slice(0, 4);
    const filter = { status: "OPEN", title: query.data.q, sort: "reward" as const, limit: 8, dueAfter: Math.ceil(now) };
    const pages = await Promise.all([taskPage(key, filter), ...partitions.map(category => taskPage(key, { ...filter, category }))]);
    const tasks = [...new Map(pages.flatMap(page => page.tasks).map(task => [task.id, task])).values()];
    const found = await Promise.all(tasks.filter(task => task.deadline > now && task.poster !== session?.wallet).map(async task => {
      const rubric = await readEvidence<Rubric>(key, task.id, "rubric", task.rubricHash);
      const category = rubric?.category;
      if (!rubric || picked && category !== picked) return null;
      const reasons = [...(category && active.has(category) ? ["Matches wallet skills or a watched category"] : []),
        ...(picked ? ["Selected category"] : []), ...(query.data.q ? ["Matches title"] : []),
        ...(task.deadline - now >= 86400 ? ["At least 24 hours to submit"] : [])];
      return { id: task.id, title: rubric.title, amount: task.amount, deadline: task.deadline, category, reasons };
    }));
    return reply({ personalized: Boolean(session), entries: found.filter(item => item !== null)
      .sort((a, b) => b.reasons.length - a.reasons.length || a.deadline - b.deadline || a.id.localeCompare(b.id)).slice(0, 12) });
  } catch {
    return reply({ error: "The recommendation index is temporarily unavailable." }, 503);
  }
}
