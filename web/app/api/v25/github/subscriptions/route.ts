import { GET as read, POST as write } from "@/app/api/v2/github/subscriptions/route";
import { onyxV25Route } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = onyxV25Route(read);
export const POST = onyxV25Route(write);
