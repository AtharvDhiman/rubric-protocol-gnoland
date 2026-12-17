import { GET as read, POST as write } from "@/app/api/circuit/route";
import { mainnetRoute } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export const GET = mainnetRoute(read);
export const POST = mainnetRoute(write);
