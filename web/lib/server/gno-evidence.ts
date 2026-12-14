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
  chainId: string, path: string, event: string, tx: string, read = rpcRead,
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
    return record["@type"] === "/tm.Event" && record.type === event && record.pkg_path === path;
  });
  return matched ? { chainId, path, event, tx, height } : null;
}

export async function livePackage(path: string) {
  if (path.length > 220 || !gnoPackagePath.test(path)) throw new Error("Invalid Gno package path.");
  const info = await query("vm/qpkgmeta_json", z.object({
    path: z.string(), status: z.string(), height: z.coerce.number().int().positive().optional(),
  }), path);
  if (info.path !== path) throw new Error("The RPC returned a different package.");
  return { chainId: network().chainId, ...info };
}
