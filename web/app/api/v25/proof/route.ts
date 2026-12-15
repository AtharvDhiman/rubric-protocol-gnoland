import { GET as readProof } from "@/app/api/proof/route";
import { onyxV25PanelId } from "@/lib/onyx-v25-panel";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";
import { inOnyxV25Archive, supportsOnyxV24, supportsOnyxV25, withOnyxV25 } from "@/lib/server/realm-context";
import { proofReference } from "@/lib/server/proof";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (!supportsOnyxV24()) return reply({ error: "Onyx archive unavailable." }, 503);
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const verify = params.get("verify") === "1";
  const allowed = id ? ["id", "verify"] : ["q", "cursor", "title"];
  if ([...params.keys()].some(key => !allowed.includes(key) || params.getAll(key).length !== 1) ||
      (params.has("verify") && !verify))
    return reply({ error: "Invalid proof reference." }, 400);
  if (!supportsOnyxV25() && !verify) return reply({ error: "V25 proof search is unavailable." }, 400);
  if (id !== onyxV25PanelId) {
    if (!supportsOnyxV25()) return reply({ error: "Unknown V25 panel record." }, 404);
    return withOnyxV25(() => readProof(request));
  }

  // The QA payout predates the hosted V25 index. Its complete certificate
  // is pinned, and verification still re-reads every transaction from Onyx.
  if (verify ? throttle(request, "proof-chain-check", 12) : throttle(request, "proof-read", 90))
    return reply({ error: "Too many proof requests." }, 429);
  try {
    const record = await readPanelArchive();
    if (!record) return reply({ error: "V25 archive unavailable." }, 503);
    if (!verify) return reply({ proof: record.bundle });
    const { task, receipts } = record.bundle;
    const reference = await inOnyxV25Archive(() => proofReference(task.id, receipts));
    return reference ? reply({ reference }) : reply({ error: "No matching bounty on Onyx." }, 404);
  } catch {
    return reply({ error: "Unable to confirm this archived record against Onyx. Please try again." }, 503);
  }
}
