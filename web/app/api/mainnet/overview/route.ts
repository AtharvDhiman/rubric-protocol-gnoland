import { readMainnetOverview, type MainnetOverview } from "@/lib/server/mainnet-overview";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cached: { until: number; report: MainnetOverview } | undefined;
let pending: Promise<MainnetOverview> | undefined;

export async function GET(request: Request) {
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (new URL(request.url).search) return reply({ error: "No parameters expected." }, 400);
  if (throttle(request, "mainnet-overview", 15)) return reply({ error: "Please wait before refreshing." }, 429);
  if (cached && cached.until > Date.now()) return reply(cached.report);
  try {
    pending ??= readMainnetOverview()
      .then(report => {
        cached = { until: Date.now() + 10_000, report };
        return report;
      })
      .finally(() => { pending = undefined; });
    return reply(await pending);
  } catch {
    return reply({ error: "Unable to confirm the mainnet overview." }, 503);
  }
}
