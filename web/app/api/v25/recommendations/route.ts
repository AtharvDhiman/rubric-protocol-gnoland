import { GET as read } from "@/app/api/v2/recommendations/route";
import { onyxV25Route } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = onyxV25Route(read);
