import { addressPattern, type CircuitNetwork, type Task } from "../circuit";
import { onyxV24Realm } from "../onyx-v24";
import { onyxV25Realm, transfers } from "../proof";
import { chain, realm } from "../mainnet-deployment.mjs";

export type ChainEvent = {
  "@type": string;
  type?: string;
  pkg_path?: string;
  attrs?: { key: string; value: string }[];
  from?: string;
  to?: string;
  coins?: string;
};

// These are realm bank accounts, distinct from the deployer's account.
const escrow = new Map([
  [onyxV24Realm.replace(/\/v24$/, ""), "g1xkutlm74hzt2rjyze6s45rk0svt42j6vrjxf4y"],
  [onyxV24Realm, "g1ggyghz4a858lmrjr30m7227z98wu6djxmxd7wl"],
  [onyxV25Realm, "g1s9t6lw84narcka5rkj0hxaxgymrx0uvvg3c8mq"],
]);
const terminal = new Set(["RecordVerdict", "Reclaim", "CancelBounty"]);

// Each settlement emits its bank transfers immediately before its terminal
// realm event. Keep neighboring settlements in a multi-call transaction apart.
export function matchSettlement(
  network: Pick<CircuitNetwork, "chainId" | "realm">, task: Task, feeBps: number, method: string, events: ChainEvent[],
) {
  const account = escrow.get(network.realm);
  // The original Onyx and mainnet packages share a path and therefore the
  // derived bank address. Later Onyx realms are not mainnet deployments.
  const mainnet = network.chainId === chain && network.realm === realm;
  if ((!mainnet && network.chainId !== "onyx-1") || !account || !terminal.has(method)) return undefined;
  const payments: ChainEvent[] = [];
  for (const event of events) {
    if (event["@type"] === "/bank.TransferEvent" && event.from === account) payments.push(event);
    if (event["@type"] !== "/tm.Event" || event.pkg_path !== network.realm || !event.type || !terminal.has(event.type)) continue;
    const attrs = Object.fromEntries((event.attrs ?? []).map(({ key, value }) => [key, value]));
    if (event.type !== method || attrs.id !== task.id) {
      payments.length = 0;
      continue;
    }
    if (method === "RecordVerdict" && (attrs.reasoning !== task.verdictHash || attrs.outcome !== task.status)) return false;
    const amounts = transfers({ task, feeBps });
    if (amounts.refund) return payments.length === 1 && payments[0].to === task.poster &&
      payments[0].coins === amounts.refund + "ugnot";
    if (!amounts.payout || method !== "RecordVerdict") return false;
    const parts = task.teamShares ?? [{ wallet: task.worker, amount: amounts.payout }];
    if (parts.reduce((sum, part) => sum + part.amount, 0) !== amounts.payout ||
        payments.length !== parts.length + Number(amounts.fee > 0)) return false;
    // The fee wallet can rotate. Its historical address cannot be inferred
    // from the current operator settings, but the fee amount is fixed.
    const fee = payments[parts.length];
    return parts.every((part, i) => payments[i].to === part.wallet && payments[i].coins === part.amount + "ugnot") &&
      (!amounts.fee || (addressPattern.test(fee.to ?? "") && fee.coins === amounts.fee + "ugnot"));
  }
  return false;
}
