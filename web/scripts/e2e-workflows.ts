import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex } from "../lib/hash";
import { buildReviewedVerdict, reviewHoldHash } from "../lib/review";
import { keyAddress, runKey, verifierKey, type KeyNames } from "../lib/server/gnokey";
import { transactionHash, type CircuitNetwork, type RealmConfig } from "../lib/circuit";
import { parseBundle, verifyChainReference } from "../lib/proof";
import type { Workflow } from "../lib/workflow";
import { RubricClient } from "../lib/agent-sdk";

const base = process.env.WORKFLOW_E2E_ORIGIN || "http://127.0.0.1:3124";
const id = () => randomBytes(16).toString("hex");
const rubric = { title: "Validated CSV", clauses: ["CSV unique: id", "CSV range: score 0 to 100"] };
const first = "id,score\na,5\nb,42";
const second = "id,score\na,5\nb,42\nc,10";

async function json<T>(path: string, payload?: unknown) {
  const r = await fetch(base + path, payload ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  } : undefined);
  const data = await r.json();
  assert.ok(r.ok, data.error);
  return data as T;
}

async function main() {
  assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
  const info = await json<{ version: string; config: RealmConfig; now: number; network: CircuitNetwork }>("/api/v2/workflows");
  assert.equal(info.version, "rubric-workflow-v1");
  assert.equal(info.network.chainId, "dev");
  assert.match(info.network.rpc, /^http:\/\/127\.0\.0\.1:\d+$/);
  const admin = verifierKey();
  assert.ok(admin);
  assert.equal(await keyAddress(admin), info.config.admin);
  const password = process.env.RUBRIC_GNOKEY_PASSWORD + "\n";
  const flags = ["-home", admin.home, "-insecure-password-stdin", "-chainid", "dev", "-remote", info.network.rpc,
    "-gas-wanted", "20000000", "-gas-fee", "25000ugnot"];
  async function account(role: string) {
    const wallet = { ...admin!, name: `workflows-${role}-${randomBytes(3).toString("hex")}` };
    await runKey(wallet, ["add", "-home", wallet.home, "-insecure-password-stdin", "-nobackup", wallet.name], password + password);
    const address = await keyAddress(wallet);
    assert.ok(address);
    const tx = await runKey(admin!, ["maketx", "send", ...flags, "-to", address, "-send", "50000000ugnot", admin!.name], password);
    assert.match(tx, /^OK!$/m);
    return { ...wallet, address };
  }
  const poster = await account("poster"), worker = await account("worker"), reviewer = await account("reviewer");
  const partner = await account("partner");
  async function call(wallet: KeyNames, method: string, args: string[], amount = 0) {
    const result = await runKey(wallet, ["maketx", "call", ...flags, "-pkgpath", info.network.realm, "-func", method,
      "-max-deposit", "6000000ugnot", ...(amount ? ["-send", amount + "ugnot"] : []),
      ...args.flatMap(arg => ["-args", arg]), wallet.name], password);
    assert.match(result, /^OK!$/m);
    const tx = transactionHash(result.match(/^TX HASH:\s+(\S+)/m)?.[1]);
    assert.ok(tx);
    return tx;
  }
  const publish = (action: string, id: string, value: unknown, tx?: string, address?: string) =>
    json("/api/circuit", { action, id, value, tx, address });
  const workflow = async (id: string) =>
    (await json<{ workflow: Workflow }>("/api/v2/workflows?id=" + id)).workflow;
  async function funds(wallet: string) {
    const raw = await json<{ balance: number }>("/api/circuit?funds=1&viewer=" + wallet);
    return raw.balance;
  }
  const deadline = String(Math.ceil(info.now + 3600));
  const revisionUntil = String(Math.ceil(info.now + 2 * 86400));
  const hash = hashRubricHex(rubric);
  await call(admin, "SetReviewer", [reviewer.address, "true"]);
  await call(admin, "SetReviewer", [partner.address, "true"]);
  const assignment = id();
  const escrow = await call(poster, "SealWorkflow", [assignment, hash, deadline, "1000000", "selection", "1", revisionUntil, "evidence", ""], 1000000);
  await publish("rubric", assignment, rubric, escrow);
  await assert.rejects(call(worker, "SubmitWork", [assignment, hashSubmissionHex(first)]));
  const proposal = "I can check the CSV rows and deliver the sealed range.";
  const proposalHash = hashSubmissionHex(proposal);
  await call(worker, "ApplyForBounty", [assignment, proposalHash]);
  await assert.rejects(call(worker, "ApplyForBounty", [assignment, proposalHash]));
  await json("/api/v2/workflows", { id: assignment, content: proposal });
  assert.equal((await (json<{ content: string }>(`/api/v2/workflows?id=${assignment}&evidence=${proposalHash}`))).content, proposal);
  await call(poster, "AssignWorker", [assignment, worker.address, deadline]);
  await assert.rejects(call(partner, "AcceptAssignment", [assignment]));
  await call(worker, "AcceptAssignment", [assignment]);
  assert.equal((await workflow(assignment)).accepted, true);
  await assert.rejects(call(poster, "ReleaseAssignment", [assignment]));
  const original = hashSubmissionHex(first), revised = hashSubmissionHex(second);
  await publish("submission", assignment, first, await call(worker, "SubmitWork", [assignment, original]));
  await assert.rejects(call(admin, "RecordVerdict", [assignment, original, hash, "true", "100"]));
  const holdText = "Independent review required by the sealed revision policy.";
  await publish("hold", assignment, holdText, await call(reviewer, "RecordHold", [assignment, original, reviewHoldHash(holdText)]), reviewer.address);
  const feedback = "Include one more sample to clarify empty category coverage.";
  const revisionRequest = await call(reviewer, "RequestRevision", [assignment, original, "evidence", hashSubmissionHex(feedback)]);
  await json("/api/v2/workflows", { id: assignment, content: feedback, tx: revisionRequest });
  await assert.rejects(call(reviewer, "RecordVerdict", [assignment, original, hash, "true", "100"]));
  await assert.rejects(call(partner, "SubmitRevision", [assignment, revised]));
  await publish("submission", assignment, second, await call(worker, "SubmitRevision", [assignment, revised]));
  const history = (await workflow(assignment)).revisions[0];
  assert.equal(history.before, original);
  assert.equal(history.after, revised);
  assert.equal((await json<{ content: string }>(`/api/v2/workflows?id=${assignment}&evidence=${original}`)).content, first);
  await assert.rejects(call(reviewer, "RequestRevision", [assignment, revised, "evidence", hash]));
  await assert.rejects(call(reviewer, "RecordVerdict", [assignment, original, hash, "true", "100"]));
  const review = {
    summary: "The amended CSV matches both criteria.",
    clauses: [{ index: 0, passed: true, reason: "Each ID is unique." }, { index: 1, passed: true, reason: "All scores are in range." }],
  };
  const decision = buildReviewedVerdict({ decision: review, outcome: "approved", reviewerAddress: reviewer.address,
    rubricTitle: rubric.title, clauseCount: 2 });
  const finalHash = hashVerdictHex(decision);
  await publish("review", assignment, review,
    await call(reviewer, "RecordVerdict", [assignment, revised, finalHash, "true", "100"]), reviewer.address);
  const archive = parseBundle((await json<{ proof: unknown }>("/api/proof?id=" + assignment)).proof);
  const current = await json<{ reference: unknown }>("/api/proof?verify=1&id=" + assignment);
  assert.ok(archive && verifyChainReference(archive, current.reference).verified);
  assert.ok(archive.receipts.some(receipt => receipt.method === "RequestRevision"));
  assert.ok(archive.receipts.some(receipt => receipt.method === "SubmitRevision"));
  console.log("PASS assignment, independent revision, previous evidence and confirmed final proof");

  const team = id();
  const shares = `${worker.address}:490001,${partner.address}:490000`;
  await assert.rejects(call(poster, "SealWorkflow", [team, hash, deadline, "1000001", "team", "0", "0", "", shares.replace("490001", "490000")], 1000001));
  await publish("rubric", team, rubric,
    await call(poster, "SealWorkflow", [team, hash, deadline, "1000001", "team", "0", "0", "", shares], 1000001));
  await assert.rejects(call(worker, "SubmitWork", [team, original]));
  await assert.rejects(call(reviewer, "SetTeamAcceptance", [team, "true"]));
  await call(worker, "SetTeamAcceptance", [team, "true"]);
  await call(partner, "SetTeamAcceptance", [team, "true"]);
  await call(partner, "SetTeamAcceptance", [team, "false"]);
  await assert.rejects(call(worker, "SubmitWork", [team, original]));
  await call(partner, "SetTeamAcceptance", [team, "true"]);
  assert.equal((await workflow(team)).teamAccepted.length, 2);
  await assert.rejects(call(poster, "CancelBounty", [team]));
  await assert.rejects(call(partner, "SubmitWork", [team, original]));
  const client = new RubricClient(base);
  const prepared = await client.prepareCsvTask(team, first);
  assert.deepEqual(prepared.args, [team, original]);
  assert.ok(prepared.checks.every(row => row.status === "pass"));
  await publish("submission", team, first, await call(worker, "SubmitWork", [team, original]));
  await assert.rejects(call(partner, "RecordHold", [team, original, hash]));
  const initial = await Promise.all([funds(worker.address), funds(partner.address)]);
  const result = await fetch(base + "/api/circuit", { method: "POST", headers: {
    "Content-Type": "application/json", authorization: `Bearer ${process.env.RUBRIC_OPERATOR_TOKEN}`,
  }, body: JSON.stringify({ action: "verify", id: team }) });
  assert.equal(result.status, 200);
  assert.match((await result.json()).result, /confirmed/);
  const final = await Promise.all([funds(worker.address), funds(partner.address)]);
  assert.deepEqual(final.map((amount, i) => amount - initial[i]), [490001, 490000]);
  console.log("PASS local deterministic multi-agent CSV verification and exact split payout");

  const project = id(), a = id(), b = id();
  const secondDeadline = String(Number(deadline) + 3600);
  const tx = await call(poster, "SealProject", [project, `${a}:${hash}:${deadline}:500000,${b}:${hash}:${secondDeadline}:500000`, "true", "false"], 1000000);
  await publish("rubric", a, rubric, tx);
  await publish("rubric", b, rubric, tx);
  await assert.rejects(call(worker, "SubmitWork", [b, original]));
  assert.equal((await json<{ project: { milestones: unknown[] } }>("/api/v2/workflows?project=" + project)).project.milestones.length, 2);
  console.log("PASS atomic milestone funding, evidence publication and order gating");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
