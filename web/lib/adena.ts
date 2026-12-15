import { onyxV24Realm } from "./onyx-v24";
import { isRetiredRealm, isV25Realm, onyxRelease } from "./realm-release";
import { bech32 } from "@scure/base";
import type { CircuitNetwork, Funds } from "./circuit";
import { addressPattern, gnot, idPattern, transactionHash, maxDeposit, notePurpose, requiredFunds } from "./circuit";
import { rpcOrigins } from "./server/rpc";

type Result = { status?: string; code?: number | string; type?: string; message?: string; data?: Record<string, unknown> };
type Adena = {
  AddEstablish(name: string): Promise<Result>;
  GetAccount(): Promise<Result>;
  SignArbitrary?(input: { signer: string; data: string; purpose: string }): Promise<Result>;
  DoContract(input: { messages: object[]; networkInfo: { chainId: string; rpcUrl: string } }): Promise<Result>;
};

declare global {
  interface Window {
    adena?: Adena;
  }
}

function extension() {
  if (typeof window === "undefined" || !window.adena) throw new Error("Install the Adena extension and add the circuit network before connecting.");
  return window.adena;
}

export class UnknownTransactionError extends Error {
  constructor() {
    super("Adena did not confirm the transaction outcome. Check wallet activity and the bounty before trying again.");
  }
}

function declined(result: Result) {
  return Number(result.code) === 4000 || /REJECT|DENIED|CANCEL/.test(result.type ?? "");
}

// A lost response after signing is ambiguous. Never automatically repeat a broadcast.
async function walletRequest(operation: () => Promise<Result>, broadcast = false) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Adena timed out. Unlock the extension and try again.")), 120_000);
      }),
    ]);
    if (!result || (broadcast && /TIMEOUT|NETWORK_ERROR/.test(result.type ?? ""))) throw new Error("No wallet response.");
    return result;
  } catch (error) {
    if (error && typeof error === "object" && declined(error as Result)) throw new Error("Request cancelled in Adena.");
    if (broadcast) throw new UnknownTransactionError();
    if (error instanceof Error && error.message.startsWith("Adena timed out")) throw error;
    throw new Error("Unable to reach Adena. Unlock the extension and reconnect.");
  } finally {
    clearTimeout(timer);
  }
}

function assertSuccess(result: Result) {
  if (result.status !== "success" && result.status !== "SUCCESS") {
    if (declined(result)) throw new Error("Request cancelled in Adena.");
    throw new Error(typeof result.message === "string" ? result.message : "Adena declined the request.");
  }
  return result.data ?? {};
}

export function validGnoAddress(value: unknown): value is string {
  if (typeof value !== "string" || !addressPattern.test(value)) return false;
  const decoded = bech32.decodeUnsafe(value);
  return decoded?.prefix === "g" && decoded.words.length === 32;
}

export async function currentAccount(chainId: string) {
  const wallet = extension();
  const info = assertSuccess(await walletRequest(() => wallet.GetAccount()));
  if (info.chainId !== chainId) throw new Error(`Switch Adena to chain ${chainId} and try again.`);
  const address = info.address;
  if (!validGnoAddress(address))
    throw new Error("Adena returned an invalid Gno.land address.");
  return address;
}

export async function connectWallet(net: CircuitNetwork) {
  rpcOrigins(net.chainId, net.rpc);
  const wallet = extension();
  const result = await walletRequest(() => wallet.AddEstablish("Rubric · Proof Circuit"));
  if (result.type !== "ALREADY_CONNECTED") assertSuccess(result);
  return currentAccount(net.chainId);
}

export async function checkFunds(net: CircuitNetwork, caller: string, amount: number) {
  if (net.chainId === "gnoland-1") throw new Error("Mainnet is in read-only mode.");
  rpcOrigins(net.chainId, net.rpc);
  if (!/^gno\.land\/r\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/.test(net.realm))
    throw new Error("The escrow realm is unavailable.");
  if (!validGnoAddress(caller)) throw new Error("Invalid Gno.land address.");
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Invalid GNOT amount.");
  // Gate escrow deposits only. Pending work, votes, releases and refunds
  // must still be signed against the original package.
  if (amount > 0 && isRetiredRealm(net))
    throw new Error("This realm is closed to new bounties. Open Onyx V25 to review the current funding terms.");
  if (amount > 0 && isV25Realm(net) && onyxRelease() !== "v25")
    throw new Error("New Onyx V25 bounties are paused.");
  const endpoint = isV25Realm(net) ? "/api/v25/circuit"
    : net.chainId === "onyx-1" && net.realm === onyxV24Realm ? "/api/v24/circuit" : "/api/circuit";
  const funding = amount > 0 && net.chainId === "onyx-1" ? "&funding=1" : "";
  const response = await fetch(endpoint + "?funds=1&viewer=" + caller + funding, {
    cache: "no-store", signal: AbortSignal.timeout(16_000),
  }).catch(() => null);
  const funds: (Funds & { chainId: string; realm: string; error?: string }) | null =
    await response?.json().catch(() => null);
  if (!response?.ok || !funds || !Number.isSafeInteger(funds.balance) || funds.balance < 0 ||
    !Number.isSafeInteger(funds.fee) || funds.fee <= 0 || !Number.isSafeInteger(requiredFunds(funds, amount)))
    throw new Error(funds?.error ?? "Wallet balance or gas price could not be checked. No transaction was signed.");
  if (funds.chainId !== net.chainId || funds.realm !== net.realm)
    throw new Error("The circuit network or realm changed. Refresh and review before signing.");
  if (funds.balance < requiredFunds(funds, amount))
    throw new Error(`Insufficient GNOT. Allow ${gnot(requiredFunds(funds, amount))} GNOT including storage and gas reserves.`);
  return funds;
}

let transactionPending = false;

export async function callRealm(net: CircuitNetwork, caller: string, func: string, args: string[], amount = 0, expectedFee?: number) {
  if (transactionPending) throw new Error("A transaction is already waiting for Adena.");
  if (!idPattern.test(args[0]) || !/^[A-Z][A-Za-z]+$/.test(func) || !args.every(arg => typeof arg === "string") ||
      func.startsWith("Seal") !== (amount > 0)) throw new Error("Invalid escrow transaction.");
  transactionPending = true;
  try {
    const funds = await checkFunds(net, caller, amount);
    if (expectedFee !== undefined && expectedFee !== funds.fee)
      throw new Error("Gas fee changed. Review the transaction again.");
    if ((await currentAccount(net.chainId)) !== caller)
      throw new Error("The active account changed. Reconnect Adena before signing.");
    return await send(net, caller, func, args, amount);
  } finally {
    transactionPending = false;
  }
}

async function send(net: CircuitNetwork, caller: string, func: string, args: string[], amount: number) {
  const messages = [
    {
      type: "/vm.m_call",
      value: {
        caller,
        func,
        pkg_path: net.realm,
        args,
        send: amount ? `${amount}ugnot` : "",
        max_deposit: `${maxDeposit}ugnot`,
      },
    },
  ];
  const wallet = extension();
  const data = assertSuccess(await walletRequest(
    () => wallet.DoContract({ messages, networkInfo: { chainId: net.chainId, rpcUrl: net.rpc } }), true,
  ));
  for (const stage of [data, data.checkTx, data.deliverTx]) {
    if (stage && typeof stage === "object" && (("code" in stage && Number(stage.code) !== 0) || ("error" in stage && stage.error)))
      throw new Error("The chain rejected this transaction. Check the failure in Adena.");
  }
  const hash = transactionHash(data.hash);
  if (!hash) throw new UnknownTransactionError();
  return hash;
}

export async function signNote(net: CircuitNetwork, signer: string, data: string, purpose: string = notePurpose) {
  if ((await currentAccount(net.chainId)) !== signer) throw new Error("Reconnect the correct wallet account.");
  const wallet = extension();
  if (!wallet.SignArbitrary) throw new Error("Update Adena to sign this message.");
  const proof = assertSuccess(await walletRequest(() => wallet.SignArbitrary!({ signer, data, purpose })));
  if ((await currentAccount(net.chainId)) !== signer) throw new Error("The active account changed. Sign in again.");
  return proof;
}
