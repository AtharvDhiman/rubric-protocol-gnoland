const chain = process.argv[8] ?? "gnoland-1";
const rpc = chain === "onyx-1" ? "https://rpc.onyx.testnets.gno.land" : "https://rpc.gno.land";
// Size billed at Onyx V25 activation (block 1,871,967), including persisted
// state. This is a reference for the staged package, not a live simulation.
const referenceStorageBytes = 102_198n;

async function rpcResult(endpoint) {
  const response = await fetch(`${rpc}/${endpoint}`, {
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Public RPC returned HTTP ${response.status}.`);
  const { result, error } = await response.json();
  if (error || !result) throw new Error("Public RPC did not return a result.");
  return result;
}

async function query(path, input) {
  const params = new URLSearchParams({ path: JSON.stringify(path) });
  if (input) params.set("data", "0x" + Buffer.from(input).toString("hex"));
  const { response } = await rpcResult(`abci_query?${params}`);
  const envelope = response?.ResponseBase ?? response;
  const payload = envelope?.Data ?? envelope?.data;
  if (envelope?.Error || envelope?.error || Number(envelope?.code ?? 0) !== 0 || typeof payload !== "string") {
    throw new Error(`Public query ${path} did not return data.`);
  }
  return JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
}

async function main() {
  const [address, realm, wanted, fee, deposit, mode] = process.argv.slice(2);
  if (!/^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(address ?? "") ||
      !["onyx-1", "gnoland-1"].includes(chain) ||
      (realm !== `gno.land/r/${address}/proofcircuit` &&
       !(chain === "onyx-1" && realm?.startsWith(`gno.land/r/${address}/proofcircuit/`) &&
         /^v([2-9]|[1-9][0-9]{1,3})$/.test(realm.split("/").slice(4).join("/")))) ||
      ![wanted, fee, deposit].every((value) => /^[1-9]\d*$/.test(value ?? "")) ||
      !["--check", "--simulate", "--broadcast"].includes(mode)) {
    throw new Error("Invalid public deployment parameters.");
  }

  const head = await rpcResult("status");
  if (head.node_info?.network !== chain || !/^[1-9]\d*$/.test(head.sync_info?.latest_block_height ?? "") || head.sync_info?.catching_up !== false) {
    throw new Error("The RPC did not verify a synced Gno.land public node.");
  }
  const [metadata, coins, gasPrice, storagePrice] = await Promise.all([
    query("vm/qpkgmeta_json", realm),
    query(`bank/balances/${address}`),
    query("auth/gasprice"),
    chain === "gnoland-1" ? query("params/vm:p:storage_price") : undefined,
  ]);
  if (metadata?.path !== realm || typeof metadata.status !== "string" || typeof coins !== "string" ||
      !/^[1-9]\d*$/.test(gasPrice?.gas ?? "") || !/^\d+ugnot$/.test(gasPrice?.price ?? "")) {
    throw new Error("Public returned unrecognized deployment metadata.");
  }

  const balance = BigInt(/(?:^|,)(\d+)ugnot(?:,|$)/.exec(coins)?.[1] ?? "0");
  const gasUnits = BigInt(gasPrice.gas);
  const minimumFee = (BigInt(wanted) * BigInt(gasPrice.price.slice(0, -5)) + gasUnits - 1n) / gasUnits;
  const requiredFunds = BigInt(fee) + BigInt(deposit);
  const blockers = [];
  if (chain === "gnoland-1") {
    if (typeof storagePrice !== "string" || !/^[1-9]\d*ugnot$/.test(storagePrice)) {
      throw new Error("Invalid mainnet storage price. Cannot estimate activation cost.");
    }
    const referenceDeposit = referenceStorageBytes * BigInt(storagePrice.slice(0, -5));
    console.log(`V25 storage estimate: ${referenceStorageBytes} bytes at ${storagePrice}/byte = ${referenceDeposit} ugnot.`);
    if (BigInt(deposit) < referenceDeposit) {
      blockers.push("Storage cap is below the estimated activation deposit. Review package size and price before signing.");
    }
  }
  if (metadata.status !== "absent") blockers.push("A package already occupies this path. Review its status before retrying.");
  if (BigInt(fee) < minimumFee) blockers.push(`The live gas floor exceeds the configured fee. Minimum: ${minimumFee} ugnot.`);
  if (balance < requiredFunds) blockers.push(`Deployment budget: ${requiredFunds} ugnot. Shortfall: ${requiredFunds - balance} ugnot.`);

  console.log(`${chain} block: ${head.sync_info.latest_block_height}`);
  console.log(`Realm: ${realm} (${metadata.status})`);
  console.log(`Wallet: ${address} · ${balance} ugnot available`);
  console.log(`Gas fee: ${fee} ugnot · storage deposit cap: ${deposit} ugnot`);
  for (const blocker of blockers) console.log(blocker);
  if (mode === "--check") {
    console.log(blockers.length ? "Preflight complete. Deployment is currently blocked." : "Network checks passed. Verify the local key before simulation.");
  }
  if (blockers.length) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
