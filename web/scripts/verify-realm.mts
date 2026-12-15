import assert from "node:assert/strict";
import { addressPattern, legacyPanelCommitSeconds, testPanelCommitSeconds } from "../lib/circuit";
import { chainHead, getQuorumVerifier, getSettings, getStats, isReviewer, network, quorumVersion,
  realmStatus, workflowVersion } from "../lib/server/chain";
import { quorumPolicy } from "../lib/quorum";
import { isV25Realm, onyxAdmin, onyxOperator } from "../lib/realm-release";

const [stage, suppliedAdmin, verifier, fee, reviewer, ...roster] = process.argv.slice(2);
const net = network();
assert.ok(process.env.RUBRIC_RPC && process.env.RUBRIC_CHAIN_ID && net.realm, "Set chain ID, RPC and exact realm.");
const standardV25 = stage === "v25-paused" || stage === "v25-open";
assert.ok(standardV25 || ["bootstrap", "configured", "open"].includes(stage),
  "Use bootstrap, configured, open, v25-paused or v25-open.");
if (standardV25) {
  assert.ok(isV25Realm(net), "This check requires the exact Onyx V25 realm.");
  assert.equal(suppliedAdmin, undefined, "V25 standard checks use fixed operators. Omit role arguments.");
}
const admin = standardV25 ? onyxAdmin : suppliedAdmin;
assert.ok(addressPattern.test(admin), "Supply the deployer address.");
const base = "gno.land/r/" + admin + "/proofcircuit";
assert.ok(net.realm === base || (net.chainId !== "gnoland-1" && net.realm.startsWith(base + "/") &&
  /^v[1-9][0-9]*$/.test(net.realm.slice(base.length + 1))), "Wrong namespace or package.");
const head = await chainHead();
assert.equal(await realmStatus(), "active", "The package must be callable.");
const [config, stats, workflow, quorum] = await Promise.all([
  getSettings(), getStats(), workflowVersion(), quorumVersion(),
]);
assert.equal(config.admin, admin);
assert.equal(config.feeBps, 200);
assert.equal(config.grace, 604800);
assert.equal(config.challengeWindow, 86400);
if (net.chainId === "gnoland-1") {
  assert.equal(config.panelCommitSeconds ?? legacyPanelCommitSeconds, legacyPanelCommitSeconds);
} else if (net.chainId === "dev" || net.realm.endsWith("/v25")) {
  assert.equal(config.panelCommitSeconds, testPanelCommitSeconds);
}
assert.equal(config.paused, stage !== "open" && stage !== "v25-open");
assert.equal(workflow, "rubric-workflow-v1");
assert.equal(quorum, quorumPolicy);
if (standardV25) {
  assert.equal(config.verifier, onyxOperator);
  assert.equal(config.feeRecipient, onyxAdmin);
  assert.equal(config.maxBounty, 100_000);
} else if (stage === "bootstrap") {
  assert.equal(config.verifier, admin);
  assert.equal(config.feeRecipient, admin);
  assert.equal(config.maxBounty, 50_000_000);
  for (const value of Object.values(stats)) assert.equal(value, 0, "Unexpected activity before initialization.");
} else {
  const roles = [admin, verifier, fee, reviewer, ...roster];
  assert.ok(roles.every(address => addressPattern.test(address)) && new Set(roles).size === roles.length,
    "Supply distinct public role addresses.");
  assert.ok(roster.length === 0 || roster.length === 3, "Supply all three quorum verifier addresses or omit the roster.");
  assert.equal(config.verifier, verifier);
  assert.equal(config.feeRecipient, fee);
  assert.ok(await isReviewer(reviewer), "Reviewer is not active.");
  for (const member of roster) assert.equal((await getQuorumVerifier(member))?.active, true);
}
console.log(JSON.stringify({ stage, network: net.chainId, realm: net.realm, observedAt: head.height, config, stats, workflow, quorum,
  ...(standardV25 && { scope: "standard bounties only", reviewerPermissions: "not checked", quorumVerifierPermissions: "not checked" }),
}));
