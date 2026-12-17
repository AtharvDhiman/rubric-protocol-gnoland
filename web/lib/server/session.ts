import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { sessionProofSchema, sessionPurpose, signDoc, signatureMatches } from "../signed-review";
import { network, scope } from "./chain";
import { onyxV24Realm } from "../onyx-v24";
import { isV25Realm } from "../realm-release";
import { mutationError } from "./request-policy";
import { claimWalletChallenge, issueWalletChallenge, revokeWalletSession, walletSession } from "./storage";

const sessionSeconds = 8 * 3600;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

function security(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? "";
  const loopback = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && url.protocol === "http:";
  const origin = process.env.RUBRIC_ORIGIN || (loopback ? `http://${host}` : url.origin);
  const secure = origin.startsWith("https://");
  // Each realm has its own challenge, token and sign-out even within a single browser.
  const net = network();
  const suffix = net.chainId === "gnoland-1" ? "_mainnet" : isV25Realm(net) ? "_v25"
    : net.chainId === "onyx-1" && net.realm === onyxV24Realm ? "_v24" : "";
  const cookie = (secure ? "__Host-rubric_session" : "rubric_session") + suffix;
  return { origin, secure, cookie };
}

export function sessionMutationError(request: Request) {
  return mutationError(request) ?? (request.headers.get("origin") === security(request).origin ? null : 403);
}

function loginMessage(realm: string, nonce: string, expires: number) {
  const label = network().chainId === "gnoland-1" ? " mainnet (gnoland-1)" : "";
  return `Sign in to Rubric Proof Circuit${label} | Realm ${realm} | Nonce ${nonce} | Expires ${expires}\nThis grants web session access for 8 hours. It cannot authorize transactions.`;
}

export async function newWalletChallenge(request: Request, wallet: string) {
  const { origin } = security(request);
  const net = network();
  const expires = Date.now() + 120_000;
  const nonce = await issueWalletChallenge(scope(), origin, wallet, expires);
  return { data: loginMessage(net.realm, nonce, expires), nonce, expires, purpose: sessionPurpose };
}

export async function startWalletSession(request: Request, wallet: string, nonce: string, expires: number, input: unknown) {
  const proof = sessionProofSchema.safeParse(input);
  if (!proof.success || expires <= Date.now() || expires > Date.now() + 120_000) return false;
  const { cookie, secure, origin } = security(request);
  const net = network();
  if (!signatureMatches(proof.data, signDoc(net.chainId, origin, wallet,
    loginMessage(net.realm, nonce, expires), sessionPurpose), wallet)) return false;
  const token = randomBytes(32).toString("hex");
  const claimed = await claimWalletChallenge(scope(), nonce, origin, wallet, expires,
    digest(token), Date.now() + sessionSeconds * 1000);
  if (claimed !== 1) return false;
  (await cookies()).set(cookie, token, { secure, httpOnly: true, sameSite: "strict", path: "/", maxAge: sessionSeconds });
  return true;
}

async function sessionCredentials(request: Request) {
  const { cookie, origin } = security(request);
  const jar = await cookies();
  const token = jar.get(cookie)?.value ?? "";
  return { cookie, origin, jar, tokenDigest: /^[a-f0-9]{64}$/.test(token) ? digest(token) : "" };
}

export async function currentWalletSession(request: Request) {
  const { origin, tokenDigest } = await sessionCredentials(request);
  return tokenDigest ? walletSession(scope(), origin, tokenDigest) : undefined;
}

export async function endWalletSession(request: Request) {
  const { cookie, origin, jar, tokenDigest } = await sessionCredentials(request);
  if (tokenDigest) await revokeWalletSession(scope(), origin, tokenDigest);
  jar.delete(cookie);
}
