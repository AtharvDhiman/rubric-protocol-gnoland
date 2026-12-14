import { createHash } from "node:crypto";
import * as z from "zod";
import { addressPattern, hashPattern } from "../circuit";
import { evidenceIdentifier, gnoPackagePath } from "../v2-evidence";
import { network, query, rpcRead } from "./chain";

type TransactionBlock = {
  block: { header: { chain_id: string; height: string }; data: { txs: string[] | null } };
};
type TransactionResults = {
  height: string;
  results: { deliver_tx: { ResponseBase?: { Error?: unknown; Events?: unknown[] } }[] | null };
};

export async function confirmGnoEvent(
  chainId: string, path: string, event: string, tx: string, read = rpcRead, attribute?: { key: string; value: string },
) {
  if (path.length > 220 || !gnoPackagePath.test(path) || !evidenceIdentifier.test(event) || !hashPattern.test(tx))
    throw new Error("Invalid Gno evidence reference.");
  const result = await confirmedTransaction(chainId, tx, read);
  if (!result) return null;
  const { response, height } = result;
  const matched = response.Events?.some(value => {
    if (!value || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    if (record["@type"] !== "/tm.Event" || record.type !== event || record.pkg_path !== path) return false;
    if (!attribute) return true;
    if (!Array.isArray(record.attrs)) return false;
    const matches = record.attrs.filter(attr => attr && typeof attr === "object" && attr.key === attribute.key);
    return matches.length === 1 && matches[0].value === attribute.value;
  });
  return matched ? { chainId, path, event, tx, height, ...(attribute ? { attribute } : {}) } : null;
}

async function confirmedTransaction(chainId: string, tx: string, read = rpcRead) {
  const height = Number((await read<{ height: string }>("tx?hash=0x" + tx)).height);
  if (!Number.isSafeInteger(height) || height < 1) throw new Error("Missing confirmed block height.");
  const [result, { block }] = await Promise.all([
    read<TransactionResults>("block_results?height=" + height),
    read<TransactionBlock>("block?height=" + height),
  ]);
  if (block.header.chain_id !== chainId || Number(result.height) !== height || Number(block.header.height) !== height)
    throw new Error("The receipt block did not match the configured chain.");
  const index = (block.data.txs ?? []).findIndex(value =>
    createHash("sha256").update(Buffer.from(value, "base64")).digest("hex") === tx);
  const response = result.results.deliver_tx?.[index]?.ResponseBase;
  if (index < 0 || !response || response.Error) return null;
  return { response, height, bytes: Buffer.from(block.data.txs![index], "base64") };
}

export async function livePackage(path: string) {
  if (path.length > 220 || !gnoPackagePath.test(path)) throw new Error("Invalid Gno package path.");
  const info = await query("vm/qpkgmeta_json", z.object({
    path: z.string(), status: z.string(), height: z.coerce.number().int().nonnegative().optional(),
    creator: z.string().regex(addressPattern).optional(),
  }), path);
  if (info.path !== path) throw new Error("The RPC returned a different package.");
  return { chainId: network().chainId, ...info };
}

function fields(bytes: Buffer, requested: number) {
  const values: Buffer[] = [];
  let at = 0;
  let count = 0;
  function integer(max: number) {
    let value = 0;
    for (let i = 0; i < max && at < bytes.length; i++) {
      const digit = bytes[at++];
      value += (digit & 127) * 2 ** (7 * i);
      if (digit < 128) return value;
    }
    throw new Error("Invalid transaction field.");
  }
  while (at < bytes.length) {
    const encoded = integer(5), wire = encoded % 8, tag = Math.floor(encoded / 8);
    if (!tag || ++count > 512) throw new Error("Transaction field count exceeded.");
    if (wire === 0) integer(10);
    else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else if (wire === 2) {
      const length = integer(5);
      if (at + length > bytes.length) throw new Error("Invalid transaction field length.");
      if (tag === requested) values.push(bytes.subarray(at, at + length));
      at += length;
    } else throw new Error("Unsupported transaction encoding.");
    if (at > bytes.length) throw new Error("Truncated transaction encoding.");
  }
  return values;
}

function oneField(bytes: Buffer, field: number) {
  const items = fields(bytes, field);
  if (items.length !== 1) throw new Error("Missing or duplicate transaction field.");
  return items[0];
}

export function addPackageCreator(bytes: Buffer, path: string) {
  if (!bytes.length || bytes.length > 350000) throw new Error("Transaction is outside the decode budget.");
  for (const entry of fields(bytes, 1)) {
    if (oneField(entry, 1).toString("utf8") !== "/vm.m_addpkg") continue;
    const message = oneField(entry, 2);
    const pkg = oneField(message, 2);
    if (oneField(pkg, 2).toString("utf8") !== path) continue;
    const creator = oneField(message, 1).toString("utf8");
    if (addressPattern.test(creator)) return creator;
  }
  return null;
}

export async function confirmGnoDeployment(path: string, tx: string) {
  if (path.length > 220 || !gnoPackagePath.test(path) || !hashPattern.test(tx)) throw new Error("Invalid Gno deployment reference.");
  const chainId = network().chainId;
  const [info, confirmed] = await Promise.all([livePackage(path), confirmedTransaction(chainId, tx)]);
  if (!confirmed || info.status !== "live" || !info.creator || info.height !== confirmed.height) return null;
  const creator = addPackageCreator(confirmed.bytes, path);
  return creator === info.creator ? { chainId, path, creator, tx, height: confirmed.height } : null;
}

export async function publicStateValue(path: string, rendered: string, property: string) {
  if (!gnoPackagePath.test(path) || path.length > 220 ||
    !/^(?:config|stats|task\/[a-f0-9]{32})$/.test(rendered) || !evidenceIdentifier.test(property))
    throw new Error("Unsupported public state reference.");
  const state = await query("vm/qrender", z.record(z.string(), z.unknown()), path + ":" + rendered);
  const value = Object.hasOwn(state, property) ? state[property] : undefined;
  if (typeof value === "number" && (!Number.isSafeInteger(value) && Number.isInteger(value))) throw new Error("Inexact integer.");
  return value;
}

export async function publicSourceDigest(path: string, file: string) {
  if (!gnoPackagePath.test(path) || path.length > 220 || !/^[a-zA-Z0-9_]{1,64}\.(?:gno|toml)$/.test(file))
    throw new Error("Unsupported source reference.");
  const search = new URLSearchParams({ path: JSON.stringify("vm/qfile"), data: "0x" + Buffer.from(path + "/" + file).toString("hex") });
  const { response } = await rpcRead<{ response?: { ResponseBase?: { Error?: unknown; Data?: string } } }>("abci_query?" + search);
  const data = response?.ResponseBase?.Data;
  if (response?.ResponseBase?.Error || !data || data.length > 180000) throw new Error("The source is unavailable.");
  return createHash("sha256").update(Buffer.from(data, "base64")).digest("hex");
}
