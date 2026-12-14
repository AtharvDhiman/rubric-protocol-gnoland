import * as z from "zod";
import { addressPattern, idPattern } from "@/lib/circuit";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { scope } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { acceptTeamMembership, createTeam, inviteTeamMember, leaveTeam, listTeams, removeTeamMember } from "@/lib/server/storage";

export const runtime = "nodejs";
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const team = z.string().regex(idPattern);
const wallet = z.string().regex(addressPattern);
const text = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value));
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), name: text(60), capabilities: z.array(text(34)).min(1).max(8) }),
  z.strictObject({ action: z.enum(["invite", "remove"]), team, wallet }),
  z.strictObject({ action: z.enum(["accept", "leave"]), team }),
]);

export async function GET(request: Request) {
  if (throttle(request, "teams-read", 25)) return reply({ error: "Team requests are rate limited." }, 429);
  try {
    const session = await currentWalletSession(request);
    return session ? reply({ teams: await listTeams(scope(), session.wallet) }) : reply({ error: "Wallet sign-in required." }, 401);
  } catch { return reply({ error: "Team storage is temporarily unavailable." }, 503); }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "teams-write", 10)) return reply({ error: "Team changes are rate limited." }, 429);
  const raw = await readBoundedJson(request, 2400);
  if (!raw.ok) return reply({ error: "Invalid team request." }, raw.status);
  const value = command.safeParse(raw.value);
  if (!value.success) return reply({ error: "Check the team and wallet fields." }, 400);
  try {
    const session = await currentWalletSession(request);
    if (!session) return reply({ error: "Wallet sign-in required." }, 401);
    const key = scope(), actor = session.wallet;
    const input = value.data;
    switch (input.action) {
      case "create": if (await createTeam(key, actor, input.name, input.capabilities)) return reply({ saved: true }); break;
      case "invite": if (await inviteTeamMember(key, input.team, actor, input.wallet)) return reply({ saved: true }); break;
      case "remove": if (await removeTeamMember(key, input.team, actor, input.wallet)) return reply({ saved: true }); break;
      case "accept": if (await acceptTeamMembership(key, input.team, actor)) return reply({ saved: true }); break;
      case "leave": if (await leaveTeam(key, input.team, actor)) return reply({ saved: true }); break;
    }
    return reply({ error: "The team action is unavailable to the current wallet." }, 409);
  } catch { return reply({ error: "Team storage is temporarily unavailable." }, 503); }
}
