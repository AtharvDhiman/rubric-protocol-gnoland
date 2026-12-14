import { GET as readHealth } from "@/app/api/circuit/health/route";
import { withOnyxV24 } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return withOnyxV24(readHealth);
}
