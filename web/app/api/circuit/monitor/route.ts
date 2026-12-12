import { scope } from "@/lib/server/chain";
import { runMonitor } from "@/lib/server/monitor";
import { heartbeat } from "@/lib/server/storage";
import { authorized } from "@/lib/server/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(request: Request) {
  if (!authorized(request, process.env.CRON_SECRET)) {
    return Response.json({ error: "Monitor authorization required." }, { status: 401 });
  }
  try {
    const mode = new URL(request.url).searchParams.get("work") ?? "both";
    if (mode !== "verify" && mode !== "index" && mode !== "both")
      return Response.json({error: "Invalid monitor workload."}, {status: 400});
    return Response.json(await runMonitor(mode));
  } catch {
    await heartbeat(scope(), false, "Monitor could not complete the cycle.").catch(() => undefined);
    return Response.json({ error: "Monitor unavailable." }, { status: 503 });
  }
}
