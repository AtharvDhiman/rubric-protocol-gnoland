import { network, quorumVersion, realmStatus, scope } from "@/lib/server/chain";
import { queue } from "@/lib/server/dashboard";
import { throttle } from "@/lib/server/request-policy";
import { quorumVoteAnalytics, verificationMetrics } from "@/lib/server/storage";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const reply = (value: unknown, status = 200) => Response.json(value, {
    status, headers: { "Cache-Control": status === 200 ? "public, s-maxage=60" : "no-store" },
  });
  if (throttle(request, "verification-metrics", 30)) return reply({ error: "Metrics are rate limited." }, 429);
  const days = new URL(request.url).searchParams.get("days") ?? "7";
  if (!["1", "7", "30"].includes(days)) return reply({ error: "Choose a supported range." }, 400);
  try {
    const key = scope();
    const since = Date.now() - Number(days) * 86400000;
    const [groups, jobs, status, capability, quorumVotes] = await Promise.all([
      verificationMetrics(key, since), queue(), realmStatus(), quorumVersion(), quorumVoteAnalytics(key, since),
    ]);
    return reply({
      network: network(), status, days: Number(days), jobs,
      quorum: capability ? quorumVotes : null,
      groups: groups.map(group => ({ ...group, average_ms: group.average_ms === null ? null : Math.round(Number(group.average_ms)) })),
    });
  } catch {
    return reply({ error: "Historical metrics are temporarily unavailable." }, 503);
  }
}
