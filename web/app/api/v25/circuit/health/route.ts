import { GET as readHealth } from "@/app/api/circuit/health/route";
import { withOnyxV25 } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return withOnyxV25(readHealth);
}
