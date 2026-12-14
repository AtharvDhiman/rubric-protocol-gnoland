import * as z from "zod";
import { addressPattern } from "@/lib/circuit";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { network } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import {
  currentWalletSession, endWalletSession, newWalletChallenge, sessionMutationError, startWalletSession,
} from "@/lib/server/session";

export const runtime = "nodejs";

const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

const wallet = z.string().regex(addressPattern);
const input = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("challenge"), wallet }),
  z.strictObject({ action: z.literal("sign-in"), wallet, nonce: z.uuid(), expires: z.number().int(), proof: z.unknown() }),
  z.strictObject({ action: z.literal("sign-out") }),
]);

export async function GET(request: Request) {
  try {
    const current = await currentWalletSession(request);
    return reply({ network: network(), wallet: current?.wallet ?? null, expires: current?.expires_at ?? null });
  } catch {
    return reply({ error: "Wallet session storage is temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "wallet-session", 12)) return reply({ error: "Wallet requests are rate limited." }, 429);
  const body = await readBoundedJson(request, 6000);
  if (!body.ok) return reply({ error: "Invalid wallet request." }, body.status);
  const parsed = input.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Invalid wallet request." }, 400);
  try {
    const value = parsed.data;
    if (value.action === "challenge") return reply(await newWalletChallenge(request, value.wallet));
    if (value.action === "sign-out") {
      await endWalletSession(request);
      return reply({ wallet: null });
    }
    if (!await startWalletSession(request, value.wallet, value.nonce, value.expires, value.proof))
      return reply({ error: "Wallet signature is expired, already used, or invalid." }, 403);
    return reply({ wallet: value.wallet });
  } catch {
    return reply({ error: "Wallet session storage is temporarily unavailable." }, 503);
  }
}
