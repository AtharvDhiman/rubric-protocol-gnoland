import { createHash } from "node:crypto";
import { addressPattern, hashPattern, idPattern, type Receipt, type Task } from "../circuit";
import { blockHeight, network, scope } from "./chain";
import { checkpoint, monitorState, putReceipt } from "./storage";

type ChainEvent = { "@type": string; type: string; pkg_path: string; attrs: { key: string; value: string }[] };
type Result = { ResponseBase?: { Error: unknown; Events?: ChainEvent[] | null } };
type Block = { block: { header: { chain_id: string; height: string; time: string }; data: { txs: string[] } } };

async function rpc<T>(path: string): Promise<T> {
  const response = await fetch(network().rpc.replace(/\/$/, "") + "/" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  const data = await response.json();
  if (!response.ok || !data.result) throw new Error("No confirmed block result.");
  return data.result as T;
}

export function eventRecords(result: Result, realm: string) {
  const base = result.ResponseBase;
  if (!base || base.Error) return [];
  return (base.Events ?? []).flatMap((e) => {
    if (
      e["@type"] !== "/tm.Event" ||
      e.pkg_path !== realm ||
      !["Seal", "SubmitWork", "RecordHold", "RecordVerdict", "Reclaim"].includes(e.type)
    )
      return [];
    const attrs = Object.fromEntries(e.attrs.map(({ key, value }) => [key, value]));
    const commitment = attrs.rubric ?? attrs.submission ?? attrs.reason ?? attrs.reasoning ?? "";
    if (
      !idPattern.test(attrs.id) ||
      (e.type !== "Reclaim" && !hashPattern.test(commitment)) ||
      (e.type === "RecordHold" && !addressPattern.test(attrs.signer))
    )
      return [];
    return [{ task: attrs.id, method: e.type, signer: attrs.signer ?? "", commitment }];
  });
}

export function matchesEvent(t: Task, r: Receipt) {
  if (r.task !== t.id) return false;
  switch (r.method) {
    case "Seal":
      return r.commitment === t.rubricHash;
    case "SubmitWork":
      return r.commitment === t.submissionHash;
    case "RecordHold":
      return r.commitment === t.holdHash;
    case "RecordVerdict":
      return r.commitment === t.verdictHash;
    case "Reclaim":
      return t.method === "expiry";
    default:
      return false;
  }
}

async function blockRecords(height: number, results: Result[]) {
  const net = network();
  const found = results.flatMap((result, index) =>
    eventRecords(result, net.realm).map((record) => ({ record, index })),
  );
  if (!found.length) return [];
  const { block } = await rpc<Block>("block?height=" + height);
  const time = Date.parse(block.header.time);
  if (block.header.chain_id !== net.chainId || Number(block.header.height) !== height || !Number.isFinite(time))
    throw new Error("Block identity mismatch.");
  return found.map(({ record, index }) => {
    const hash = createHash("sha256").update(Buffer.from(block.data.txs[index], "base64")).digest("hex");
    return { ...record, hash, height, time };
  });
}

async function atHeight(height: number) {
  const data = await rpc<{ height: string; results: { deliver_tx: Result[] | null } }>(
    "block_results?height=" + height,
  );
  if (Number(data.height) !== height) throw new Error("Result height mismatch.");
  return blockRecords(height, data.results.deliver_tx ?? []);
}

// Wallet hashes serve only as lookup hints. Trust successful events from the configured realm.
export async function capture(task: Task, hash: string) {
  if (!hashPattern.test(hash)) return false;
  const tx = await rpc<{ height: string }>("tx?hash=0x" + hash);
  const records = await atHeight(Number(tx.height));
  const matching = records.filter((r) => r.hash === hash && matchesEvent(task, r));
  await Promise.all(matching.map((r) => putReceipt(scope(), r)));
  return matching.length > 0;
}

export async function indexBlocks() {
  const key = scope();
  const latest = await blockHeight();
  const local = network().chainId === "dev";
  const start = Number(process.env.RUBRIC_FIRST_BLOCK ?? (local ? 1 : Math.max(1, latest - 20)));
  if (!Number.isSafeInteger(start) || start < 1) throw new Error("Invalid first block.");
  let next = ((await monitorState(key))?.height || start - 1) + 1;
  const end = Math.min(latest, next + (local ? 99 : 11));
  for (; next <= end; next += 4) {
    const last = Math.min(next + 3, end);
    const groups = await Promise.all(Array.from({ length: last - next + 1 }, (_, i) => atHeight(next + i)));
    await Promise.all(groups.flat().map((receipt) => putReceipt(key, receipt)));
    await checkpoint(key, last);
  }
}
