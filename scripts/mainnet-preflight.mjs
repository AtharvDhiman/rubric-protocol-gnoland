const rpc = "https://rpc.gno.land";

async function rpcResult(endpoint) {
  const response = await fetch(`${rpc}/${endpoint}`, {
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Mainnet RPC returned HTTP ${response.status}.`);
  const { result, error } = await response.json();
  if (error || !result) throw new Error("Mainnet RPC did not return a result.");
  return result;
}

async function query(path, input) {
  const params = new URLSearchParams({ path: JSON.stringify(path) });
  if (input) params.set("data", "0x" + Buffer.from(input).toString("hex"));
  const { response } = await rpcResult(`abci_query?${params}`);
  const envelope = response?.ResponseBase ?? response;
  const payload = envelope?.Data ?? envelope?.data;
  if (envelope?.Error || envelope?.error || Number(envelope?.code ?? 0) !== 0 || typeof payload !== "string") {
    throw new Error(`Mainnet query ${path} did not return data.`);
  }
  return JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
}

async function main() {
  const [address, realm, wanted, fee, deposit, mode] = process.argv.slice(2);
  if (!/^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(address ?? "") ||
      realm !== `gno.land/r/${address}/proofcircuit` ||
      ![wanted, fee, deposit].every((value) => /^[1-9]\d*$/.test(value ?? "")) ||
      !["--check", "--simulate", "--broadcast"].includes(mode)) {
    throw new Error("Invalid mainnet deployment parameters.");
  }

  const head = await rpcResult("status");
  if (head.node_info?.network !== "gnoland-1" || head.sync_info?.catching_up !== false) {
    throw new Error("The RPC did not verify a synced Gno.land mainnet node.");
  }
  const [metadata, coins, gasPrice] = await Promise.all([
    query("vm/qpkgmeta_json", realm),
    query(`bank/balances/${address}`),
    query("auth/gasprice"),
  ]);
  if (metadata?.path !== realm || typeof metadata.status !== "string" || typeof coins !== "string" ||
      !/^[1-9]\d*$/.test(gasPrice?.gas ?? "") || !/^\d+ugnot$/.test(gasPrice?.price ?? "")) {
    throw new Error("Mainnet returned unrecognized deployment metadata.");
  }

  const balance = BigInt(/(?:^|,)(\d+)ugnot(?:,|$)/.exec(coins)?.[1] ?? "0");
  const gasUnits = BigInt(gasPrice.gas);
  const minimumFee = (BigInt(wanted) * BigInt(gasPrice.price.slice(0, -5)) + gasUnits - 1n) / gasUnits;
  const requiredFunds = BigInt(fee) + BigInt(deposit);
  const blockers = [];
  if (metadata.status !== "absent") blockers.push("A package already occupies this path. Review its status before retrying.");
  if (BigInt(fee) < minimumFee) blockers.push(`The live gas floor exceeds the configured fee. Minimum: ${minimumFee} ugnot.`);
  if (balance < requiredFunds) blockers.push(`Available funds are below the deployment budget of ${requiredFunds} ugnot.`);

  console.log(`Mainnet block: ${head.sync_info.latest_block_height}`);
  console.log(`Realm: ${realm} (${metadata.status})`);
  console.log(`Wallet: ${address} · ${balance} ugnot available`);
  console.log(`Gas fee: ${fee} ugnot · storage deposit cap: ${deposit} ugnot`);
  for (const blocker of blockers) console.log(blocker);
  if (mode === "--check") {
    console.log(blockers.length ? "Preflight complete. Deployment is currently blocked." : "Read-only preflight passed. Run --simulate next.");
  } else if (blockers.length) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
