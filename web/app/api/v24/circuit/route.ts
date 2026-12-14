import { GET as readCircuit, POST as writeCircuit } from "@/app/api/circuit/route";
import { withOnyxV24 } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withOnyxV24(() => readCircuit(request));
}

export function POST(request: Request) {
  return withOnyxV24(() => writeCircuit(request));
}
