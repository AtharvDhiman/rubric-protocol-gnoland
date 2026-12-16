import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyMainnet } from "../web/lib/server/mainnet-upload.mjs";

const creator = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";
const realm = "gno.land/r/" + creator + "/proofcircuit";
const height = "2331374";
const receipt = { ResponseBase: { Error: null, Log: "msg:0,success:true,log:,events:[]" } };
const bytes = Buffer.from("fixture /vm.m_addpkg " + realm);
const hash = createHash("sha256").update(bytes).digest("hex").toUpperCase();

// In-memory transport. Never sign, load local wallet state or reach the network.
function fixture() {
  const calls = [];
  const responses = {
    status: { node_info: { network: "gnoland-1" }, sync_info: { latest_block_height: "2331409", catching_up: false } },
    tx: { tx: bytes.toString("base64"), hash: Buffer.from(hash, "hex").toString("base64"), height,
      index: 1, tx_result: receipt },
    block: { block: { header: { chain_id: "gnoland-1", height }, data: { txs: ["", bytes.toString("base64")] } } },
    block_results: { height, results: { deliver_tx: [null, receipt] } },
    "vm/qpkgmeta_json": { path: realm, status: "live", creator, height: Number(height), max_deposit: "10500000ugnot" },
    "vm/qrender": { admin: creator, verifier: creator, feeRecipient: creator, feeBps: 200,
      grace: 604800, challengeWindow: 86400, panelCommitSeconds: 43200, paused: true, maxBounty: 50_000_000 },
  };
  async function read(url, options) {
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin, "https://rpc.gno.land");
    assert.equal(options.redirect, "error");
    assert.equal(options.method ?? "GET", "GET");
    let key = pathname.slice(1);
    if (key === "tx") assert.equal(searchParams.get("hash"), "0x" + hash);
    if (key.startsWith("block")) assert.equal(searchParams.get("height"), height);
    if (key === "abci_query") {
      key = JSON.parse(searchParams.get("path"));
      const input = realm + (key === "vm/qrender" ? ":config" : "");
      assert.equal(searchParams.get("data"), "0x" + Buffer.from(input).toString("hex"));
    }
    calls.push(key);
    const data = responses[key];
    assert.ok(data, "Unexpected request " + key);
    return Response.json({ result: key.startsWith("vm/") ? { response: { ResponseBase: {
      Error: null, Data: Buffer.from(JSON.stringify(data)).toString("base64"),
    } } } : data });
  }
  return { responses, calls, verify: () => verifyMainnet(read, hash) };
}

test("the CLI defaults to the confirmed mainnet hash", async () => {
  const seen = [];
  await assert.rejects(verifyMainnet(async url => {
    seen.push(url);
    return new Response(null, { status: 503 });
  }), /HTTP 503/);
  assert.ok(seen.includes("https://rpc.gno.land/tx?hash=0x936D22128574E1DC6E95E8753E7F51FC8CD30B7BF8EFD946983ACC515ED8B6C9"));
});

test("pending and rejected uploads never report a callable realm or query config", async () => {
  for (const pending of [true, false]) {
    const { responses, calls, verify } = fixture();
    Object.assign(responses["vm/qpkgmeta_json"], { status: "inert", pending });
    const report = await verify();
    assert.equal(report.upload.verified, true);
    assert.equal(report.activation, pending ? "pending" : "rejected");
    assert.equal(report.callable, false);
    assert.equal(report.paused, null);
    assert.ok(!calls.includes("vm/qrender"));
  }
});

test("a live realm reports the actual pause independently of activation", async () => {
  for (const paused of [true, false]) {
    const { responses, verify } = fixture();
    responses["vm/qrender"].paused = paused;
    const report = await verify();
    assert.equal(report.callable, true);
    assert.equal(report.activation, "live");
    assert.equal(report.paused, paused);
  }
});

test("rejects wrong chain, failed delivery, wrong block and mismatched transaction bytes", async () => {
  for (const change of [
    r => { r.status.sync_info.catching_up = true; },
    r => { r.block.block.header.chain_id = "onyx-1"; },
    r => { r.tx.index = 0; },
    r => { r.block_results.height = "2331373"; },
    r => { r.tx.tx_result = { ResponseBase: { ...receipt.ResponseBase, Error: "failed" } }; },
    r => { r.block_results.results.deliver_tx[1] = null; },
    r => { r.tx.hash = "YQ=="; },
    r => { r.tx.tx = "YQ=="; },
    r => { r.tx.tx = r.block.block.data.txs[1] = "YQ=="; },
  ]) {
    const { responses, verify } = fixture();
    change(responses);
    await assert.rejects(verify(), /gnoland-1|upload block|transaction/);
  }
});

test("binds package ownership, height, storage cap and mainnet config", async () => {
  for (const patch of [{ path: realm + "/v25" }, { creator: "other" }, { height: 1 },
    { max_deposit: "10000000ugnot" }, { status: "absent" }]) {
    const { responses, verify } = fixture();
    Object.assign(responses["vm/qpkgmeta_json"], patch);
    await assert.rejects(verify(), /metadata|activation/);
  }
  for (const patch of [{ admin: "other" }, { paused: "false" }, { panelCommitSeconds: 300 }, { feeBps: 0 }]) {
    const { responses, verify } = fixture();
    Object.assign(responses["vm/qrender"], patch);
    await assert.rejects(verify(), /config/);
  }
});
