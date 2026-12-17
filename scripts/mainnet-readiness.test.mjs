import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { chain, creator, enablement, realm } from "../web/lib/mainnet-deployment.mjs";
import { inspectMainnet } from "./mainnet-readiness.mjs";

const { bech32 } = createRequire(new URL("../web/package.json", import.meta.url))("@scure/base");
const address = n => bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(n)));
const [verifier, feeRecipient, reviewer] = [1, 2, 3].map(address);
const roster = [verifier, feeRecipient, reviewer, "100000"];

// The pinned upload/activation verifier has separate tests. No RPC or wallet is used here.
function fixture() {
  const config = { admin: creator, verifier, feeRecipient, paused: false, maxBounty: 100_000 };
  const proof = { chain, realm, observedHeight: enablement.height + 1, activation: "live", callable: true,
    upload: { verified: true }, enablement: { verified: true }, config };
  const replies = {
    config, "workflow-version": "rubric-workflow-v1", "quorum-version": "rubric-quorum-v1",
    stats: { open: 0, submitted: 0, held: 0, proposed: 0, disputed: 0, locked: 0, settled: 0, refunded: 0,
      paid: 0, fees: 0, returned: 0 },
    "auth/gasprice": { gas: "1000", price: "1ugnot" },
    ["reviewer/" + reviewer]: true,
    ["bank/balances/" + verifier]: "5020000ugnot,100utoken",
    ["bank/balances/" + reviewer]: "9007199254740993ugnot",
  };
  async function read(raw, options) {
    const { origin, pathname, searchParams } = new URL(raw);
    assert.equal(origin + pathname, "https://rpc.gno.land/abci_query");
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.redirect, "error");
    assert.equal(searchParams.get("height"), String(proof.observedHeight));
    let key = JSON.parse(searchParams.get("path"));
    if (key === "vm/qrender") {
      const input = Buffer.from(searchParams.get("data").slice(2), "hex").toString();
      assert.ok(input.startsWith(realm + ":"));
      key = input.slice(realm.length + 1);
    }
    assert.ok(Object.hasOwn(replies, key), "Unexpected query " + key);
    const Data = Buffer.from(JSON.stringify(replies[key])).toString("base64");
    return Response.json({ result: { response: { ResponseBase: { Error: null, Data } } } });
  }
  return { proof, replies, run: (args = roster, transport = read) => inspectMainnet(args, transport, async () => proof) };
}

test("read-only launch check binds the approved roster and preserves exact wallet balances", async () => {
  const result = await fixture().run();
  assert.equal(result.onChainChecksPassed, true);
  assert.equal(result.reviewerActive, true);
  assert.deepEqual(result.reservesUgnot, { singleCall: "5020000", verifier: "5020000", reviewer: "9007199254740993" });
  assert.deepEqual(result.blockers, []);
  assert.match(result.unverified.join(" "), /mainnet payouts/);
});

test("an unapproved inventory or a shared bootstrap address never passes", async () => {
  const { replies, run } = fixture();
  const info = await run([]);
  assert.equal(info.onChainChecksPassed, false);
  assert.equal(info.reviewerActive, null);
  replies.config.feeRecipient = creator;
  replies.config.paused = true;
  const { blockers } = await run();
  assert.match(blockers.join(" "), /paused/);
  assert.match(blockers.join(" "), /share/);
  assert.match(blockers.join(" "), /Fee recipient/);
});

test("invalid checksums, duplicate roles and inappropriate caps fail before network access", async () => {
  for (const args of [[creator, ...roster.slice(1)], [reviewer, ...roster.slice(1)],
    [verifier.slice(0, -1) + (verifier.endsWith("q") ? "p" : "q"), ...roster.slice(1)],
    [verifier], [...roster, "--broadcast"], ...["0", "1e5", "-1", "1000000001"].map(cap => [...roster.slice(0, 3), cap])]) {
    await assert.rejects(inspectMainnet(args, () => assert.fail(), () => assert.fail()), /public Gno addresses|distinct/);
  }
});

test("reports paused, unregistered, different or underfunded operators and unresolved escrow", async () => {
  for (const change of [
    r => { r.config.paused = true; },
    r => { r.config.maxBounty = 50_000_000; },
    r => { r.config.verifier = address(4); r["bank/balances/" + address(4)] = "5020000ugnot"; },
    r => { r["reviewer/" + reviewer] = false; },
    r => { r["bank/balances/" + reviewer] = ""; },
    r => { r["bank/balances/" + verifier] = "5019999ugnot"; },
    r => { r["auth/gasprice"].price = "2ugnot"; },
    r => { r.stats.held = 1; },
    r => { r.stats.locked = 20; },
    r => { r.stats.disputed = 1; },
  ]) {
    const { replies, run } = fixture();
    change(replies);
    assert.equal((await run()).onChainChecksPassed, false);
  }
});

test("fails closed on inconclusive deployment, unsafe totals, mismatched snapshots or RPC errors", async () => {
  for (const change of [
    f => { f.proof.chain = "onyx-1"; },
    f => { f.proof.enablement.verified = false; },
    f => { f.proof.observedHeight = enablement.height - 1; },
    f => { f.replies.config = { ...f.replies.config, paused: true }; },
    f => { f.replies["workflow-version"] = "v2"; },
    f => { f.replies["reviewer/" + reviewer] = "true"; },
    f => { f.replies["auth/gasprice"].gas = "0"; },
    f => { f.replies["bank/balances/" + verifier] = "10ugnot,5020000ugnot"; },
    f => { f.replies.stats.paid = Number.MAX_SAFE_INTEGER + 1; },
    f => { delete f.replies.stats.locked; },
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(f.run(), /mainnet|realm|escrow|ugnot/i);
  }
  await assert.rejects(fixture().run(roster, () => Response.json({ error: "unavailable" })), /usable data/);
});
