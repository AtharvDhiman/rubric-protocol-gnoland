import { onyxV25PanelId } from "@/lib/onyx-v25-panel";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";
import { inOnyxV25Archive, supportsOnyxV24 } from "@/lib/server/realm-context";
import { proofReference } from "@/lib/server/proof";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (!supportsOnyxV24()) return reply({ error: "Onyx archive unavailable." }, 503);
  if (throttle(request, "proof-chain-check", 12))
    return reply({ error: "Too many chain verification requests." }, 429);
  const params = new URL(request.url).searchParams;
  if (params.get("verify") !== "1" || params.size !== 2)
    return reply({ error: "Expected one proof ID and a verification request." }, 400);
  if (params.get("id") !== onyxV25PanelId) return reply({ error: "Unknown V25 panel record." }, 404);
  try {
    const record = await readPanelArchive();
    if (!record) return reply({ error: "V25 archive unavailable." }, 503);
    const { task, receipts } = record.bundle;
    const reference = await inOnyxV25Archive(() => proofReference(task.id, receipts));
    return reference ? reply({ reference }) : reply({ error: "No matching bounty on Onyx." }, 404);
  } catch {
    return reply({ error: "Unable to confirm this archived record against Onyx. Please try again." }, 503);
  }
}
