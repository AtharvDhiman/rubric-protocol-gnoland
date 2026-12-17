import { GET as read } from "@/app/api/proof/route";
import { mainnetRoute } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = mainnetRoute(read);
