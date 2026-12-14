import { RubricClient } from "../lib/agent-sdk";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { keyAddress, runKey, verifierKey, type KeyNames } from "../lib/server/gnokey";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex } from "../lib/hash";
import { buildReviewedVerdict, challengeHash, reviewHoldHash } from "../lib/review";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { bech32 } from "@scure/base";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { canonicalBytes, signDoc } from "../lib/server/notes";
import { transactionHash, noteText, type TaskView } from "../lib/circuit";
import { verifyReviewActivity } from "../lib/proof";

const api = process.env.E2E_API ?? "http://127.0.0.1:3100/api/circuit";
const token = process.env.RUBRIC_OPERATOR_TOKEN;
async function post(action: string, id: string, value?: unknown, address?: string, authorized = false) {
  return fetch(api, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authorized ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ action, id, value, address }),
  });
}

async function main() {
  const initial = await (await fetch(api)).json();
  assert.equal(initial.ready, true);
  const { rpc, chainId, realm } = initial.network;
  assert.equal(chainId, "dev", "This suite only funds local fixture accounts.");
  const sdk = new RubricClient(new URL(api).origin);
  const admin = verifierKey();
  assert.ok(admin, "Configure the funded local fixture key.");
  assert.equal(await keyAddress(admin), initial.config.admin);
  const password = process.env.RUBRIC_GNOKEY_PASSWORD + "\n";
  const chainFlags = [
    "-home",
    admin.home,
    "-insecure-password-stdin",
    "-chainid",
    chainId,
    "-remote",
    rpc,
    "-gas-wanted",
    "12000000",
    "-gas-fee",
    "20000ugnot",
  ];
  const base = "e2e-" + randomBytes(4).toString("hex");
  const [poster, worker, reviewer] = ["poster", "worker", "reviewer"].map((role) => ({
    ...admin,
    name: base + "-" + role,
  }));
  for (const wallet of [poster, worker, reviewer]) {
    await runKey(
      wallet,
      ["add", "-home", wallet.home, "-insecure-password-stdin", "-nobackup", wallet.name],
      password + password,
    );
    const address = await keyAddress(wallet);
    assert.ok(address);
    const output = await runKey(
      admin,
      ["maketx", "send", ...chainFlags, "-to", address, "-send", "25000000ugnot", admin.name],
      password,
    );
    assert.match(output, /^OK!$/m);
  }

  const call = async (wallet: KeyNames, method: string, args: string[], amount?: number) => {
    const output = await runKey(
      wallet,
      [
        "maketx",
        "call",
        ...chainFlags,
        "-pkgpath",
        realm,
        "-func",
        method,
        "-max-deposit",
        "5000000ugnot",
        ...(amount ? ["-send", `${amount}ugnot`] : []),
        ...args.flatMap((value) => ["-args", value]),
        wallet.name,
      ],
      password,
    );
    assert.match(output, /^OK!$/m);
    const tx = transactionHash(output.match(/^TX HASH:\s+(\S+)/m)?.[1]);
    if (["Seal", "SealWithChallenge", "RecordHold", "SubmitWork", "OpenDispute", "RecordVerdict", "Reclaim"].includes(method)) {
      const response = await fetch(api, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "receipt", id: args[0], tx }),
      });
      assert.equal(response.status, 200, await response.text());
    }
    return tx;
  };
  const get = async (id: string): Promise<TaskView> => {
    const response = await fetch(`${api}?id=${id}`);
    assert.equal(response.status, 200);
    return (await response.json()).task;
  };
  const publish = async (action: string, id: string, value: unknown, address?: string) => {
    const result = await post(action, id, value, address);
    assert.equal(result.status, 200, await result.text());
  };
  async function balance(wallet: KeyNames) {
    const address = await keyAddress(wallet);
    const url = new URL("/abci_query", rpc);
    url.searchParams.set("path", JSON.stringify(`bank/balances/${address}`));
    const body = await (await fetch(url)).json();
    const raw = JSON.parse(Buffer.from(body.result.response.ResponseBase.Data, "base64").toString());
    const amount = /(?:^|,)(\d+)ugnot(?:,|$)/.exec(raw)?.[1];
    return Number(amount ?? 0);
  }

  const bounty = 1_000_000;
  const rubric = {
    category: "Verification" as const,
    title: "Report color and count",
    clauses: ["The submitted codeword is VIOLET.", "The submission gives the count as 42."],
  };
  const content = "Codeword: VIOLET. Count: 42.";
  const submissionHash = hashSubmissionHex(content);
  const id = randomBytes(16).toString("hex");
  const deadline = Math.floor(Date.now() / 1000) + 180;
  await assert.rejects(
    call(poster, "Seal", [id, hashRubricHex(rubric), String(deadline), String(bounty)], bounty - 1),
  );
  await call(poster, "Seal", [id, hashRubricHex(rubric), String(deadline), String(bounty)], bounty);
  assert.equal((await get(id)).status, "OPEN");
  await assert.rejects(call(poster, "Seal", [id, hashRubricHex(rubric), String(deadline), String(bounty)], bounty));
  assert.equal((await post("rubric", id, { ...rubric, title: "Changed" })).status, 409);
  const recovery = { rubric, submission: null, hold: null, verdict: null };
  assert.equal((await post("recover", id, { ...recovery, rubric: { ...rubric, title: "Changed" } })).status, 409);
  await publish("recover", id, recovery);
  assert.deepEqual((await get(id)).rubric, rubric);
  await assert.rejects(call(poster, "SubmitWork", [id, submissionHash]));
  await assert.rejects(call(poster, "Reclaim", [id]));
  const submitted = await sdk.submit(id, content, {
    submit: (request) => call(worker, request.method, request.args, request.amount),
  });
  assert.equal(submitted.hash, submissionHash);
  assert.ok(submitted.transactionHash);
  await assert.rejects(call(worker, "SubmitWork", [id, submissionHash]));
  await assert.rejects(call(worker, "RecordVerdict", [id, submissionHash, "1".repeat(64), "true", "100"]));
  assert.equal((await post("submission", id, "Other text")).status, 409);
  await sdk.publish(id, content, submitted.transactionHash);
  assert.equal((await post("verify", id)).status, 401);
  assert.equal((await get(id)).submission, content);
  console.log(
    "PASS exact funding, duplicate prevention, role checks, immutable evidence, early refund and operator authorization",
  );

  const reviewerAddress = await keyAddress(reviewer);
  assert.ok(reviewerAddress);
  await call(admin, "SetLimits", ["50000000", "true"]);
  await assert.rejects(
    call(poster, "Seal", ["a".repeat(32), hashRubricHex(rubric), String(deadline), String(bounty)], bounty),
  );
  await call(admin, "SetLimits", ["50000000", "false"]);
  await call(admin, "SetReviewer", [reviewerAddress, "true"]);
  const reason = "Independent review requested for this test.";
  await call(reviewer, "RecordHold", [id, submissionHash, reviewHoldHash(reason)]);
  await publish("hold", id, reason, reviewerAddress);
  const held = await get(id);
  assert.equal(held.status, "HELD");
  const secret = secp256k1.utils.randomSecretKey();
  const pub = secp256k1.getPublicKey(secret);
  const signer = bech32.encode("g", bech32.toWords(ripemd160(sha256(pub))));
  const nonce = crypto.randomUUID(),
    expires = Date.now() + 240_000;
  const signed = signDoc(
    chainId,
    process.env.RUBRIC_ORIGIN || new URL(api).origin,
    signer,
    noteText(realm, held, reason, nonce, expires),
  );
  const signature = Buffer.from(secp256k1.sign(canonicalBytes(signed), secret)).toString("base64");
  const note = {
    nonce,
    expires,
    reason,
    proof: {
      signed,
      signature: {
        signature,
        pubKey: {
          typeUrl: "/tm.PubKeySecp256k1",
          value: Buffer.from(pub).toString("base64"),
        },
      },
    },
  };
  assert.equal((await post("note", id, note, signer)).status, 403);
  await call(admin, "SetReviewer", [signer, "true"]);
  assert.equal((await post("note", id, { ...note, reason: "Tampered" }, signer)).status, 403);
  await publish("note", id, note, signer);
  assert.equal((await post("note", id, note, signer)).status, 409);
  await call(admin, "SetReviewer", [signer, "false"]);
  console.log("PASS signed review note, tamper check, reviewer authorization and replay prevention");
  const decision = {
    clauses: rubric.clauses.map((_, index) => ({
      index,
      passed: index === 0,
      reason: index ? "Count evidence was rejected in this test fixture." : "The fixture includes VIOLET.",
    })),
    summary: "Test rejection and refund.",
  };
  const verdict = buildReviewedVerdict({
    decision,
    outcome: "rejected",
    reviewerAddress,
    rubricTitle: rubric.title,
    clauseCount: rubric.clauses.length,
  });
  const hash = hashVerdictHex(verdict);
  const posterBeforeRefund = await balance(poster);
  await call(reviewer, "RecordVerdict", [id, submissionHash, hash, "false", "100"]);
  assert.equal((await balance(poster)) - posterBeforeRefund, bounty);
  await publish("review", id, decision, reviewerAddress);
  const rejected = await get(id);
  const trail = await (await fetch(api + "?id=" + id)).json();
  assert.equal(trail.notes[0].signer, signer);
  assert.deepEqual(
    trail.receipts.map((r: { method: string }) => r.method),
    ["Seal", "SubmitWork", "RecordHold", "RecordVerdict"],
  );
  assert.equal(trail.receipts[2].signer, reviewerAddress);
  assert.equal(rejected.status, "REFUNDED");
  assert.equal(rejected.verdict?.outcome, "rejected");
  const { bundle: reviewProof, checks, reviewActivity: reviewTrail } = await sdk.proof(id);
  assert.equal(checks.length, 4);
  assert.ok(checks.every((item) => item.status === "matching"));
  assert.equal(reviewTrail.length, 1);
  assert.equal(reviewTrail[0].record.signer, signer);
  assert.ok(reviewTrail[0].signature);
  reviewTrail[0].record.reason = "Tampered archive";
  assert.equal(verifyReviewActivity(reviewProof)[0].signature, null);
  console.log(`PASS restored criteria and verified signed review export for local task ${id}`);
  await assert.rejects(call(reviewer, "RecordVerdict", [id, submissionHash, hash, "false", "100"]));
  console.log("PASS pause guard, signed hold, human rejection, refund and replay prevention");

  const runId = randomBytes(16).toString("hex");
  await call(
    poster,
    "Seal",
    [runId, hashRubricHex(rubric), String(Math.floor(Date.now() / 1000) + 180), String(bounty)],
    bounty,
  );
  await publish("rubric", runId, rubric);
  await call(worker, "SubmitWork", [runId, submissionHash]);
  await publish("submission", runId, content);
  const workerBeforePayout = await balance(worker);
  if (token) {
    const response = await post("verify", runId, undefined, undefined, true);
    assert.equal(response.status, 200, await response.clone().text());
    console.log("Verifier response:", await response.json());
  }
  const automatic = await get(runId);
  if (automatic.status === "SETTLED") {
    assert.equal(automatic.verdict?.outcome, "approved");
    assert.equal((await balance(worker)) - workerBeforePayout, bounty * 0.98);
    console.log("PASS live Gemini verdict, signed settlement and public evidence");
  } else {
    assert.ok(["SUBMITTED", "HELD"].includes(automatic.status));
    console.log(
      "Live Gemini did not settle this fixture. State:",
      automatic.status,
      automatic.judgeNote ?? automatic.hold,
    );
  }

  const refundId = randomBytes(16).toString("hex");
  const refundDeadline = Math.floor(Date.now() / 1000) + 18;
  await call(poster, "Seal", [refundId, hashRubricHex(rubric), String(refundDeadline), String(bounty)], bounty);
  const until = Date.now() + 60_000;
  for (;;) {
    const status = await (await fetch(new URL("/status", rpc))).json();
    if (Date.parse(status.result.sync_info.latest_block_time) >= refundDeadline * 1000) break;
    assert.ok(Date.now() < until, "Local block time did not reach the refund deadline.");
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  await call(poster, "Reclaim", [refundId]);
  assert.equal((await get(refundId)).method, "expiry");
  console.log("PASS expiry refund");

  if (!initial.config.challengeWindow || !token) return;
  const challengeId = randomBytes(16).toString("hex");
  const challengeRubric = {
    ...rubric,
    title: "Disputed report",
    clauses: ["Contains exact text: VIOLET"],
  };
  const delivered = "Codeword: violet.";
  const deliveredHash = hashSubmissionHex(delivered);
  await call(poster, "SealWithChallenge",
    [challengeId, hashRubricHex(challengeRubric), String(Math.floor(Date.now() / 1000) + 600), String(bounty)], bounty);
  await publish("rubric", challengeId, challengeRubric);
  await call(worker, "SubmitWork", [challengeId, deliveredHash]);
  await publish("submission", challengeId, delivered);
  const verifierResponse = await post("verify", challengeId, undefined, undefined, true);
  assert.equal(verifierResponse.status, 200, await verifierResponse.text());
  const proposed = await get(challengeId);
  const proposal = proposed.proposedHash;
  assert.ok(proposal);
  assert.equal(proposed.status, "PROPOSED");
  assert.equal(proposed.proposedApproved, false);
  const challenge = "The delivered codeword is violet. I am requesting review of the casing.";
  const challengeDigest = challengeHash(chainId, realm, challengeId, proposal, challenge);
  await assert.rejects(call(poster, "OpenDispute", [challengeId, proposal, challengeDigest]));
  await assert.rejects(call(worker, "FinalizeVerdict", [challengeId, proposal]));
  await call(worker, "OpenDispute", [challengeId, proposal, challengeDigest]);
  assert.equal((await post("challenge", challengeId, "A different reason.")).status, 409);
  await publish("challenge", challengeId, challenge);
  assert.equal((await get(challengeId)).status, "DISPUTED");
  await assert.rejects(call(poster, "Reclaim", [challengeId]));

  const reversal = {
    clauses: [{ index: 0, passed: true, reason: "Fixture reviewer accepts the same codeword without case matching." }],
    summary: "The independent reviewer overruled the automated rejection in this test.",
  };
  const reversalHash = hashVerdictHex(buildReviewedVerdict({
    decision: reversal,
    outcome: "approved",
    reviewerAddress,
    rubricTitle: challengeRubric.title,
    clauseCount: challengeRubric.clauses.length,
  }));
  await call(admin, "SetReviewer", [initial.config.verifier, "true"]);
  await assert.rejects(call(admin, "RecordVerdict", [challengeId, deliveredHash, reversalHash, "true", "100"]));
  const balanceBeforeReview = await balance(worker);
  const settlement = await call(reviewer, "RecordVerdict", [challengeId, deliveredHash, reversalHash, "true", "100"]);
  assert.equal((await balance(worker)) - balanceBeforeReview, bounty * 0.98);
  await publish("review", challengeId, reversal, reviewerAddress);
  const { bundle: disputedProof } = await sdk.proof(challengeId);
  assert.equal(disputedProof.task.status, "SETTLED");
  assert.equal(disputedProof.task.disputeHash, challengeDigest);
  assert.ok((await sdk.verifyProof(disputedProof)).verified);
  await assert.rejects(call(reviewer, "RecordVerdict", [challengeId, deliveredHash, reversalHash, "true", "100"]));
  console.log(`PASS local challenge and independently verified payout for bounty ${challengeId} · settlement ${settlement}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
