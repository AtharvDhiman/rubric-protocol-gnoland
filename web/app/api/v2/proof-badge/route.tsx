import { ImageResponse } from "next/og";
import { idPattern } from "@/lib/circuit";
import { verifyChainReference } from "@/lib/proof";
import { onyxV25PanelId } from "@/lib/onyx-v25-panel";
import { isV25Realm } from "@/lib/realm-release";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";
import { network } from "@/lib/server/realm-context";
import { chainProof, proofReference } from "@/lib/server/proof";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const error = (status: number, detail: string) => Response.json({ error: detail }, {
    status, headers: { "Cache-Control": "no-store" },
  });
  if (throttle(request, "proof-badge", 12)) return error(429, "Too many badge requests.");
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!idPattern.test(id)) return error(400, "A valid bounty ID is required.");
  let chainId: string;
  try {
    // The first V25 payout predates the hosted evidence store. The archive
    // supplies its evidence and transaction hashes, never the chain verdict.
    const archived = id === onyxV25PanelId && isV25Realm(network());
    const bundle = archived ? (await readPanelArchive())?.bundle : await chainProof(id);
    if (archived && !bundle) return error(503, "V25 archive unavailable.");
    if (!bundle || bundle.task.status !== "SETTLED") return error(404, "A paid bounty proof is required.");
    const reference = await proofReference(id, archived ? bundle.receipts : undefined);
    if (!reference || !verifyChainReference(bundle, reference).verified)
      return error(409, "A complete confirmed chain reference is required.");
    chainId = bundle.network.chainId;
  } catch {
    return error(503, "Proof verification is temporarily unavailable.");
  }
  return new ImageResponse(
      <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", background: "#141913", color: "#fff", padding: 18 }}>
        <span style={{ color: "#d6fa6c", marginRight: 14, fontSize: 23 }}>RUBRIC</span>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span style={{ fontSize: 19 }}>Verified settlement</span>
          <span style={{ fontSize: 13, color: "#c3cbbf" }}>{chainId} · {id.slice(0, 12)}</span>
        </div>
      </div>,
      { width: 320, height: 68, headers: { "Cache-Control": "public, max-age=30, s-maxage=45" } },
  );
}
