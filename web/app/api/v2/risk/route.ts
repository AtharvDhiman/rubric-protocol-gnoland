import { addressPattern } from "@/lib/circuit";
import { runFraudAndGraphAnalysis } from "@/lib/fraud/engine";
import type { GraphEdgeType } from "@/lib/fraud/graph";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

const validTypes = new Set<GraphEdgeType>(["funding", "submission", "payment", "review", "verification", "team"]);

export async function GET(request: Request) {
  if (throttle(request, "risk-graph", 30)) return reply({ error: "Risk analysis queries are rate limited." }, 429);
  const params = new URL(request.url).searchParams;
  const wallet = params.get("wallet")?.trim() || undefined;
  const rawTypes = params.get("types")?.split(",").map((v) => v.trim()).filter(Boolean) ?? [];
  const from = params.get("from");
  const to = params.get("to");

  if (wallet && !addressPattern.test(wallet)) return reply({ error: "Invalid Gno wallet address filter." }, 400);
  if (rawTypes.some((t) => !validTypes.has(t as GraphEdgeType))) return reply({ error: "Invalid edge type filter." }, 400);

  const fromMs = from ? Date.parse(from + "T00:00:00Z") : undefined;
  const toMs = to ? Date.parse(to + "T23:59:59Z") : undefined;
  if ((from && !Number.isFinite(fromMs)) || (to && !Number.isFinite(toMs))) {
    return reply({ error: "Use YYYY-MM-DD dates for date filters." }, 400);
  }

  try {
    const result = await runFraudAndGraphAnalysis({
      wallet,
      types: rawTypes as GraphEdgeType[],
      fromMs,
      toMs,
    });
    return reply(result);
  } catch {
    return reply({ error: "Wallet graph analysis is temporarily unavailable." }, 503);
  }
}
