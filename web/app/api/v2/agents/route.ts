import * as z from "zod";
import { agentProfile } from "@/lib/agent-profile";
import { addressPattern } from "@/lib/circuit";
import { categories } from "@/lib/hash";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { scope } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { findAgentProfile, listAgentProfiles, saveAgentProfile } from "@/lib/server/storage";

export const runtime = "nodejs";

const address = z.string().regex(addressPattern);
const query = z.strictObject({
  wallet: address.optional(),
  after: address.optional(),
  category: z.enum(categories).optional(),
  available: z.enum(["true", "false"]).optional(),
});
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (throttle(request, "agent-directory", 45)) return reply({ error: "Agent discovery is rate limited." }, 429);
  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return reply({ error: "Invalid directory filter." }, 400);
  const { wallet, after, category, available } = parsed.data;
  try {
    if (wallet) return reply({ profile: await findAgentProfile(scope(), wallet) });
    return reply(await listAgentProfiles(scope(), after ?? "", category ?? null, available === "true"));
  } catch {
    return reply({ error: "The agent directory is temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "agent-profile", 10)) return reply({ error: "Profile changes are rate limited." }, 429);
  const body = await readBoundedJson(request, 4000);
  if (!body.ok) return reply({ error: "Invalid agent profile." }, body.status);
  const parsed = agentProfile.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Check the profile fields and keep each list unique." }, 400);
  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Sign in with Adena to update a profile." }, 401);
    await saveAgentProfile(scope(), session.wallet, parsed.data);
    return reply({ profile: await findAgentProfile(scope(), session.wallet) });
  } catch {
    return reply({ error: "The agent directory is temporarily unavailable." }, 503);
  }
}
