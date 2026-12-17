import { GET as read, POST as publish } from "../../v2/quorum/route";
import { mainnetRoute } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const GET = mainnetRoute(read);
export const POST = mainnetRoute(publish);
