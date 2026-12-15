// Run through RUBRIC_TEST_TIMED_PANEL=1 bash scripts/test-quorum-stack.sh.
// Uses disposable dev accounts and the validator's actual block clock.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { testPanelCommitSeconds, transactionHash } from "../lib/circuit";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex } from "../lib/hash";
import { challengeHash } from "../lib/review";
import { parseBundle, verifyChainReference } from "../lib/proof";
import { chainTime, getPanel, getSettings, getTask, network, scope, walletFunds } from "../lib/server/chain";
import { keyAddress, runKey, verifierKey, type KeyNames } from "../lib/server/gnokey";
import { capture } from "../lib/server/receipts";
import { chainProof, proofReference } from "../lib/server/proof";
import { saveEvidence } from "../lib/server/storage";

const net = network();
assert.equal(process.env.RUBRIC_TEST_TIMED_PANEL, "1");
assert.equal(net.chainId, "dev");
assert.match(net.rpc, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!process.env.DATABASE_URL && !process.env.POSTGRES_URL);
const admin = verifierKey();
assert.ok(admin && admin.name === "quorum-ci" && admin.home.endsWith("/keyring"));
const config = await getSettings();
assert.equal(config.panelCommitSeconds, testPanelCommitSeconds);
assert.equal(config.admin, await keyAddress(admin));
assert.equal(net.realm, "gno.land/r/" + config.admin + "/proofcircuit/v25");
const password = process.env.RUBRIC_GNOKEY_PASSWORD + "\n";
const flags = ["-home", admin.home, "-insecure-password-stdin", "-chainid", "dev", "-remote", net.rpc,
  "-gas-wanted", "20000000", "-gas-fee", "25000ugnot"];
const id = randomBytes(16).toString("hex");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
async function account(name: string) {
  const key = { ...admin!, name: "panel-" + name };
  await runKey(key, ["add", "-home", key.home, "-insecure-password-stdin", "-nobackup", key.name], password + password);
  const address = await keyAddress(key);
  assert.ok(address);
  assert.match(await runKey(admin!, ["maketx", "send", ...flags, "-to", address,
    "-send", "50000000ugnot", admin!.name], password), /^OK!$/m);
  return { ...key, address };
}
async function call(key: KeyNames, method: string, args: string[], amount = 0) {
  const out = await runKey(key, ["maketx", "call", ...flags, "-pkgpath", net.realm, "-func", method,
    "-max-deposit", "6000000ugnot", ...(amount ? ["-send", amount + "ugnot"] : []),
    ...args.flatMap(a => ["-args", a]), key.name], password);
  assert.match(out, /^OK!$/m);
  const hash = transactionHash(out.match(/^TX HASH:\s+(\S+)/m)?.[1]);
  assert.ok(hash);
  if (method === "SetReviewer") return;
  const task = await getTask(id);
  assert.ok(task && await capture(task, hash));
  console.log("dev", method, hash, task.status);
}
const poster = await account("creator"), worker = await account("worker");
const reviewers = [await account("one"), await account("two"), await account("three")];
for (const reviewer of reviewers) await call(admin, "SetReviewer", [reviewer.address, "true"]);
const rubric = { title: "Check the release marker", clauses: ["Contains exact text: READY"] };
const submission = "Release marker: READY";
const proposal = { approved: true, criteria: rubric.clauses, marker: "READY" };
const reason = "Request panel review of the release marker.";
const proposedHash = hashVerdictHex(proposal);
const dispute = challengeHash(net.chainId, net.realm, id, proposedHash, reason);
const key = scope();
await saveEvidence(key, id, "rubric", hashRubricHex(rubric), rubric);
await saveEvidence(key, id, "submission", hashSubmissionHex(submission), submission);
await saveEvidence(key, id, "verdict", proposedHash, proposal);
await saveEvidence(key, id, "hold", dispute, reason);
await call(poster, "SealWithPanel", [id, hashRubricHex(rubric), String(Math.ceil(await chainTime()) + 3600),
  "100000", reviewers.map(r => r.address).join(","), "2"], 100000);
await call(worker, "SubmitWork", [id, hashSubmissionHex(submission)]);
await call(admin, "RecordVerdict", [id, hashSubmissionHex(submission), proposedHash, "true", "100"]);
await call(poster, "OpenDispute", [id, proposedHash, dispute]);
const panel = await getPanel(id);
assert.ok(panel && panel.commitSeconds === 300);
const votes = reviewers.slice(0, 2).map(reviewer => {
  const evidence = sha(submission + reviewer.address), nonce = randomBytes(16).toString("hex");
  const commitment = sha(["rubric-panel-v1", net.realm, id, proposedHash, dispute, reviewer.address,
    "true", evidence, nonce].join("|"));
  return { reviewer, commitment, args: [id, "true", evidence, nonce] };
});
for (const vote of votes) await call(vote.reviewer, "CommitPanelVote", [id, vote.commitment]);
async function verify(expected: number) {
  const bundle = parseBundle(await chainProof(id));
  assert.ok(bundle && bundle.receipts.length === expected);
  const check = verifyChainReference(bundle, await proofReference(id));
  assert.ok(check.verified, JSON.stringify(check));
}
await verify(6);
const before = (await walletFunds(worker.address)).balance;
const reveal = (index: number) => call(votes[index].reviewer, "RevealPanelVote", votes[index].args);
await assert.rejects(reveal(0));
assert.ok((await getPanel(id))?.members.every(m => !m.revealed));
console.log("PASS early reveal blocked. Waiting for dev chain cutoff", new Date(panel.commitUntil * 1000).toISOString());
const timeout = Date.now() + 360000;
while (await chainTime() < panel.commitUntil) {
  assert.ok(Date.now() < timeout, "Validator stopped advancing");
  await sleep(2000);
}
await reveal(0);
assert.equal((await getTask(id))?.status, "DISPUTED");
assert.equal((await walletFunds(worker.address)).balance, before);
await reveal(1);
const final = await getTask(id);
assert.ok(final?.method === "panel" && final.status === "SETTLED");
assert.equal((await walletFunds(worker.address)).balance - before, 98000);
await verify(9);
console.log("PASS dev five-minute panel, signed majority, 98000 ugnot worker credit and 9 authenticated events.");
