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

export function network(): CircuitNetwork {
  return {
    chainId: process.env.RUBRIC_CHAIN_ID ?? "onyx-1",
    rpc: process.env.RUBRIC_RPC ?? "https://rpc.onyx.testnets.gno.land",
    realm: process.env.RUBRIC_REALM ?? "",
    explorer: process.env.RUBRIC_EXPLORER ?? "https://onyx.testnets.gno.land",
  };
}

export const scope = () => {
  const net = network();
  return `${net.chainId}:${net.realm}`;
};

const realmPath = /^gno\.land\/r\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/;

let verifiedUntil = 0;
let rpcCheck: Promise<void> | undefined;
let blockTime = 0;
let height = 0;
async function checkedRPC() {
  const net = network();
  if (!realmPath.test(net.realm)) throw new Error("Realm is not configured.");
  if (Date.now() < verifiedUntil) return net;
  rpcCheck ??= checkStatus(net).finally(() => {
    rpcCheck = undefined;
  });
  await rpcCheck;
  return net;
}

async function checkStatus(net: CircuitNetwork) {
  const response = await fetch(`${net.rpc.replace(/\/$/, "")}/status`, {
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error("The Gno RPC did not answer.");
  const status = await response.json();
  if (status.result?.node_info?.network !== net.chainId || status.result?.sync_info?.catching_up) {
    throw new Error("The RPC network is mismatched or still syncing.");
  }
  height = Number(status.result.sync_info.latest_block_height);
  blockTime = Date.parse(status.result?.sync_info?.latest_block_time) / 1000;
  if (!Number.isFinite(blockTime)) throw new Error("The chain clock could not be verified.");
  verifiedUntil = Date.now() + 2500;
}

export async function chainTime() {
  await checkedRPC();
  return blockTime;
}

export async function blockHeight() {
  await checkedRPC();
  return height;
}

async function query<T>(path: string, schema: z.ZodType<T>, input?: string): Promise<T> {
  const net = await checkedRPC();
  const params = new URLSearchParams({
    path: JSON.stringify(path),
    ...(input === undefined ? {} : { data: "0x" + Buffer.from(input).toString("hex") }),
  });
  const response = await fetch(`${net.rpc.replace(/\/$/, "")}/abci_query?${params}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error("The realm query failed.");
  const result = (await response.json()).result?.response;
  const envelope = result?.ResponseBase ?? result;
  const data = envelope?.Data ?? envelope?.data;
  if (!envelope || envelope.error || envelope.Error || Number(envelope.code ?? 0) !== 0 || typeof data !== "string")
    throw new Error("The realm did not return query data.");
  return schema.parse(JSON.parse(Buffer.from(data, "base64").toString("utf8")));
}

const render = <T>(key: string, schema: z.ZodType<T>) =>
  query("vm/qrender", schema, `${network().realm}:${key}`);

export async function awaitingRealmApproval() {
  const { realm } = network();
  const metadata = await query(
    "vm/qpkgmeta_json",
    z.object({ path: z.string(), status: z.string(), pending: z.boolean() }),
    realm,
  );
  return metadata.path === realm && metadata.status === "inert" && metadata.pending;
}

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
export const getTasks = (offset: number) => render(`list/${offset}`, z.array(taskSchema).max(12));
export const getSettings = () => render("config", configSchema);
export const getStats = () => render("stats", statsSchema);
export const isReviewer = (address: string) =>
  addressPattern.test(address) ? render(`reviewer/${address}`, z.boolean()) : Promise.resolve(false);

export async function signSettlement(verifier: string, settlement: Settlement) {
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
