// Read-only. Run: node scripts/verify-mainnet-payout.mjs
// A zero exit requires a completed standard AI settlement with both its evidence
// and the bank transfers checked. No wallets, local secrets or signing libraries.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const id = process.argv[2] ?? "702d950439034efc8ab51faa09479b03";
const site = "https://rubric-protocol-gnoland.vercel.app";
const rpc = "https://rpc.gno.land";
const chain = "gnoland-1";
const admin = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";
const verifier = "g1rdvw746w437z4lqgxxykgpgfnjdae9wsc2wugq";
const realm = "gno.land/r/" + admin + "/proofcircuit";
const address = /^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/;
const sha = input => createHash("sha256").update(input).digest("hex");
const normalize = text => text.normalize("NFC").replace(/\r\n?/g, "\n").trim();
const compact = text => normalize(text).replace(/\s+/g, " ");
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}
function base64(data) {
  assert(typeof data === "string" && data.length > 0);
  const bytes = Buffer.from(data, "base64");
  assert.equal(bytes.toString("base64"), data);
  return bytes;
}
async function get(url) {
  const response = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(25000) });
  assert.equal(response.status, 200, "HTTP " + response.status + " from " + url);
  return response.json();
}
async function read(path) {
  const payload = await get(rpc + "/" + path);
  assert(!payload.error && payload.result, "RPC failure reading " + path);
  return payload.result;
}
async function query(path, input, height) {
  const params = new URLSearchParams({
    path: JSON.stringify(path), data: "0x" + Buffer.from(input).toString("hex"), height: String(height),
  });
  const { response } = await read("abci_query?" + params);
  assert.equal(response.ResponseBase.Error, null, "RPC rejected the query for " + input);
  return JSON.parse(base64(response.ResponseBase.Data).toString());
}
function coins(value) {
  assert.match(value, /^-?\d+ugnot$/);
  const n = Number(value.slice(0, -5));
  assert(Number.isSafeInteger(n));
  return n;
}

// Read length-delimited fields of a Gno Amino transaction. Validate the actual
// signed caller, amount, storage ceiling and each argument, not just the event.
function fields(bytes, wanted) {
  let at = 0;
  const values = [];
  function integer() {
    let n = 0;
    for (let i = 0; at < bytes.length && i < 10; i++) {
      const digit = bytes[at++];
      n += (digit & 127) * 2 ** (7 * i);
      if (digit < 128) return n;
    }
    throw Error("Truncated transaction");
  }
  while (at < bytes.length) {
    const key = integer();
    assert(Number.isSafeInteger(key) && key >= 8);
    switch (key % 8) {
      case 0: integer(); break;
      case 1: at += 8; break;
      case 2: {
        const len = integer();
        assert(Number.isSafeInteger(len) && len <= bytes.length - at);
        if (Math.floor(key / 8) === wanted) values.push(bytes.subarray(at, at + len));
        at += len;
        break;
      }
      case 5: at += 4; break;
      default: throw Error("Unsupported wire format");
    }
    assert(at <= bytes.length);
  }
  return values;
}
function one(bytes, tag) {
  const items = fields(bytes, tag);
  assert.equal(items.length, 1, "Expected exactly one field " + tag);
  return items[0];
}
async function audit(receipt, expected) {
  const { method, hash, height } = receipt;
  assert.equal(receipt.task, id);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(height) && height >= 2340721);
  const [tx, { block }, results] = await Promise.all([
    read("tx?hash=0x" + hash), read("block?height=" + height), read("block_results?height=" + height),
  ]);
  assert.equal(block.header.chain_id, chain);
  for (const h of [tx.height, block.header.height, results.height]) assert.equal(Number(h), height);
  assert.equal(receipt.time, Date.parse(block.header.time));
  assert(Number.isSafeInteger(tx.index) && tx.index >= 0);
  assert.equal(block.data.txs[tx.index], tx.tx);
  const bytes = base64(tx.tx);
  assert.equal(sha(bytes), hash);
  assert.equal(base64(tx.hash).toString("hex"), hash);
  const msg = one(bytes, 1);
  assert.equal(one(msg, 1).toString(), "/vm.m_call");
  const call = one(msg, 2);
  assert.equal(one(call, 1).toString(), expected.caller);
  assert.deepEqual(fields(call, 2).map(v => v.toString()), expected.send ? [expected.send + "ugnot"] : []);
  const maxStorage = coins(one(call, 3).toString());
  assert.equal(maxStorage, expected.maxStorage);
  assert.equal(one(call, 4).toString(), realm);
  assert.equal(one(call, 5).toString(), method);
  assert.deepEqual(fields(call, 6).map(v => v.toString()), expected.args);
  const gas = coins(one(one(bytes, 2), 2).toString());
  assert(gas >= 0 && (method !== "RecordVerdict" || gas <= 20000));
  const result = results.results.deliver_tx[tx.index].ResponseBase;
  for (const base of [result, tx.tx_result.ResponseBase]) {
    assert.equal(base.Error, null);
    assert.match(base.Log, /^msg:0,success:true,/);
    assert.deepEqual(base.Events, result.Events);
  }
  const emitted = result.Events.filter(e => e["@type"] === "/tm.Event");
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].pkg_path, realm);
  assert.equal(emitted[0].type, method);
  assert.deepEqual(emitted[0].attrs, Object.entries(expected.attrs).map(([key, value]) => ({ key, value })));
  assert.equal(receipt.commitment, expected.commitment);
  const payments = result.Events.filter(e => e["@type"] === "/bank.TransferEvent")
    .map(e => ({ from: e.from, to: e.to, ugnot: coins(e.coins) }));
  const storage = result.Events.filter(e => e["@type"] === "/tm.StorageDepositEvent");
  let storageDelta = 0;
  for (const e of storage) {
    assert.equal(e.pkg_path, realm);
    const delta = coins(e.fee_delta);
    assert.equal(delta, Number(e.bytes_delta) * 100);
    storageDelta += delta;
  }
  assert(storageDelta <= maxStorage);
  return { method, hash, height, index: tx.index, time: block.header.time, caller: expected.caller,
    gas, storageDelta, payments, url: rpc + "/tx?hash=0x" + hash.toUpperCase() };
}

async function main() {
  assert(process.argv.length <= 3 && /^[a-f0-9]{32}$/.test(id), "Supply one 32-character lowercase hex bounty ID.");
  const status = await read("status");
  assert.equal(status.node_info.network, chain);
  assert.equal(status.sync_info.catching_up, false);
  const head = Number(status.sync_info.latest_block_height);
  assert(Number.isSafeInteger(head) && head >= 2340721);
  const [meta, settings, task, { proof }] = await Promise.all([
    query("vm/qpkgmeta_json", realm, head), query("vm/qrender", realm + ":config", head),
    query("vm/qrender", realm + ":task/" + id, head), get(site + "/api/mainnet/proof?id=" + id),
  ]);
  assert(meta.path === realm && meta.creator === admin && meta.status === "live" && Number(meta.height) === 2331374);
  assert(task && task.id === id);
  assert.equal(settings.feeBps, 200);
  assert.equal(settings.feeRecipient, admin);
  assert.equal(settings.verifier, verifier);
  assert.equal(proof.network.realm, realm);
  assert.equal(proof.network.chainId, chain);
  assert.equal(proof.network.rpc, rpc);
  assert.equal(proof.feeBps, settings.feeBps);
  assert.deepEqual(proof.task, task, "Production and RPC task data differ. Refresh after confirmation.");
  assert.equal(task.status, "SETTLED", "No verified payout. Current on-chain state is " + task.status);
  assert.equal(task.method, "ai");
  assert.equal(task.signer, verifier);
  assert(Number.isSafeInteger(task.amount) && task.amount > 0 && task.amount <= 100000);
  assert([task.poster, task.worker, verifier].every(x => address.test(x)));
  assert.equal(new Set([task.poster, task.worker, verifier]).size, 3);
  assert(!task.holdHash && !task.panelSize && !task.quorumThreshold && !task.challenge && !task.participation);
  const { rubric, submission, verdict } = proof.evidence;
  const canonicalRubric = { v: rubric.category === undefined ? 1 : 2, category: rubric.category,
    title: compact(rubric.title), clauses: rubric.clauses.map(compact).filter(Boolean) };
  assert.equal(sha(JSON.stringify(canonicalRubric)), task.rubricHash);
  assert.equal(sha(JSON.stringify({ v: 1, submission: normalize(submission) })), task.submissionHash);
  assert.equal(sha(canonical(verdict)), task.verdictHash);
  assert(verdict.approved === true && verdict.outcome === "approved" && verdict.confidence === task.confidence);
  assert(task.confidence >= 70 && task.confidence <= 100);
  assert(verdict.trace?.scope === chain + ":" + realm && verdict.trace.bounty === id);
  assert(verdict.trace.submissionHash === task.submissionHash && verdict.trace.rubricHash === task.rubricHash);
  const { rubricHash, submissionHash, verdictHash, amount, worker, poster } = task;
  const expected = {
    Seal: { caller: poster, send: amount, maxStorage: 1000000, args: [id, rubricHash, String(task.deadline), String(amount)],
      commitment: rubricHash, attrs: { id, rubric: rubricHash } },
    SubmitWork: { caller: worker, maxStorage: 500000, args: [id, submissionHash],
      commitment: submissionHash, attrs: { id, submission: submissionHash } },
    RecordVerdict: { caller: verifier, maxStorage: 250000, args: [id, submissionHash, verdictHash, "true", String(task.confidence)],
      commitment: verdictHash, attrs: { id, reasoning: verdictHash, outcome: "SETTLED" } },
  };
  const receipts = proof.receipts;
  assert.equal(receipts.length, 3, "Expected three receipts. Wait for the site indexer to catch up.");
  assert.equal(new Set(receipts.map(r => r.hash)).size, 3);
  const txs = [];
  for (const method of Object.keys(expected)) {
    const receipt = receipts.find(r => r.method === method);
    assert(receipt && receipt.height <= head, "Missing confirmed " + method);
    const tx = await audit(receipt, expected[method]);
    const last = txs.at(-1);
    if (last) assert(tx.height > last.height || (tx.height === last.height && tx.index > last.index));
    txs.push(tx);
  }
  const [seal, submit, settle] = txs;
  const escrow = seal.payments[0]?.to;
  assert(address.test(escrow) && ![verifier, poster, worker, admin].includes(escrow));
  assert.deepEqual(seal.payments, [{ from: poster, to: escrow, ugnot: amount }]);
  assert.deepEqual(submit.payments, []);
  const protocolFee = Math.floor(amount * settings.feeBps / 10000);
  const payout = amount - protocolFee;
  // These are separate calls to SendCoins even when they credit the same address.
  // Preserve order and amounts. Never accept a single aggregate transfer as a match.
  assert.deepEqual(settle.payments, [{ from: escrow, to: worker, ugnot: payout },
    ...(protocolFee ? [{ from: escrow, to: settings.feeRecipient, ugnot: protocolFee }] : [])]);
  const workerAddressCredits = settle.payments.filter(p => p.to === worker).reduce((sum, p) => sum + p.ugnot, 0);
  const ai = verdict.metadata?.provider === "gemini" && ["model", "hybrid"].includes(verdict.metadata.method);
  console.log(JSON.stringify({ verifiedSettlement: true, geminiRecorded: ai, id, chain, realm, observedHeight: head,
    proof: site + "/mainnet/proof/" + id, status: task.status, evidenceHashes: { rubricHash, submissionHash, verdictHash },
    model: verdict.model, provider: verdict.metadata?.provider, evaluation: verdict.metadata?.method, confidence: task.confidence,
    unit: "ugnot", amount, payout, protocolFee, worker, feeRecipient: settings.feeRecipient,
    workerIsFeeRecipient: worker === settings.feeRecipient, workerAddressCredits, transactions: txs }, null, 2));
  if (!ai) throw Error("Transfers confirmed, but the evidence did not record Gemini evaluation.");
}
main().catch(error => {
  console.error("Verification incomplete. " + error.message);
  process.exitCode = 1;
});
