import { GET as read, POST as write } from "@/app/api/v2/github/subscriptions/route";
import { onyxV24Route } from "@/lib/server/realm-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = onyxV24Route(read);
export const POST = onyxV24Route(write);
