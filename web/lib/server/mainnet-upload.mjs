// Read-only proof of the Rubric mainnet upload. No wallet or environment needed.
import { createHash } from "node:crypto";

import { chain, creator, realm, uploadHash, height, index } from "../mainnet-deployment.mjs";

function decoded(value) {
  if (typeof value !== "string" || !value) throw new Error("Missing RPC payload.");
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) throw new Error("Malformed RPC payload.");
  return bytes;
}

export async function verifyMainnet(request = fetch, hash = uploadHash) {
  async function rpc(path) {
    const response = await request("https://rpc.gno.land/" + path, {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Mainnet RPC returned HTTP ${response.status}.`);
    const { result, error } = await response.json();
    if (!result || error) throw new Error("Mainnet RPC query failed.");
    return result;
  }

  async function query(path, input) {
    const params = new URLSearchParams({
      path: JSON.stringify(path), data: "0x" + Buffer.from(input).toString("hex"),
    });
    const base = (await rpc("abci_query?" + params)).response?.ResponseBase;
    if (base?.Error !== null) throw new Error(`Mainnet query failed for ${path}.`);
    return JSON.parse(decoded(base.Data).toString("utf8"));
  }

  const [head, tx, { block }, results, meta] = await Promise.all([
    rpc("status"), rpc("tx?hash=0x" + hash), rpc("block?height=" + height),
    rpc("block_results?height=" + height), query("vm/qpkgmeta_json", realm),
  ]);
  const observedHeight = Number(head.sync_info?.latest_block_height);
  if (head.node_info?.network !== chain || head.sync_info?.catching_up !== false ||
      !Number.isSafeInteger(observedHeight) || observedHeight < height || block?.header?.chain_id !== chain)
    throw new Error("Expected a synced gnoland-1 node and mainnet block.");
  if (Number(block.header.height) !== height || Number(results.height) !== height ||
      Number(tx.height) !== height || tx.index !== index)
    throw new Error("Wrong upload block or transaction index.");

  const bytes = decoded(block.data?.txs?.[index]);
  if (createHash("sha256").update(bytes).digest("hex").toUpperCase() !== hash ||
      decoded(tx.hash).toString("hex").toUpperCase() !== hash || !bytes.equals(decoded(tx.tx)) ||
      !bytes.includes("/vm.m_addpkg") || !bytes.includes(realm))
    throw new Error("Mainnet package transaction does not match the pinned receipt.");
  for (const receipt of [tx.tx_result, results.results?.deliver_tx?.[index]]) {
    const base = receipt?.ResponseBase;
    if (base?.Error !== null || !base.Log?.startsWith("msg:0,success:true,"))
      throw new Error("Mainnet transaction success was not confirmed.");
  }
  if (meta?.path !== realm || meta.creator !== creator || Number(meta.height) !== height ||
      meta.max_deposit !== "10500000ugnot")
    throw new Error("Mainnet package metadata differs from the expected upload.");

  const report = { chain, observedHeight, realm, creator,
    upload: { verified: true, hash, height, index, time: block.header.time, maxDeposit: meta.max_deposit } };
  if ((meta.status === "inert" && typeof meta.pending === "boolean") || meta.status === "rejected") {
    return { ...report, activation: meta.status === "inert" && meta.pending ? "pending" : "rejected",
      reason: meta.reason, callable: false, paused: null };
  }
  if (meta.status !== "live" || meta.pending === true) throw new Error("Unknown mainnet activation state.");
  const config = await query("vm/qrender", realm + ":config");
  if (config?.admin !== creator || config.feeBps !== 200 || config.grace !== 604800 ||
      config.challengeWindow !== 86400 || config.panelCommitSeconds !== 43200 ||
      typeof config.paused !== "boolean" || !Number.isSafeInteger(config.maxBounty) || config.maxBounty <= 0 ||
      ![config.verifier, config.feeRecipient].every(a => typeof a === "string" && /^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(a)))
    throw new Error("Mainnet realm config did not match the release.");
  return { ...report, activation: "live", callable: true, paused: config.paused, config };
}
