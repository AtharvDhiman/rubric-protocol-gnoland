import { mainnetRPC, makeRpc, onyxRPC, rpcOrigins } from "./rpc";
import * as z from "zod";
import {
  transactionHash,
  addressPattern,
  gasWanted,
  maxDeposit,
  configSchema,
  statsSchema,
  taskSchema,
  type CircuitNetwork,
} from "../circuit";
import type { Settlement } from "./storage";
import { keyAddress, runKey, signingKey } from "./gnokey";
import { panelSchema, projectSchema, workflowSchema } from "../workflow";
import { quorumPolicy, quorumProfileSchema, quorumSchema, quorumTranscriptSchema } from "../quorum";

export function network(): CircuitNetwork {
  const chainId = process.env.RUBRIC_CHAIN_ID ?? "onyx-1";
  return {
    chainId,
    rpc: process.env.RUBRIC_RPC ?? (chainId === "gnoland-1" ? mainnetRPC : onyxRPC),
    realm: process.env.RUBRIC_REALM ?? "",
    explorer: process.env.RUBRIC_EXPLORER ?? (chainId === "dev" ? process.env.RUBRIC_RPC ?? "" :
      chainId === "gnoland-1" ? "https://gno.land" : "https://onyx.testnets.gno.land"),
  };
}

export const scope = () => {
  const net = network();
  return `${net.chainId}:${net.realm}`;
};

const realmPath = /^gno\.land\/r\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/;

let client: ReturnType<typeof makeRpc> | undefined;
let clientKey = "";

function rpcClient() {
  const net = network();
  const key = net.chainId + "|" + net.rpc;
  if (!client || key !== clientKey) {
    client = makeRpc(net.chainId, rpcOrigins(net.chainId, net.rpc));
    clientKey = key;
  }
  return client;
}

export const rpcRead = <T>(path: string) => rpcClient().read<T>(path);
export const chainHead = () => rpcClient().head();
export const chainTime = async () => (await chainHead()).time;
export const blockHeight = async () => (await chainHead()).height;

async function checkedRPC() {
  const net = network();
  if (!realmPath.test(net.realm)) throw new Error("Realm is not configured.");
  return { ...net, rpc: (await chainHead()).rpc };
}

export async function query<T>(path: string, schema: z.ZodType<T>, input?: string): Promise<T> {
  const params = new URLSearchParams({
    path: JSON.stringify(path),
    ...(input === undefined ? {} : { data: "0x" + Buffer.from(input).toString("hex") }),
  });
  const { response: result } = await rpcRead<{response?: {ResponseBase?: Record<string,unknown>} & Record<string,unknown>}>("abci_query?" + params);
  const envelope = result?.ResponseBase ?? result;
  const data = envelope?.Data ?? envelope?.data;
  if (!envelope || envelope.error || envelope.Error || Number(envelope.code ?? 0) !== 0 || typeof data !== "string")
    throw new Error("The realm did not return query data.");
  return schema.parse(JSON.parse(Buffer.from(data, "base64").toString("utf8")));
}

const render = <T>(key: string, schema: z.ZodType<T>) =>
  query("vm/qrender", schema, `${network().realm}:${key}`);

export type RealmState = "active" | "pending" | "rejected" | "unavailable" | "misconfigured";

export async function realmStatus(): Promise<RealmState> {
  const { realm, chainId, explorer, rpc } = network();
  if (!realmPath.test(realm)) return "misconfigured";
  try {
    rpcOrigins(chainId, rpc);
    if (chainId === "dev") rpcOrigins(chainId, explorer);
    else if (explorer.replace(/\/$/, "") !== (chainId === "gnoland-1" ? "https://gno.land" : "https://onyx.testnets.gno.land"))
      return "misconfigured";
  } catch {
    return "misconfigured";
  }
  if (chainId === "dev") return await getSettings().then(() => "active", () => "unavailable");
  if (chainId !== "onyx-1" && chainId !== "gnoland-1") return "misconfigured";
  try {
    const metadata = await query(
      "vm/qpkgmeta_json",
      z.object({ path: z.string(), status: z.string(), pending: z.boolean().optional() }),
      realm,
    );
    if (metadata.path !== realm) return "misconfigured";
    if (metadata.status === "live") return "active";
    if (metadata.status === "rejected" || (metadata.status === "inert" && metadata.pending === false)) return "rejected";
    if (metadata.status === "inert" && metadata.pending) return "pending";
    if (metadata.status === "absent") return "misconfigured";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export const awaitingRealmApproval = async () => (await realmStatus()) === "pending";

export async function gasFee() {
  const { gas, price } = await query(
    "auth/gasprice",
    z.object({
      gas: z.coerce.number().int().positive(),
      price: z.string().regex(/^\d+ugnot$/),
    }),
  );
  const estimate = Math.ceil((gasWanted * Number(price.slice(0, -5))) / gas);
  if (!Number.isSafeInteger(estimate)) throw new Error("Cannot estimate gas.");
  return Math.max(20_000, estimate);
}

export async function walletFunds(address: string) {
  if (!addressPattern.test(address)) throw new Error("Invalid wallet.");
  const [coins, fee] = await Promise.all([query("bank/balances/" + address, z.string()), gasFee()]);
  const balance = Number(/(?:^|,)(\d+)ugnot(?:,|$)/.exec(coins)?.[1] ?? 0);
  if (!Number.isSafeInteger(balance)) throw new Error("Balance exceeds display precision.");
  return { balance, fee };
}

export const getTask = (id: string) => render(`task/${id}`, taskSchema.nullable());
export const getWorkflow = (id: string) => render(`workflow/${id}`, workflowSchema.nullable());
export const getMilestones = (id: string) => render(`milestones/${id}`, projectSchema.nullable());
export const getPanel = (id: string) => render(`panel/${id}`, panelSchema.nullable());
let capabilityCache: { key: string; until: number; result: Promise<"rubric-workflow-v1" | null> } | undefined;
export function workflowVersion() {
  const key = scope();
  if (capabilityCache?.key !== key || capabilityCache.until < Date.now()) {
    capabilityCache = { key, until: Date.now() + 15000,
      result: render("workflow-version", z.literal("rubric-workflow-v1")).catch(() => null) };
  }
  return capabilityCache.result;
}
export const getPanelVerdict = (id: string) => render("panelverdict/" + id, z.unknown());
export const getVerifierQuorum = (id: string) => render("quorum/" + id, quorumSchema.nullable());
export const getQuorumVerifier = (wallet: string) => render("verifier/" + wallet, quorumProfileSchema.nullable());
export const getQuorumTranscript = (id: string) => render("quorumverdict/" + id, quorumTranscriptSchema.nullable());
export const quorumVersion = () => render("quorum-version", z.literal(quorumPolicy)).catch(() => null);
export const getTasks = (offset: number) => render(`list/${offset}`, z.array(taskSchema).max(12));
export const getSettings = () => render("config", configSchema);
export const getStats = () => render("stats", statsSchema);
export const isReviewer = (address: string) =>
  addressPattern.test(address) ? render(`reviewer/${address}`, z.boolean()) : Promise.resolve(false);

export async function signSettlement(verifier: string, settlement: Settlement) {
  if (network().chainId === "gnoland-1") throw new Error("Mainnet signer is disabled in this deployment.");
  const key = await signingKey();
  if (!key || (await keyAddress(key)) !== verifier) throw new Error("Verifier key differs from realm authority.");
  const net = await checkedRPC();
  const fee = await gasFee();
  if (fee > 20_000) throw new Error("Gas exceeds verifier budget.");
  const output = await runKey(
    key,
    [
      "maketx",
      "call",
      "-home",
      key.home,
      "-insecure-password-stdin",
      "-chainid",
      net.chainId,
      "-remote",
      net.rpc,
      "-pkgpath",
      net.realm,
      "-func",
      settlement.method,
      "-gas-wanted",
      String(gasWanted),
      "-gas-fee",
      `${fee}ugnot`,
      "-max-deposit",
      `${maxDeposit}ugnot`,
      ...settlement.args.flatMap((value) => ["-args", value]),
      key.name,
    ],
    (key.password ?? process.env.RUBRIC_GNOKEY_PASSWORD) + "\n",
  );
  const hash = transactionHash(output.match(/^TX HASH:\s+(\S+)/m)?.[1]);
  if (!hash || !/^OK!$/m.test(output)) throw new Error("The settlement receipt could not be confirmed.");
  return hash;
}
