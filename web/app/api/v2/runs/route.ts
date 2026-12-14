import { idPattern } from "@/lib/circuit";
import { getTask, isReviewer, scope } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession } from "@/lib/server/session";
import { jobStatus, recentVerificationRuns } from "@/lib/server/storage";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !idPattern.test(id)) return reply({ error: "Use a valid bounty ID." }, 400);
  if (throttle(request, "verification-runs", 30)) return reply({ error: "Verification reads are rate limited." }, 429);
  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Wallet sign-in required to inspect run history." }, 401);
    const task = await getTask(id);
    if (!task || ![task.poster, task.worker].includes(session.wallet) && !await isReviewer(session.wallet))
      return reply({ error: "This verification history is unavailable to the signed-in wallet." }, 404);
    const [runs, job] = await Promise.all([recentVerificationRuns(scope(), id), jobStatus(scope(), id)]);
    return reply({ runs, queue: job ? { status: job.status, detail: job.detail } : null });
  } catch {
    return reply({ error: "The verification history could not be read." }, 503);
  }
}
