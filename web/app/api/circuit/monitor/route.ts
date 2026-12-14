import { onyxV24Realm } from "@/lib/onyx-v24";
import { scope } from "@/lib/server/chain";
import { monitorSlots, runMonitor, type MonitorSlot, type MonitorWork } from "@/lib/server/monitor";
import { inOnyxV24 } from "@/lib/server/realm-context";
import { heartbeat } from "@/lib/server/storage";
import { authorized } from "@/lib/server/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function secondaryPolicy() {
  if (process.env.RUBRIC_CHAIN_ID !== "onyx-1" || process.env.RUBRIC_REALM + "/v24" !== onyxV24Realm) return;
  const policy = process.env.RUBRIC_MONITOR_V24 ?? (process.env.VERCEL === "1" ? "index" : "off");
  if (policy === "both" || policy === "index") return policy;
}

type Outcome = Awaited<ReturnType<typeof runMonitor>> | { error: string };

async function cycle(mode: MonitorWork, slot?: MonitorSlot): Promise<Outcome> {
  try {
    return await runMonitor(mode, slot);
  } catch {
    await heartbeat(scope(), false, "Monitor could not complete the cycle.").catch(() => undefined);
    return { error: "Monitor unavailable." };
  }
}

export async function GET(request: Request) {
  if (request.method !== "GET") return reply({ error: "GET required." }, 405);
  if (!authorized(request, process.env.CRON_SECRET)) return reply({ error: "Monitor authorization required." }, 401);
  const mode = new URL(request.url).searchParams.get("work") ?? "both";
  if (mode !== "verify" && mode !== "index" && mode !== "both") return reply({ error: "Invalid monitor workload." }, 400);
  const policy = secondaryPolicy();
  if (!policy || (mode === "verify" && policy === "index")) {
    const result = await cycle(mode);
    return reply(result, "error" in result ? 503 : 200);
  }

  // Keep V1 results at the top level. Alternate priority for equally authorized
  // workloads so one busy queue cannot consume the entire allowance every time.
  const secondary = policy === "both" ? mode : "index";
  const [first, second] = monitorSlots(mode, secondary);
  const cadence = mode === "both" ? 86_400_000 : 3_600_000;
  const v24First = secondary === mode && Math.floor(Date.now() / cadence) % 2 === 1;
  const v24Cycle = (slot: MonitorSlot) => inOnyxV24<Outcome>(
    () => cycle(secondary, slot),
    () => ({ error: "Onyx V24 monitoring unavailable." }),
  );
  let primary: Outcome, v24: Outcome;
  if (v24First) {
    v24 = await v24Cycle(first);
    primary = await cycle(mode, second);
  } else {
    primary = await cycle(mode, first);
    v24 = await v24Cycle(second);
  }
  return reply({ ...primary, v24 }, "error" in primary || "error" in v24 ? 503 : 200);
}
