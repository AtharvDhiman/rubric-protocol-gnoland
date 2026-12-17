import { onyxV24Realm } from "./onyx-v24";
import { isRetiredRealm, isV25Realm, onyxRelease } from "./realm-release";
import { bech32 } from "@scure/base";
import type { CircuitNetwork, Funds } from "./circuit";
import { addressPattern, gnot, hashPattern, idPattern, transactionHash, storageLimit, mainnetGasFee, mainnetBountyCap, notePurpose, requiredFunds } from "./circuit";
import { assertRouteNetwork } from "./realm-paths";
import { reviewAction, validReviewArgs } from "./mainnet-review";
import { rpcOrigins } from "./server/rpc";
import { allowedWorkflowAction, mainnetFundingPlan, type WorkflowCall, type WorkflowState } from "./mainnet-workflow";
import { stableStringify } from "./hash";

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
  if (net.chainId === "gnoland-1") assertRouteNetwork(net, false, false, true);
  rpcOrigins(net.chainId, net.rpc);
  const wallet = extension();
  const result = await walletRequest(() => wallet.AddEstablish("Rubric · Proof Circuit"));
  if (result.type !== "ALREADY_CONNECTED") assertSuccess(result);
  return currentAccount(net.chainId);
}

export async function checkFunds(net: CircuitNetwork, caller: string, amount: number, action?: ReturnType<typeof reviewAction>) {
  const mainnet = net.chainId === "gnoland-1";
  if (mainnet) {
    assertRouteNetwork(net, false, false, true);
    if (amount > mainnetBountyCap) throw new Error("Mainnet bounties are limited to 0.1 GNOT.");
  }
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
  const endpoint = mainnet ? "/api/mainnet/circuit" : isV25Realm(net) ? "/api/v25/circuit"
    : net.chainId === "onyx-1" && net.realm === onyxV24Realm ? "/api/v24/circuit" : "/api/circuit";
  const funding = amount > 0 && (mainnet || net.chainId === "onyx-1") ? "&funding=1" : "";
  const operation = mainnet && action ? "&" + new URLSearchParams(action) : "";
  const response = await fetch(endpoint + "?funds=1&viewer=" + caller + funding + operation, {
    cache: "no-store", signal: AbortSignal.timeout(16_000),
  }).catch(() => null);
  const funds: (Funds & { chainId: string; realm: string; error?: string; viewer?: string; funding?: boolean;
    review?: { id: string; submission: string } }) | null =
    await response?.json().catch(() => null);
  if (!response?.ok || !funds || !Number.isSafeInteger(funds.balance) || funds.balance < 0 ||
    !Number.isSafeInteger(funds.fee) || funds.fee <= 0 || !Number.isSafeInteger(requiredFunds(funds, amount, net.chainId)))
    throw new Error(funds?.error ?? "Wallet balance or gas price could not be checked. No transaction was signed.");
  if (funds.chainId !== net.chainId || funds.realm !== net.realm)
    throw new Error("The circuit network or realm changed. Refresh and review before signing.");
  if (mainnet && (funds.fee !== mainnetGasFee || funds.viewer !== caller || funds.funding !== (amount > 0)))
    throw new Error("The mainnet wallet or fee quote could not be confirmed. Refresh and review before signing.");
  if (mainnet && action?.method === "RecordVerdict" && (!action.submission ||
      funds.review?.id !== action.id || funds.review.submission !== action.submission))
    throw new Error("The mainnet reviewer or held submission could not be verified.");
  const required = requiredFunds(funds, amount, net.chainId);
  if (funds.balance < required)
    throw new Error(`Insufficient GNOT. Allow ${gnot(required)} GNOT including storage and gas reserves.`);
  return funds;
}

let transactionPending = false;

export async function callRealm(net: CircuitNetwork, caller: string, func: string, args: string[], amount = 0, expectedFee?: number) {
  if (transactionPending) throw new Error("A transaction is already waiting for Adena.");
  if (!idPattern.test(args[0]) || !/^[A-Z][A-Za-z]+$/.test(func) || !args.every(arg => typeof arg === "string") ||
      func.startsWith("Seal") !== (amount > 0)) throw new Error("Invalid escrow transaction.");
  // Snapshot exactly what the user reviewed before yielding to the wallet or network.
  net = { ...net };
  args = [...args];
  const mainnet = net.chainId === "gnoland-1";
  if (mainnet) {
    const now = Math.floor(Date.now() / 1000);
    const valid = (func === "Seal" && args.length === 4 && hashPattern.test(args[1]) &&
      /^\d{10}$/.test(args[2]) && Number(args[2]) > now && Number(args[2]) <= now + 30 * 86400 &&
      args[3] === String(amount) && amount <= mainnetBountyCap) ||
      (func === "SubmitWork" && args.length === 2 && hashPattern.test(args[1]) && amount === 0) ||
      (func === "RecordVerdict" && validReviewArgs(args) && amount === 0) ||
      (func === "Reclaim" && args.length === 1 && amount === 0);
    if (!valid || expectedFee !== mainnetGasFee) throw new Error("Invalid or unreviewed mainnet transaction.");
  }
  transactionPending = true;
  try {
    const funds = await checkFunds(net, caller, amount, reviewAction(func, args));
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
        max_deposit: `${storageLimit(amount, net.chainId)}ugnot`,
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

// Kept separate from callRealm so no generic caller gains access to money-moving
// workflow methods. The private panel ballot stays in the browser until reveal.
export async function callMainnetWorkflow(net: CircuitNetwork, input: WorkflowCall, snapshot: WorkflowState) {
  if (transactionPending) throw new Error("A transaction is already waiting for Adena.");
  net = { ...net };
  const call = { ...input, args: [...input.args] };
  const { caller, method, args, amount } = call;
  const { task, config, now } = snapshot;
  assertRouteNetwork(net, false, false, true);
  assertRouteNetwork(snapshot.network, false, false, true);
  if (!now || !config || !validGnoAddress(caller) || (amount > 0
    ? !mainnetFundingPlan(call, config, now) : !allowedWorkflowAction(call, snapshot)))
    throw new Error("Workflow terms, role, evidence or timing do not permit this action. Refresh mainnet state.");
  const binding = (s: WorkflowState) => stableStringify({
    config: s.config, task: s.task ?? null, workflow: s.workflow ?? null, panel: s.panel ?? null,
    project: s.details?.projectId ?? "", quorum: s.quorum ?? null,
  });
  const expected = binding(snapshot);
  const decision = method === "RecordVerdict" || method === "CastVerifierVote" ? args[3] :
    method === "RevealPanelVote" ? args[1] : method === "FinalizeVerdict" ? String(task?.proposedApproved) : "";
  const impact = amount ? "Manual workflow. No automatic AI payout. Reviewer authorization does not guarantee a decision." :
    decision ? (decision === "true" ? "Approve payout" : "Refund creator") + " · May settle real escrow." :
    ["CancelBounty", "Reclaim"].includes(method) ? "Refund escrow to the creator." : "This action changes public chain state.";
  const exposure = storageLimit(amount, net.chainId);
  const review = [method + " · gnoland-1 · real GNOT", net.realm, "Signer " + caller,
    "Bounty or project " + args[0], impact,
    ...(call.reviewer ? ["Independent reviewer check " + call.reviewer] : []),
    ...(task && !amount ? ["Escrow " + gnot(task.amount) + " GNOT · Poster " + task.poster,
      ...(task.worker ? ["Worker " + task.worker] : [])] : []),
    ...(args.length > 1 ? ["Terms " + args.slice(1, method === "RevealPanelVote" ? -1 : undefined).join(" · ")] : []),
    "Send " + gnot(amount) + " GNOT · Storage up to " + gnot(exposure) + " · Gas estimate " + gnot(mainnetGasFee),
    "Check the final fee and recipient in Adena. Continue?"].join("\n");
  if (!window.confirm(review)) throw new Error("Mainnet action cancelled.");
  transactionPending = true;
  try {
    const endpoint = "/api/mainnet/workflows";
    const [response, quote] = await Promise.all([
      fetch(amount ? endpoint + "/funding" : endpoint + "?" + new URLSearchParams({ id: args[0], viewer: caller }), {
        cache: "no-store", signal: AbortSignal.timeout(16000),
        ...(amount ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(call) } : {}),
      }),
      amount ? null : checkFunds(net, caller, 0),
    ]);
    const latest: WorkflowState & { error?: string; call?: WorkflowCall; funds?: Funds } = await response.json();
    if (!response.ok) throw new Error(latest.error || "Unable to verify the workflow.");
    assertRouteNetwork(latest.network, false, false, true);
    const funds = amount ? latest.funds : quote;
    if (!latest.now || Math.abs(Date.now() / 1000 - latest.now) > 120 || !funds || funds.fee !== mainnetGasFee ||
        !Number.isSafeInteger(funds.balance) || funds.balance < requiredFunds(funds, amount, net.chainId) ||
        (amount ? !latest.config || !latest.reviewer || !latest.call || !mainnetFundingPlan(call, latest.config, latest.now) ||
          stableStringify(call) !== stableStringify(latest.call) || stableStringify(config) !== stableStringify(latest.config) :
          expected !== binding(latest) || !allowedWorkflowAction(call, latest)))
      throw new Error("The mainnet workflow changed. Refresh and review the current terms.");
    if (await currentAccount(net.chainId) !== caller) throw new Error("Reconnect the selected mainnet account before signing.");
    return await send(net, caller, method, args, amount);
  } finally {
    transactionPending = false;
  }
}
