import { onyxV24Realm } from "@/lib/onyx-v24";
import { scope } from "@/lib/server/chain";
import { monitorSlots, runMonitor, type MonitorSlot, type MonitorWork } from "@/lib/server/monitor";
import { inMainnet, inOnyxV24, inOnyxV25, supportsOnyxV25 } from "@/lib/server/realm-context";
import { heartbeat } from "@/lib/server/storage";
import { authorized } from "@/lib/server/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

type Target = { realm: "primary" | "v24" | "v25" | "mainnet"; work: MonitorWork };

function targets(mode: MonitorWork): Target[] {
  const full: Target[] = [{ realm: "primary", work: mode }];
  const indexOnly: Target[] = [];
  for (const realm of ["v24", "v25"] as const) {
    if (realm === "v24" && (process.env.RUBRIC_CHAIN_ID !== "onyx-1" || process.env.RUBRIC_REALM + "/v24" !== onyxV24Realm))
      continue;
    if (realm === "v25" && !supportsOnyxV25()) continue;
    const configured = realm === "v24" ? process.env.RUBRIC_MONITOR_V24 : process.env.RUBRIC_MONITOR_V25;
    const policy = configured ?? (process.env.VERCEL === "1" ? "index" : "off");
    if (policy === "both" || (policy === "index" && mode === "index")) full.push({ realm, work: mode });
    else if (policy === "index" && mode === "both") indexOnly.push({ realm, work: "index" });
  }
  // Mainnet never inherits the Onyx schedule. A separate opt-in may index
  // receipts without processing any verification jobs.
  const autopay = process.env.RUBRIC_MAINNET_AUTOPAY === "enabled";
  const policy = process.env.RUBRIC_MONITOR_MAINNET ?? (autopay ? "both" : "off");
  if (policy === "both" && autopay) full.push({ realm: "mainnet", work: mode });
  else if ((policy === "index" || policy === "both") && mode !== "verify")
    indexOnly.push({ realm: "mainnet", work: "index" });
  // Rotate only equally authorized workloads. Index-only realms can never take a verifier slot.
  const cadence = mode === "both" ? 86_400_000 : 3_600_000;
  const first = Math.floor(Date.now() / cadence) % full.length;
  return [...full.slice(first), ...full.slice(0, first), ...indexOnly];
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
  const scheduled = targets(mode);
  if (scheduled.length === 1) {
    const result = await cycle(mode);
    return reply(result, "error" in result ? 503 : 200);
  }

  const slots = monitorSlots(scheduled.map(target => target.work));
  const results: Partial<Record<Target["realm"], Outcome>> = {};
  for (const [i, { realm, work }] of scheduled.entries()) {
    const perform = () => cycle(work, slots[i]);
    if (realm === "primary") results.primary = await perform();
    else if (realm === "mainnet") results.mainnet = await inMainnet(perform);
    else {
      const run = realm === "v24" ? inOnyxV24 : inOnyxV25;
      results[realm] = await run<Outcome>(perform, () => ({ error: "Onyx monitoring unavailable." }));
    }
  }
  const failed = Object.values(results).some(result => "error" in result);
  const { primary, ...secondary } = results;
  return reply({ ...primary, ...secondary }, failed ? 503 : 200);
}
