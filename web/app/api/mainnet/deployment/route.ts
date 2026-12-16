import { verifyMainnet } from "@/lib/server/mainnet-upload.mjs";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// This endpoint only reads the pinned deployment. Never use the Onyx signer,
// user-provided RPCs or the hosted bounty database to answer it.
let pending: ReturnType<typeof verifyMainnet> | undefined;

export async function GET(request: Request) {
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (new URL(request.url).search) return reply({ error: "No parameters expected." }, 400);
  if (throttle(request, "mainnet-deployment", 10)) return reply({ error: "Please wait before checking again." }, 429);
  try {
    pending ??= verifyMainnet().finally(() => { pending = undefined; });
    const report = await pending;
    const { chain, realm, upload, activation, observedHeight, paused, callable } = report;
    const enablement = "enablement" in report ? report.enablement : undefined;
    return reply({ chain, realm, upload, activation, enablement, observedHeight, paused, callable });
  } catch {
    return reply({ error: "Unable to verify the mainnet deployment." }, 503);
  }
}
