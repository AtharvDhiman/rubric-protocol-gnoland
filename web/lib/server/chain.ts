import { isDeepStrictEqual } from "node:util";
import { makeRpc, rpcOrigins } from "./rpc";
import { network } from "./realm-context";
import { mainnetNetwork } from "../realm-paths";
import { creator, enablement, height as uploadHeight } from "../mainnet-deployment.mjs";
import { reserveMainnetAttempt } from "./mainnet-budget";
import * as z from "zod";
import {
  transactionHash,
  addressPattern,
  hashPattern,
  gasWanted,
  mainnetBountyCap,
  maxDeposit,
  configSchema,
  statsSchema,
  taskSchema,
  type Task,
  type CircuitNetwork,
} from "../circuit";
import type { Settlement } from "./storage";
import { keyAddress, mainnetVerifierAddress, runKey, signingKey, withMainnetSigningKey, type KeyNames } from "./gnokey";
import { panelSchema, projectSchema, workflowSchema } from "../workflow";
import { quorumPolicy, quorumProfileSchema, quorumSchema, quorumTranscriptSchema } from "../quorum";

export { network };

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

async function queryText(path: string, input?: string) {
  const params = new URLSearchParams({
    path: JSON.stringify(path),
    ...(input === undefined ? {} : { data: "0x" + Buffer.from(input).toString("hex") }),
  });
  const { response: result } = await rpcRead<{response?: {ResponseBase?: Record<string,unknown>} & Record<string,unknown>}>("abci_query?" + params);
  const envelope = result?.ResponseBase ?? result;
  const data = envelope?.Data ?? envelope?.data;
  if (!envelope || envelope.error || envelope.Error || Number(envelope.code ?? 0) !== 0 || typeof data !== "string")
    throw new Error("The realm did not return query data.");
  return Buffer.from(data, "base64").toString("utf8");
}

export async function query<T>(path: string, schema: z.ZodType<T>, input?: string): Promise<T> {
  return schema.parse(JSON.parse(await queryText(path, input)));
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
export const getBountyView = (id: string) => queryText("vm/qrender", network().realm + ":bounty/" + id);
export const getWorkflow = (id: string) => render(`workflow/${id}`, workflowSchema.nullable());
export const getMilestones = (id: string) => render(`milestones/${id}`, projectSchema.nullable());
export const getPanel = (id: string) => render(`panel/${id}`, panelSchema.nullable());
const capabilityCache = new Map<string, { until: number; result: Promise<"rubric-workflow-v1" | null> }>();
export function workflowVersion() {
  const key = scope();
  const entry = capabilityCache.get(key);
  if (entry && entry.until >= Date.now()) return entry.result;
  const result = render("workflow-version", z.literal("rubric-workflow-v1")).catch(() => null);
  capabilityCache.set(key, { until: Date.now() + 15_000, result });
  return result;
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

const mainnetDepositLimit = 250_000;
const mainnetPackage = z.object({
  path: z.literal(mainnetNetwork.realm), creator: z.literal(creator),
  height: z.coerce.number().int().refine(value => value === uploadHeight),
  status: z.literal("live"), pending: z.literal(false).optional(), max_deposit: z.literal("10500000ugnot"),
});
const mainnetDecision = z.discriminatedUnion("method", [
  z.strictObject({
    method: z.literal("RecordHold"), hash: z.string().regex(hashPattern),
    args: z.tuple([z.string(), z.string(), z.string()]),
  }),
  z.strictObject({
    method: z.literal("RecordVerdict"), hash: z.string().regex(hashPattern),
    args: z.tuple([z.string(), z.string(), z.string(), z.enum(["true", "false"]), z.string().regex(/^(?:[7-9][0-9]|100)$/)]),
  }),
]);

async function signMainnet(verifier: string, input: Settlement, expected?: Task) {
  if (network() !== mainnetNetwork || !verifier || mainnetVerifierAddress() !== verifier)
    throw new Error("Mainnet signer is disabled in this deployment.");
  // Parse copies before any asynchronous work so mutable arguments cannot be
  // substituted between validation and execution.
  const task = taskSchema.parse(expected);
  const decision = mainnetDecision.parse(input);
  if (task.status !== "SUBMITTED" || task.amount > mainnetBountyCap || !task.worker || task.worker === task.poster ||
      task.worker === verifier || task.poster === verifier || !task.submissionHash ||
      task.quorumThreshold || task.panelSize !== 0 || task.challenge !== false ||
      task.participation !== undefined || task.revisionLimit !== undefined || task.teamShares ||
      task.holdHash || task.signer || task.method || task.verdictHash || task.decidedAt || task.confidence ||
      task.proposedHash || task.proposedSigner || task.proposedApproved || task.disputeHash || task.challenger || task.challengeUntil ||
      decision.args[0] !== task.id || decision.args[1] !== task.submissionHash || decision.args[2] !== decision.hash)
    throw new Error("Expected a matching standard mainnet submission and decision.");

  return withMainnetSigningKey(verifier, async key => {
    const [current, settings, funds, detail, head] = await Promise.all([
      getTask(task.id), getSettings(), walletFunds(verifier),
      queryText("vm/qrender", mainnetNetwork.realm + ":bounty/" + task.id), chainHead(),
      query("vm/qpkgmeta_json", mainnetPackage, mainnetNetwork.realm),
    ]);
    // The deployed task JSON does not expose its parent project. The canonical
    // bounty view does, so require its matching commitments and exclude projects.
    if (!isDeepStrictEqual(current, task) || !detail.includes("# Bounty `" + task.id + "`") ||
        !detail.includes("| Criteria commitment | `" + task.rubricHash + "` |") ||
        !detail.includes("| Submission commitment | `" + task.submissionHash + "` |") ||
        !detail.includes("| State | SUBMITTED |") || detail.includes("| Project |"))
      throw new Error("Mainnet submission changed or belongs to a project.");
    // A pause stops new deposits. Previously funded tasks still need a verdict.
    if (network() !== mainnetNetwork || mainnetVerifierAddress() !== verifier || !key.password ||
        head.rpc !== mainnetNetwork.rpc || head.height < enablement.height ||
        Math.abs(Date.now() / 1000 - head.time) > 120 || settings.admin !== creator ||
        settings.verifier !== verifier || settings.feeRecipient !== creator || settings.feeBps !== 200 ||
        settings.maxBounty > mainnetBountyCap ||
        settings.grace !== 604800 || settings.challengeWindow !== 86400 || settings.panelCommitSeconds !== 43200 ||
        Math.max(Date.now() / 1000, head.time) >= task.deadline + settings.grace)
      throw new Error("Mainnet authority, deployment or settlement window is unavailable.");
    if (funds.fee > 20_000 || funds.balance < funds.fee + mainnetDepositLimit)
      throw new Error("Mainnet settlement exceeds the verifier budget.");
    await reserveMainnetAttempt(task.id);
    return sendDecision(key, mainnetNetwork, decision, funds.fee, mainnetDepositLimit, key.password);
  });
}

export async function signSettlement(verifier: string, settlement: Settlement, expectedTask?: Task) {
  if (network().chainId === "gnoland-1") return signMainnet(verifier, settlement, expectedTask);
  const key = await signingKey();
  if (!key || (await keyAddress(key)) !== verifier) throw new Error("Verifier key differs from realm authority.");
  const net = await checkedRPC();
  const fee = await gasFee();
  if (net.chainId !== "onyx-1" && net.chainId !== "dev") throw new Error("Invalid verifier network.");
  if (fee > 20_000) throw new Error("Gas exceeds verifier budget.");
  return sendDecision(key, net, settlement, fee, maxDeposit, key.password ?? process.env.RUBRIC_GNOKEY_PASSWORD);
}

async function sendDecision(key: KeyNames, net: CircuitNetwork, settlement: Settlement, fee: number,
  deposit: number, password?: string) {
  if (!password) throw new Error("Missing verifier password.");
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
      `${deposit}ugnot`,
      ...settlement.args.flatMap((value) => ["-args", value]),
      key.name,
    ],
    password + "\n",
  );
  const hash = transactionHash(output.match(/^TX HASH:\s+(\S+)/m)?.[1]);
  if (!hash || !/^OK!$/m.test(output)) throw new Error("The settlement receipt could not be confirmed.");
  return hash;
}
