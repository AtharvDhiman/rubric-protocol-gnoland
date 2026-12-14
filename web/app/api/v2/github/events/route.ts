import { readBoundedBytes } from "@/lib/server/bounded-json";
import { scope } from "@/lib/server/chain";
import { configuredRepos, githubWebhookSecret, repositoryName, tracksDelivery, verifyGitHubDelivery } from "@/lib/server/github-webhook";
import { throttle } from "@/lib/server/request-policy";
import { dbRows, listGitHubEvents, storeGitHubEvent, storeNotifications } from "@/lib/server/storage";
import { listGitHubSubscriptions, touchGitHubSubscription } from "@/lib/server/storage-ops";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const secret = githubWebhookSecret();
  if (!secret || secret.length < 24 || !configuredRepos().length) return reply({ error: "GitHub webhooks are unavailable." }, 503);
  if (throttle(request, "github-events", 40)) return reply({ error: "Delivery rate limited." }, 429);
  const bytes = await readBoundedBytes(request, 280000);
  if (!bytes.ok) return reply({ error: "Invalid GitHub delivery." }, bytes.status);
  const event = verifyGitHubDelivery(bytes.value, request.headers, secret);
  if (!event || !configuredRepos().includes(event.repository)) return reply({ error: "Unverified or unsupported delivery." }, 403);
  if (event.type === "ping") return reply({ acknowledged: true }, 202);
  try {
    const key = scope();
    const stored = Boolean(await storeGitHubEvent(key, event));
    await touchGitHubSubscription(key, event.repository).catch(() => undefined);
    if (stored) {
      // Best-effort notification for subscribed repo owners who have active bounties referencing this repo
      const subs = await listGitHubSubscriptions(key, event.repository).catch(() => []);
      const sub = subs.find((s) => s.repository === event.repository && tracksDelivery(s, event.type));
      if (sub) {
        const matchedTasks = await dbRows<{ id: string }>(
          `SELECT DISTINCT e.task AS id FROM evidence e
           WHERE e.scope=? AND LOWER(e.body) LIKE ? ESCAPE '!' LIMIT 5`,
          key,
          `%${event.repository.replaceAll("_", "!_")}%`,
        ).catch(() => []);
        if (matchedTasks.length) {
          const instance = "gh" + event.digest.slice(0, 12);
          await storeNotifications(
            key,
            sub.ownerWallet,
            matchedTasks.map((t) => ({ task: t.id, kind: "submission" as const, instance })),
          ).catch(() => undefined);
        }
      }
    }
    return reply({ stored }, 202);
  } catch { return reply({ error: "Event storage is unavailable." }, 503); }
}

export async function GET(request: Request) {
  if (throttle(request, "github-events-read", 25)) return reply({ error: "GitHub activity is rate limited." }, 429);
  const repository = new URL(request.url).searchParams.get("repo")?.toLowerCase() ?? "";
  if (!repositoryName.test(repository)) return reply({ error: "Enter a public owner/repository reference." }, 400);
  if (!configuredRepos().includes(repository)) return reply({ error: "This repository has no configured Rubric subscription." }, 404);
  try {
    return reply({ repository, entries: await listGitHubEvents(scope(), repository) });
  } catch { return reply({ error: "Event storage is unavailable." }, 503); }
}
