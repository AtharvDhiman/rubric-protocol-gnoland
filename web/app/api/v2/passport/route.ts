import { addressPattern } from "@/lib/circuit";
import { getPassport } from "@/lib/server/passport";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
  if (throttle(request, "v2-passport", 50)) return reply({ error: "Too many passport requests." }, 429);
  const wallet = new URL(request.url).searchParams.get("wallet") ?? "";
  if (!addressPattern.test(wallet)) return reply({ error: "A valid Gno wallet address is required." }, 400);
  try {
    const passport = await getPassport(wallet);
    return passport ? reply({ passport }) : reply({ error: "The configured realm is currently unavailable." }, 503);
  } catch {
    return reply({ error: "The wallet activity index could not be read." }, 503);
  }
}
