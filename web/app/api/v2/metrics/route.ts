import * as z from "zod";
import { categories } from "@/lib/hash";
import { sharedCircuitBreaker } from "@/lib/ai/resilience";
import { chainHead, network, quorumVersion, realmStatus, scope } from "@/lib/server/chain";
import { queue } from "@/lib/server/dashboard";
import { throttle } from "@/lib/server/request-policy";
import {
  indexAnalytics,
  monitorState,
  queueCounts,
  quorumVoteAnalytics,
  verificationMetrics,
} from "@/lib/server/storage";
import {
  advancedAnalyticsSummary,
  agentPerformanceMetrics,
  summarizeProviderTelemetry,
} from "@/lib/server/storage-ops";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const reply = (value: unknown, status = 200) =>
    Response.json(value, {
      status,
      headers: { "Cache-Control": status === 200 ? "public, s-maxage=60" : "no-store" },
    });
  if (throttle(request, "verification-metrics", 30)) return reply({ error: "Metrics are rate limited." }, 429);
  const url = new URL(request.url);
  const days = url.searchParams.get("days") ?? "7";
  if (!["1", "7", "30", "90"].includes(days)) return reply({ error: "Choose a supported range (1, 7, 30, 90)." }, 400);

  const catRaw = url.searchParams.get("category")?.trim() || undefined;
  const catParsed = z.enum(categories).optional().safeParse(catRaw);
  if (!catParsed.success) return reply({ error: "Choose a supported category." }, 400);

  try {
    const key = scope();
    const since = Date.now() - Number(days) * 86400000;
    const dbStart = Date.now();
    const [
      groups,
      jobs,
      status,
      capability,
      quorumVotes,
      indexTotals,
      summary,
      aiProviders,
      agentPerf,
      counts,
      monitor,
      head,
    ] = await Promise.all([
      verificationMetrics(key, since),
      queue(),
      realmStatus(),
      quorumVersion(),
      quorumVoteAnalytics(key, since),
      indexAnalytics(key, 200, { category: catParsed.data }),
      advancedAnalyticsSummary(key, since, catParsed.data),
      summarizeProviderTelemetry(key, since),
      agentPerformanceMetrics(key, since),
      queueCounts(key),
      monitorState(key),
      chainHead().catch(() => null),
    ]);
    const dbQueryMs = Date.now() - dbStart;

    const totalAiCalls = aiProviders.reduce((s, p) => s + p.count, 0);
    const totalCached = aiProviders.reduce((s, p) => s + p.cachedCount, 0);
    const failedAi = aiProviders.filter((p) => p.status !== "ok").reduce((s, p) => s + p.count, 0);

    return reply({
      network: network(),
      status,
      days: Number(days),
      category: catParsed.data ?? null,
      jobs,
      quorum: capability ? quorumVotes : null,
      groups: groups.map((group) => ({
        ...group,
        average_ms: group.average_ms === null ? null : Math.round(Number(group.average_ms)),
      })),
      protocol: {
        ...summary.protocol,
        volumeUgnot: Number(indexTotals.volume),
        returnedUgnot: Number(indexTotals.returned),
        feesUgnot: Number(indexTotals.fees),
        approvalPct: indexTotals.approval,
        meanVerdictMs: indexTotals.meanVerdictMs,
        meanSettlementMs: indexTotals.meanSettlementMs,
      },
      ai: {
        providers: aiProviders,
        totalCalls: totalAiCalls,
        cacheHitRatePct: totalAiCalls ? Math.round((totalCached * 100) / totalAiCalls) : 0,
        failureRatePct: totalAiCalls ? Math.round((failedAi * 100) / totalAiCalls) : 0,
        breakers: sharedCircuitBreaker.snapshot(),
      },
      agents: {
        ...summary.agents,
        performance: agentPerf,
      },
      risk: {
        observations: summary.risk,
      },
      infrastructure: {
        rpcLatencyMs: head?.latency ?? null,
        chainHeight: head?.height ?? null,
        indexedHeight: monitor?.height ?? null,
        indexLagBlocks: head && monitor?.height ? Math.max(0, head.height - monitor.height) : null,
        databaseQueryMs: dbQueryMs,
        queueDepth: counts,
        activeVerifiers: summary.agents.activeVerifiers,
        dataFreshnessMs: monitor?.lastRun ? Math.max(0, Date.now() - monitor.lastRun) : null,
      },
    });
  } catch {
    return reply({ error: "Historical metrics are temporarily unavailable." }, 503);
  }
}
