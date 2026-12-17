// Read-only check for the first standard bounty on the deployed Rubric mainnet realm.
// Uses the existing web install for public Bech32 validation. No wallet or env files.
import { createRequire } from "node:module";
import { chain, creator, enablement, realm } from "../web/lib/mainnet-deployment.mjs";
import { verifyMainnet } from "../web/lib/server/mainnet-upload.mjs";

const { bech32 } = createRequire(new URL("../web/package.json", import.meta.url))("@scure/base");
const usage = "node scripts/mainnet-readiness.mjs [verifier feeRecipient reviewer capUgnot]";
const validAddress = value => typeof value === "string" && /^g1[a-z0-9]{38}$/.test(value) &&
  bech32.decodeUnsafe(value)?.words.length === 32;

function expectedRoles(args) {
  if (!args.length) return null; // Inventory only. Never infer approval from the chain.
  const [verifier, feeRecipient, reviewer, cap] = args;
  if (args.length !== 4 || ![verifier, feeRecipient, reviewer].every(validAddress) ||
      !/^[1-9]\d{0,9}$/.test(cap) || Number(cap) > 1_000_000_000)
    throw new Error("Expected three public Gno addresses and an integer cap in ugnot. Use " + usage);
  if (new Set([creator, verifier, feeRecipient, reviewer]).size !== 4)
    throw new Error("Admin, verifier, fee recipient and reviewer must be distinct.");
  return { verifier, feeRecipient, reviewer, maxBounty: Number(cap) };
}

function balance(coins) {
  if (typeof coins !== "string" || (coins && !/^\d+[a-z][a-z0-9]*(?:,\d+[a-z][a-z0-9]*)*$/.test(coins)))
    throw new Error("Invalid mainnet balance.");
  const values = coins.split(",").filter(c => /^\d+ugnot$/.test(c));
  if (values.length > 1) throw new Error("Duplicate ugnot balance.");
  return values.length ? BigInt(values[0].slice(0, -5)) : 0n;
}

export async function inspectMainnet(args, request = fetch, verify = verifyMainnet) {
  const expected = expectedRoles(args);
  const proof = await verify(request);
  const { config, observedHeight } = proof;
  if (proof.chain !== chain || proof.realm !== realm || proof.upload?.verified !== true ||
      proof.activation !== "live" || proof.callable !== true || proof.enablement?.verified !== true ||
      !Number.isSafeInteger(observedHeight) || observedHeight < enablement.height || config?.admin !== creator ||
      !validAddress(config.verifier) || !validAddress(config.feeRecipient))
    throw new Error("The live mainnet deployment and its operator addresses could not be established.");

  // Bind role reads and balances to the same verified block, even across new blocks.
  async function query(path, input) {
    const params = new URLSearchParams({ path: JSON.stringify(path), height: String(observedHeight) });
    if (input) params.set("data", "0x" + Buffer.from(input).toString("hex"));
    const response = await request("https://rpc.gno.land/abci_query?" + params, {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Mainnet RPC unavailable.");
    const body = await response.json();
    const base = body?.result?.response?.ResponseBase;
    if (body?.error || base?.Error !== null || typeof base.Data !== "string" || !base.Data)
      throw new Error("Mainnet RPC returned no usable data.");
    const bytes = Buffer.from(base.Data, "base64");
    if (bytes.toString("base64") !== base.Data) throw new Error("Malformed mainnet RPC payload.");
    return JSON.parse(bytes.toString("utf8"));
  }
  const render = key => query("vm/qrender", realm + ":" + key);
  const funds = wallet => query("bank/balances/" + wallet).then(balance);
  const [snapshot, stats, workflow, quorum, gas, verifierFunds, reviewerFunds, reviewerActive] = await Promise.all([
    render("config"), render("stats"), render("workflow-version"), render("quorum-version"),
    query("auth/gasprice"), funds(config.verifier),
    expected && funds(expected.reviewer), expected && render("reviewer/" + expected.reviewer),
  ]);
  if (Object.keys(config).some(key => config[key] !== snapshot?.[key]) ||
      workflow !== "rubric-workflow-v1" || quorum !== "rubric-quorum-v1" ||
      (expected && typeof reviewerActive !== "boolean"))
    throw new Error("Mainnet settings changed during the check or the realm returned an unexpected interface.");
  const totals = ["open", "submitted", "held", "proposed", "disputed", "locked", "settled", "refunded", "paid", "fees", "returned"];
  if (!totals.every(k => Number.isSafeInteger(stats?.[k]) && stats[k] >= 0))
    throw new Error("Incomplete or unsafe escrow totals.");
  if (typeof gas?.gas !== "string" || !/^[1-9]\d*$/.test(gas.gas) ||
      typeof gas.price !== "string" || !/^\d+ugnot$/.test(gas.price))
    throw new Error("Invalid mainnet gas price.");

  // Budget a single signer call using the web client limits, not an actual charge.
  const gasUnits = BigInt(gas.gas);
  const gasFloor = (12_000_000n * balance(gas.price) + gasUnits - 1n) / gasUnits;
  const reserve = 5_000_000n + (gasFloor > 20_000n ? gasFloor : 20_000n);
  const blockers = [];
  if (config.paused) blockers.push("New escrow deposits are paused.");
  if (new Set([creator, config.verifier, config.feeRecipient]).size !== 3)
    blockers.push("The deployed admin, verifier and fee recipient share one or more addresses.");
  if (!expected) blockers.push("Supply the approved verifier, fee recipient, reviewer and cap for a launch check.");
  else {
    if (expected.verifier !== config.verifier) blockers.push("Verifier differs from the approved address.");
    if (expected.feeRecipient !== config.feeRecipient) blockers.push("Fee recipient differs from the approved address.");
    if (expected.maxBounty !== config.maxBounty) blockers.push("Bounty cap differs from the approved limit.");
    if (!reviewerActive) blockers.push("The proposed reviewer is not enabled on this realm.");
    if (reviewerFunds < reserve) blockers.push("Reviewer balance is below the single-call reserve.");
  }
  if (verifierFunds < reserve) blockers.push("Verifier balance is below the single-call reserve.");
  if (gasFloor > 20_000n) blockers.push("The live gas floor exceeds the verifier fee budget.");
  if (["held", "disputed", "proposed", "submitted", "open", "locked"].some(key => stats[key]))
    blockers.push("Review unresolved escrow before launch or operator changes.");

  return {
    chain, realm, observedHeight, scope: "Standard escrow launch only", config, expected, reviewerActive, stats,
    reservesUgnot: { singleCall: String(reserve), verifier: String(verifierFunds), reviewer: reviewerFunds?.toString() ?? null },
    onChainChecksPassed: blockers.length === 0, blockers,
    unverified: ["Independent key custody and reviewer conflicts for each task", "Panel and quorum rosters",
      "Hosted signing, evidence recovery and end-to-end mainnet payouts"],
  };
}

if (import.meta.main) {
  try {
    const report = await inspectMainnet(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if (!report.onChainChecksPassed) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
