import { GET as readCircuit, POST as writeCircuit } from "@/app/api/circuit/route";
import { withOnyxV25 } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withOnyxV25(() => readCircuit(request));
}

export function POST(request: Request) {
  return withOnyxV25(() => writeCircuit(request));
}
