// Optional live audit. All requests are GETs to fixed origins, never URLs in a certificate.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { onyxOperations, onyxProofs, type OnyxProof, type OnyxReceipt } from "../lib/onyx-proofs";
import { onyxV24PanelId, onyxV24Realm } from "../lib/onyx-v24";
import { chainHead, getPanel, getSettings, getTask } from "../lib/server/chain";
import { confirmReceipts } from "../lib/server/receipts";
import { onyxV25Realm, parseBundle, transfers, verifyChainReference } from "../lib/proof";
import { onyxV25PanelId, panelArchive } from "../lib/onyx-v25-panel";
import { addPackageCreator } from "../lib/server/gno-evidence";
import { onyxRPC } from "../lib/server/rpc";
import { auditWorkflow, refreshWorkflows } from "./onyx-workflows.mjs";

const origin = "https://rubric-protocol-gnoland.vercel.app";
const realms = { V1: onyxV24Realm.replace(/\/v24$/, ""), V24: onyxV24Realm };
const escrow = { V1: "g1xkutlm74hzt2rjyze6s45rk0svt42j6vrjxf4y", V24: "g1ggyghz4a858lmrjr30m7227z98wu6djxmxd7wl" };
const admin = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";
const reviewer = "g1e08ljwf8t6xyxckwwrq5ayuuh3qf7a4psvywls";
const verifier = "g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j";
const creator = "g17ajc5qraatgfguhwspelnj06keczwl8tnfa2ac";

async function get(url: string) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, url + " returned HTTP " + response.status);
  return response.json();
}

type Event = { "@type": string; type?: string; pkg_path?: string; attrs?: { key: string; value: string }[] };
async function transaction({ hash, height }: OnyxReceipt) {
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(height) && height > 0);
  const [{ result: tx }, { result: { block } }] = await Promise.all([
    get(onyxRPC + "/tx?hash=0x" + hash), get(onyxRPC + "/block?height=" + height),
  ]);
  assert.equal(block.header.chain_id, "onyx-1");
  assert.equal(Number(block.header.height), height);
  assert.equal(Number(tx.height), height);
  assert.ok(Number.isSafeInteger(tx.index) && tx.index >= 0);
  assert.equal(block.data.txs[tx.index], tx.tx);
  const bytes = Buffer.from(tx.tx, "base64");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
  assert.equal(Buffer.from(tx.hash, "base64").toString("hex"), hash);
  const base = tx.tx_result.ResponseBase;
  assert.equal(base.Error, null);
  assert.match(base.Log, /success:true/);
  const events: Event[] = base.Events ?? [];
  return { bytes, events, time: Date.parse(block.header.time),
    payments: events.filter(e => e["@type"] === "/bank.TransferEvent") };
}

// Reconstruct the exact length-delimited Amino message, excluding fees and signatures.
// These single-call and bank messages only require one- or two-byte lengths.
function field(tag: number, value: string | Buffer) {
  const data = Buffer.from(value);
  const n = data.length;
  assert.ok(n < 16384);
  const size = n < 128 ? [n] : [(n & 127) | 128, n >> 7];
  return Buffer.concat([Buffer.from([tag * 8 + 2, ...size]), data]);
}

function message(bytes: Buffer, type: string, ...fields: Buffer[]) {
  const expected = field(1, Buffer.concat([field(1, type), field(2, Buffer.concat(fields))]));
  assert.ok(bytes.subarray(0, expected.length).equals(expected), "Unexpected transaction message");
  assert.equal(bytes[expected.length], 0x12, "Expected the fee after one message");
}

function call(bytes: Buffer, realm: string, signer: string, method: string, args: string[], amount = 0, maxDeposit = 5_000_000) {
  message(bytes, "/vm.m_call", field(1, signer), ...(amount ? [field(2, amount + "ugnot")] : []),
    field(3, maxDeposit + "ugnot"), field(4, realm), field(5, method), ...args.map(arg => field(6, arg)));
}

// Check the actual admin calls, not just the final state. All three messages
// used a smaller storage limit than the earlier V24 deployment transactions.
async function verifyRelease() {
  const changes = [
    { realm: onyxV25Realm, method: "SetOperators", args: [verifier, admin],
      height: 1879658, hash: "75f861e78bf52ecb62d82d92d91d2b139802abd14b977fbdaaf451144dd6d86d" },
    { realm: onyxV25Realm, method: "SetLimits", args: ["100000", "false"],
      height: 1879766, hash: "7bda9a91904c05aaa6ff68347e85a82af2f28bdda237654eeb3a18fe3937c544" },
    { realm: onyxV24Realm, method: "SetLimits", args: ["100000", "true"],
      height: 1879796, hash: "088ae1c73af9ce5645df684d3048e1059addc39f8ec3ec5ab3e510ff984c11c7" },
  ];
  for (const change of changes) {
    const { bytes, payments } = await transaction(change);
    call(bytes, change.realm, admin, change.method, change.args, 0, 100_000);
    assert.deepEqual(payments, []);
    console.log("PASS", change.height, change.realm, change.method, change.args, change.hash);
  }
}

function payment(from: string, to: string, amount: number) {
  return { "@type": "/bank.TransferEvent", from, to, coins: amount + "ugnot" };
}

async function certificate(record: OnyxProof) {
  const { version, id, amount, feeBps, status, method } = record;
  const url = origin + (version === "V24" ? "/api/v24" : "/api") + "/proof?id=" + id;
  const [{ proof }, { reference }] = await Promise.all([get(url), get(url + "&verify=1")]);
  const bundle = parseBundle(proof);
  assert.ok(bundle && verifyChainReference(bundle, reference).verified, "Invalid certificate " + id);
  const { network, task, receipts } = bundle;
  assert.equal(network.chainId, "onyx-1");
  assert.equal(network.realm, realms[version]);
  assert.equal(bundle.feeBps, feeBps);
  assert.deepEqual([task.id, task.amount, task.status, task.method], [id, amount, status, method]);
  if (record.workflow) {
    const verified = await auditWorkflow(bundle, record.receipts, transaction, record.workflow.projectId);
    assert.deepEqual(verified, record);
    console.log("PASS", version, id, status, record.workflow.route, transfers(bundle), "ugnot");
    return;
  }
  assert.equal(task.signer, method === "human" ? reviewer : verifier);
  if (id === "c71da121c4964185aec5e8afa42cea84") {
    const { submission, assessment, hold, verdict } = bundle.evidence;
    assert.equal(submission, "SHA-256 655b1787aaa7a9b571d405c52b4d651cba2c856b5b62d459970ecc077e1ca28b");
    assert.match(String(hold), /Criterion 1 requires visual inspection/);
    assert.partialDeepStrictEqual(assessment, { model: "input-validation", outcome: "needs_manual_review" });
    assert.partialDeepStrictEqual(verdict, { model: "human:" + reviewer, approved: true });
  }
  assert.deepEqual(receipts.map(({ hash, height, method }) => ({ hash, height, method })), record.receipts);
  const { fee, payout, refund } = transfers(bundle);
  const account = escrow[version];
  const calls = {
    Seal: { signer: task.poster, args: [id, task.rubricHash, String(task.deadline), String(amount)],
      attrs: { id, rubric: task.rubricHash }, payments: [payment(task.poster, account, amount)] },
    SubmitWork: { signer: task.worker, args: [id, task.submissionHash],
      attrs: { id, submission: task.submissionHash }, payments: [] },
    RecordHold: { signer: verifier, args: [id, task.submissionHash, task.holdHash],
      attrs: { id, reason: task.holdHash, signer: verifier }, payments: [] },
    RecordVerdict: { signer: task.signer, args: [id, task.submissionHash, task.verdictHash, String(status === "SETTLED"), String(task.confidence)],
      attrs: { id, reasoning: task.verdictHash, outcome: status }, payments: refund ? [payment(account, task.poster, refund)] :
        [payment(account, task.worker, payout), payment(account, admin, fee)] },
  };
  for (const receipt of receipts) {
    const expected = calls[receipt.method as keyof typeof calls];
    assert.ok(expected && receipt.task === id);
    const { bytes, time, payments, events } = await transaction(receipt);
    assert.equal(receipt.time, time);
    assert.equal(receipt.signer, receipt.method === "RecordHold" ? verifier : "");
    assert.equal(receipt.commitment, expected.args[receipt.method.startsWith("Record") ? 2 : 1]);
    call(bytes, network.realm, expected.signer, receipt.method, expected.args, receipt.method === "Seal" ? amount : 0);
    assert.deepEqual(payments, expected.payments);
    const records = events.filter(e => e["@type"] === "/tm.Event");
    assert.equal(records.length, 1);
    assert.equal(records[0].pkg_path, network.realm);
    assert.equal(records[0].type, receipt.method);
    assert.deepEqual(records[0].attrs, Object.entries(expected.attrs).map(([key, value]) => ({ key, value })));
  }
  console.log("PASS", version, id, status, method, { payout, refund, fee }, "ugnot");
}

type Check = (tx: Awaited<ReturnType<typeof transaction>>) => void;
function deployment(realm: string): Check {
  return ({ bytes, events }) => {
    assert.equal(addPackageCreator(bytes, realm), admin);
    assert.deepEqual(events, []);
  };
}

// Configuration changes emit a storage event only when more space is reserved.
function configure(method: string, args: string[], added: number): Check {
  return ({ bytes, events }) => {
    call(bytes, realms.V24, admin, method, args);
    assert.deepEqual(events, added ? [{ "@type": "/tm.StorageDepositEvent", pkg_path: realms.V24,
      bytes_delta: String(added), fee_delta: added * 100 + "ugnot" }] : []);
  };
}

function bank(from: string, to: string, amount: number): Check {
  return ({ bytes, events }) => {
    message(bytes, "/bank.MsgSend", field(1, from), field(2, to), field(3, amount + "ugnot"));
    assert.deepEqual(events, [payment(from, to, amount)]);
  };
}

const operations = new Map<number, Check>([
  [1801428, deployment(realms.V1)],
  [1858612, deployment(realms.V24)],
  [1858702, configure("SetOperators", [verifier, admin], 16)],
  [1858786, configure("SetLimits", ["100000", "false"], 10)],
  [1858897, bank(admin, creator, 300000)],
  [1859513, bank(admin, reviewer, 5020000)],
  [1859534, configure("SetReviewer", [reviewer, "true"], 165)],
  [1859560, configure("SetReviewer", [reviewer, "false"], 0)],
  [1859565, bank(reviewer, admin, 4838601)],
  [1860704, bank(admin, creator, 350000)],
  [1861023, bank(admin, reviewer, 5020000)],
  [1861032, configure("SetReviewer", [reviewer, "true"], 0)],
  [1861052, configure("SetReviewer", [reviewer, "false"], 0)],
  [1861128, bank(reviewer, admin, 4989907)],
  [1869773, bank(admin, creator, 500000)],
  [1869871, bank(admin, creator, 500000)],
]);

// Verify the timed run separately from the archive of terminal certificates.
// The service supplies lookup hints. Reconstruct events directly from Onyx.
async function verifyTimedPanel(v25: boolean) {
  const realm = v25 ? onyxV25Realm : onyxV24Realm;
  const bank = v25 ? "g1s9t6lw84narcka5rkj0hxaxgymrx0uvvg3c8mq" : escrow.V24;
  Object.assign(process.env, { RUBRIC_CHAIN_ID: "onyx-1", RUBRIC_REALM: realm, RUBRIC_RPC: onyxRPC });
  const id = v25 ? onyxV25PanelId : onyxV24PanelId;
  const bundle = v25
    ? panelArchive(JSON.parse(await readFile(new URL("../public/proofs/onyx-v25-panel.json", import.meta.url), "utf8")))?.bundle
    : parseBundle((await get(origin + "/api/v24/proof?id=" + id)).proof);
  const [task, panel, { feeBps }, head] = await Promise.all([getTask(id), getPanel(id), getSettings(), chainHead()]);
  assert.ok(bundle && panel && task && task.id === id && task.amount === 100000);
  assert.equal(panel.quorum, 2);
  assert.equal(panel.members.length, 3);
  if (v25) assert.equal(panel.commitSeconds, 300);
  if (v25 || process.argv.includes("--require-settled") || task.status === "SETTLED") {
    assert.equal(task.status, "SETTLED");
    assert.equal(task.method, "panel");
    assert.equal(panel.members.filter(member => member.revealed).length, 2);
    assert.equal(bundle.receipts.length, 9);
    assert.equal(new Set(bundle.receipts.map(receipt => receipt.hash)).size, 8);
  }
  const hashes = [...new Set(bundle.receipts.map(r => r.hash))];
  const confirmed = [];
  for (const hash of hashes) {
    const events = await confirmReceipts(task, hash, null, null, feeBps, panel);
    assert.ok(events.length > 0, "No matching event for " + hash);
    const { payments, time } = await transaction(events[0]);
    assert.ok(events.every(event => event.time === time && event.height <= head.height));
    if (events.some(r => r.method === "Seal"))
      assert.deepEqual(payments, [payment(task.poster, bank, task.amount)]);
    if (task.status === "SETTLED" && events.some(r => r.method === "RecordVerdict")) {
      assert.ok(events.some(r => r.method === "RevealPanelVote"), "Payout must be in the deciding reveal");
      // The archived V25 payout predates the change of operators.
      const recipient = v25 ? "g18dn9ycx5jkexv578uk0hasnnm592f0hdgql5ga" : admin;
      assert.deepEqual(payments, [payment(bank, task.worker, 98000),
        payment(bank, recipient, 2000)]);
    } else if (events.some(r => r.method === "RevealPanelVote")) {
      assert.deepEqual(payments, [], "A non-deciding reveal cannot release funds");
    }
    confirmed.push(...events);
    console.log("PASS", events[0].height, events.map(r => r.method).join(" + "), hash);
  }
  const checks = verifyChainReference(bundle, {
    chainId: "onyx-1", realm, block: head.height, task, panel, feeBps, receipts: confirmed,
  });
  assert.ok(checks.verified, JSON.stringify(checks));
  assert.ok(panel.members.filter(m => m.committed).length >= 2);
  if (task.status === "DISPUTED") {
    assert.equal(checks.transfersMatch, undefined);
    console.log("DISPUTED", panel.members.filter(m => m.revealed).length, "revealed. No settlement yet.");
  } else {
    assert.equal(checks.transfersMatch, true);
    console.log(task.status, task.method, transfers(bundle), "ugnot");
  }
}

if (process.argv.includes("--release")) {
  await verifyRelease();
} else if (process.argv.includes("--panel") || process.argv.includes("--panel-v25")) {
  await verifyTimedPanel(process.argv.includes("--panel-v25"));
} else if (process.argv.includes("--refresh-workflows")) {
  await refreshWorkflows(transaction);
} else {
  await verifyArchive();
}

async function verifyArchive() {
  assert.equal(onyxProofs.filter(p => !p.workflow).length, 5);
  assert.equal(new Set(onyxProofs.map(record => record.id)).size, onyxProofs.length);
  assert.equal(onyxOperations.length, operations.size);
  assert.deepEqual(new Set(onyxOperations.map(op => op.height)), new Set(operations.keys()));
  for (const record of onyxProofs) await certificate(record);
  for (const operation of onyxOperations) {
    operations.get(operation.height)!(await transaction(operation));
    console.log("PASS", operation.height, operation.method);
  }
  console.log(`Verified ${onyxProofs.length} certificates and ${operations.size} supporting transactions on onyx-1.`);
}
