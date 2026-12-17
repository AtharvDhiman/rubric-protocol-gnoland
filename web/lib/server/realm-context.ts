import { AsyncLocalStorage } from "node:async_hooks";
import type { CircuitNetwork } from "../circuit";
import { onyxV24FirstBlock, onyxV24Realm } from "../onyx-v24";
import { onyxV25FirstBlock, onyxV25Realm, onyxRelease } from "../realm-release";
import { mainnetNetwork } from "../realm-paths";
import { mainnetRPC, onyxRPC, rpcOrigins } from "./rpc";

const legacyRealm = onyxV24Realm.replace(/\/v24$/, "");
const scopedNetwork = new AsyncLocalStorage<Readonly<CircuitNetwork>>();

function configuredNetwork(): CircuitNetwork {
  const chainId = process.env.RUBRIC_CHAIN_ID ?? "onyx-1";
  return {
    chainId,
    rpc: process.env.RUBRIC_RPC ?? (chainId === "gnoland-1" ? mainnetRPC : onyxRPC),
    realm: process.env.RUBRIC_REALM ?? "",
    explorer: process.env.RUBRIC_EXPLORER ?? (chainId === "dev" ? process.env.RUBRIC_RPC ?? "" :
      chainId === "gnoland-1" ? "https://gno.land" : "https://onyx.testnets.gno.land"),
  };
}

export function network(): CircuitNetwork {
  return scopedNetwork.getStore() ?? configuredNetwork();
}

/** Only explicit mainnet handlers and the authenticated scheduler enter this scope. */
export function inMainnet<T>(handler: () => Promise<T>): Promise<T> {
  return scopedNetwork.run(mainnetNetwork, handler);
}

export const withMainnet = inMainnet<Response>;

export function mainnetRoute(handler: (request: Request) => Promise<Response>) {
  return (request: Request) => withMainnet(() => handler(request));
}

export function isMainnetScope() {
  return scopedNetwork.getStore() === mainnetNetwork;
}

/** The signer must also validate its dedicated mainnet credentials and on-chain authority. */
export function mainnetAutopayEnabled() {
  return isMainnetScope() && process.env.RUBRIC_MAINNET_AUTOPAY === "enabled";
}

function hasV24Configuration(net: CircuitNetwork): boolean {
  if (process.env.RUBRIC_CHAIN_ID !== "onyx-1" || ![legacyRealm, onyxV24Realm].includes(net.realm) ||
      net.explorer.replace(/\/$/, "") !== "https://onyx.testnets.gno.land") return false;
  try {
    rpcOrigins(net.chainId, net.rpc);
    return true;
  } catch {
    return false;
  }
}

/** The public entry points can link to V24 only when the explicit routes are enabled. */
export function supportsOnyxV24() {
  return hasV24Configuration(configuredNetwork());
}

/** Only the explicit V24 routes can select the second realm. No caller-supplied path or RPC. */
export async function inOnyxV24<T>(handler: () => Promise<T>, disabled: () => T): Promise<T> {
  const net = configuredNetwork();
  if (!hasV24Configuration(net)) return disabled();
  return scopedNetwork.run(Object.freeze({ ...net, realm: onyxV24Realm }), handler);
}

export function withOnyxV24(handler: () => Promise<Response>) {
  return inOnyxV24(handler, () => Response.json({ error: "This deployment does not support the Onyx V24 realm." },
    { status: 503, headers: { "Cache-Control": "no-store" } }));
}

export function onyxV24Route(handler: (request: Request) => Promise<Response>) {
  return (request: Request) => withOnyxV24(() => handler(request));
}

export function supportsOnyxV25() {
  return supportsOnyxV24() && onyxRelease() !== "v24";
}

export async function inOnyxV25<T>(handler: () => Promise<T>, disabled: () => T): Promise<T> {
  if (!supportsOnyxV25()) return disabled();
  return scopedNetwork.run(Object.freeze({ ...configuredNetwork(), realm: onyxV25Realm, rpc: onyxRPC }), handler);
}

export function withOnyxV25(handler: () => Promise<Response>) {
  return inOnyxV25(handler, () => Response.json({ error: "Onyx V25 is not enabled on this deployment." },
    { status: 503, headers: { "Cache-Control": "no-store" } }));
}

export function onyxV25Route(handler: (request: Request) => Promise<Response>) {
  return (request: Request) => withOnyxV25(() => handler(request));
}

// The original read-only certificate remains verifiable before and after
// cutover. Imported JSON and route parameters cannot choose the RPC.
export function inOnyxV25Archive<T>(read: () => Promise<T>) {
  if (!supportsOnyxV24()) throw new Error("Onyx archive unavailable.");
  return scopedNetwork.run(Object.freeze({ ...configuredNetwork(), realm: onyxV25Realm, rpc: onyxRPC }), read);
}

/** Next's after() may invoke this callback outside the route's async context. */
export function bindRealm<T>(handler: () => Promise<T>) {
  const selected = scopedNetwork.getStore() ?? Object.freeze(configuredNetwork());
  return () => scopedNetwork.run(selected, handler);
}

export function receiptFloor() {
  if (isMainnetScope()) return 2_340_170;
  const net = network();
  if (net.chainId === "onyx-1" && net.realm === onyxV25Realm) return onyxV25FirstBlock;
  return net.chainId === "onyx-1" && net.realm === onyxV24Realm ? onyxV24FirstBlock : undefined;
}

// Onyx deployments share a signer and quota. Mainnet uses its own signer and quota.
// Jobs, evidence, receipts and checkpoints always keep their realm.
export function verifierResources(key: string) {
  if (key === "onyx-1:" + onyxV25Realm && supportsOnyxV25()) return "onyx-1:" + configuredNetwork().realm;
  return key === "onyx-1:" + onyxV24Realm && process.env.RUBRIC_REALM === legacyRealm
    ? "onyx-1:" + legacyRealm : key;
}
