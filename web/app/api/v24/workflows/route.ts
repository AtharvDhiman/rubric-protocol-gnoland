import { GET as readWorkflow } from "@/app/api/v2/workflows/route";
import { withOnyxV24 } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withOnyxV24(() => readWorkflow(request));
}
