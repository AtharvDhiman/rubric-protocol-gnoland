import { POST as write } from "@/app/api/v2/audit/route";
import { onyxV25Route } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = onyxV25Route(write);
