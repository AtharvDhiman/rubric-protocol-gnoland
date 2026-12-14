import { createHash } from "node:crypto";
import * as z from "zod";
import { hashPattern } from "../circuit";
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

export async function livePackage(path: string) {
  if (path.length > 220 || !gnoPackagePath.test(path)) throw new Error("Invalid Gno package path.");
  const info = await query("vm/qpkgmeta_json", z.object({
    path: z.string(), status: z.string(), height: z.coerce.number().int().nonnegative().optional(),
  }), path);
  if (info.path !== path) throw new Error("The RPC returned a different package.");
  return { chainId: network().chainId, ...info };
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
