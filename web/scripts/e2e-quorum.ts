import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { transactionHash, type CircuitNetwork, type RealmConfig, type Task } from "../lib/circuit";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex, type Rubric } from "../lib/hash";
import { parseBundle, verifyChainReference, verifyQuorumEvidence } from "../lib/proof";
import { quorumPolicy, verifierAssessmentSchema, type VerifierQuorum } from "../lib/quorum";
import { buildReviewedVerdict, challengeHash } from "../lib/review";
import { keyAddress, runKey, verifierKey, type KeyNames } from "../lib/server/gnokey";
import { runVerification, verificationPolicy } from "../lib/server/verification-policy";

const origin = process.env.QUORUM_E2E_ORIGIN || "http://127.0.0.1:3128";
const rubric = { title: "Confirm release marker", clauses: ["Contains exact text: READY FOR RELEASE"] };
const reward = 100_000;

async function response(path: string, payload?: unknown) {
  return fetch(origin + path, payload ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  } : undefined);
}

async function json<T>(path: string, payload?: unknown): Promise<T> {
  const result = await response(path, payload);
  const data = await result.json();
  assert.ok(result.ok, data.error);
  return data;
}

async function main() {
  assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
  const { version } = await json<{ version: string }>("/api/v2/quorum");
  assert.equal(version, quorumPolicy);
  const { network, config, now } = await json<{ network: CircuitNetwork; config: RealmConfig; now: number }>("/api/v2/workflows");
  assert.equal(network.chainId, "dev");
  assert.match(network.rpc, /^http:\/\/127\.0\.0\.1:\d+$/);
  const admin = verifierKey();
  assert.ok(admin);
  assert.equal(await keyAddress(admin), config.admin);
  const password = process.env.RUBRIC_GNOKEY_PASSWORD + "\n";
  const common = ["-home", admin.home, "-insecure-password-stdin", "-chainid", network.chainId,
    "-remote", network.rpc, "-gas-wanted", "20000000", "-gas-fee", "25000ugnot"];

  async function account(role: string) {
    const key = { ...admin!, name: "quorum-" + role + "-" + randomBytes(4).toString("hex") };
    await runKey(key, ["add", "-home", key.home, "-insecure-password-stdin", "-nobackup", key.name], password + password);
    const address = await keyAddress(key);
    assert.ok(address);
    assert.match(await runKey(admin!, ["maketx", "send", ...common, "-to", address, "-send", "50000000ugnot", admin!.name], password), /^OK!$/m);
    return { ...key, address };
  }

  async function call(key: KeyNames, method: string, args: string[], amount = 0) {
    const output = await runKey(key, ["maketx", "call", ...common, "-pkgpath", network.realm, "-func", method,
      "-max-deposit", "6000000ugnot", ...(amount ? ["-send", amount + "ugnot"] : []),
      ...args.flatMap(value => ["-args", value]), key.name], password);
    assert.match(output, /^OK!$/m);
    const tx = transactionHash(output.match(/^TX HASH:\s+(\S+)/m)?.[1]);
    assert.ok(tx);
    return tx;
  }

  const poster = await account("poster"), worker = await account("worker"), reviewer = await account("reviewer");
  const first = await account("first"), second = await account("second"), third = await account("third");
  const verifier = await account("operator"), fee = await account("fees");
  await call(admin, "SetLimits", ["50000000", "true"]);
  await call(admin, "SetOperators", [verifier.address, fee.address]);
  await call(admin, "SetReviewer", [reviewer.address, "true"]);
  for (const member of [first, second, third]) await call(admin, "SetQuorumVerifier", [member.address, "true"]);
  const checkRoles = (stage: "configured" | "open") => promisify(execFile)(process.execPath, [
    "--import", "tsx", "scripts/verify-realm.mts", stage, config.admin, verifier.address, fee.address, reviewer.address,
    first.address, second.address, third.address,
  ]);
  await checkRoles("configured");
  await call(admin, "SetLimits", ["50000000", "false"]);
  await checkRoles("open");
  await call(admin, "SetOperators", [config.verifier, config.feeRecipient]);
  const publish = (action: string, id: string, value: unknown, tx: string, address?: string) =>
    json("/api/circuit", { action, id, value, tx, address });
  const quorum = async (id: string) => (await json<{ quorum: VerifierQuorum }>("/api/v2/quorum?id=" + id)).quorum;
  const task = async (id: string) => (await json<{ task: Task }>("/api/circuit?id=" + id)).task;
  const balance = async () => (await json<{ balance: number }>("/api/circuit?funds=1&viewer=" + worker.address)).balance;
  const rubricHash = hashRubricHex(rubric);

  async function seal(threshold: number, content: string, criteria: Rubric = rubric) {
    const id = randomBytes(16).toString("hex");
    const submission = hashSubmissionHex(content);
    const sealedRubric = hashRubricHex(criteria);
    const tx = await call(poster, "SealWithQuorum", [id, sealedRubric, String(Math.ceil(now + 3600)),
      String(reward), [first.address, second.address, third.address].join(","), String(threshold), "21600"], reward);
    await publish("rubric", id, criteria, tx);
    await assert.rejects(call(first, "SubmitWork", [id, submission]));
    await publish("submission", id, content, await call(worker, "SubmitWork", [id, submission]));
    return { id, submission, content, criteria, sealedRubric };
  }

  async function report(bounty: Awaited<ReturnType<typeof seal>>, key: typeof first, content = bounty.content) {
    const result = await runVerification(bounty.criteria, { content, workerAddress: worker.address }, { provider: "gemini" });
    assert.notEqual(result.outcome, "needs_manual_review");
    return verifierAssessmentSchema.parse({
      policy: quorumPolicy, evaluationPolicy: verificationPolicy, chainId: network.chainId, realm: network.realm,
      bounty: bounty.id, rubric: bounty.sealedRubric, submission: bounty.submission, verifier: key.address,
      approved: result.outcome === "approved", confidence: result.confidence, evaluatedAt: new Date().toISOString(),
      model: result.model, clauses: result.clauses.map(({ index, passed, reason, evidence }) => ({ index, passed, reason, evidence })),
    });
  }

  async function cast(bounty: Awaited<ReturnType<typeof seal>>, key: typeof first, content?: string, useCli = false) {
    let assessment;
    if (useCli) {
      const directory = await mkdtemp(join(tmpdir(), "rubric-quorum-report-"));
      const file = join(directory, "report.json");
      try {
        const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx",
          "scripts/prepare-verifier-vote.ts", origin, bounty.id, key.address, file], { timeout: 30_000 });
        assessment = verifierAssessmentSchema.parse(JSON.parse(await readFile(file, "utf8")));
        assert.deepEqual(JSON.parse(stdout), { chainId: network.chainId, realm: network.realm, method: "CastVerifierVote",
          args: [bounty.id, bounty.submission, hashVerdictHex(assessment), String(assessment.approved), String(assessment.confidence)] });
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    } else {
      assessment = await report(bounty, key, content);
    }
    const digest = hashVerdictHex(assessment);
    const args = [bounty.id, bounty.submission, digest, String(assessment.approved), String(assessment.confidence)];
    assert.equal((await response("/api/v2/quorum", { assessment })).status, 409);
    const tx = await call(key, "CastVerifierVote", args);
    const saved = await json<{ digest: string; receiptIndexed: boolean }>("/api/v2/quorum", { assessment, tx });
    assert.deepEqual(saved, { digest, receiptIndexed: true });
    return { assessment, args, tx };
  }

  const valid = await seal(2, "Status: READY FOR RELEASE");
  const jobs = (wallet: string) => json<{ jobs: { id: string }[] }>("/api/v2/quorum?jobs=1&wallet=" + wallet);
  assert.ok((await jobs(first.address)).jobs.some(job => job.id === valid.id));
  assert.ok(!(await jobs(reviewer.address)).jobs.some(job => job.id === valid.id));
  const heldBalance = await balance();
  await assert.rejects(call(admin, "RecordVerdict", [valid.id, valid.submission, rubricHash, "true", "100"]));
  await assert.rejects(call(reviewer, "CastVerifierVote", [valid.id, valid.submission, rubricHash, "true", "100"]));
  const vote = await cast(valid, second, undefined, true);
  assert.ok(!(await jobs(second.address)).jobs.some(job => job.id === valid.id));
  await assert.rejects(call(second, "CastVerifierVote", vote.args));
  await assert.rejects(call(third, "CastVerifierVote", [valid.id, rubricHash, rubricHash, "true", "100"]));
  assert.equal((await task(valid.id)).status, "SUBMITTED");
  await cast(valid, first);
  assert.equal((await task(valid.id)).status, "PROPOSED");
  assert.equal(await balance(), heldBalance);
  const proposal = (await task(valid.id)).proposedHash!;
  await assert.rejects(call(poster, "FinalizeVerdict", [valid.id, proposal]));
  const reason = "Please have a separate reviewer verify the release marker.";
  const dispute = challengeHash(network.chainId, network.realm, valid.id, proposal, reason);
  await assert.rejects(call(reviewer, "OpenDispute", [valid.id, proposal, dispute]));
  await publish("challenge", valid.id, reason, await call(poster, "OpenDispute", [valid.id, proposal, dispute]));
  await assert.rejects(call(third, "RecordVerdict", [valid.id, valid.submission, rubricHash, "true", "100"]));
  const before = await balance();
  const review = { summary: "The release marker is present.", clauses: [{ index: 0, passed: true, reason: "The attached text matches." }] };
  const decision = buildReviewedVerdict({ decision: review, outcome: "approved", reviewerAddress: reviewer.address,
    rubricTitle: rubric.title, clauseCount: 1 });
  await publish("review", valid.id, review, await call(reviewer, "RecordVerdict",
    [valid.id, valid.submission, hashVerdictHex(decision), "true", "100"]), reviewer.address);
  assert.equal(await balance() - before, reward - Math.floor(reward * config.feeBps / 10_000));

  const archive = parseBundle((await json<{ proof: unknown }>("/api/proof?id=" + valid.id)).proof);
  const { reference } = await json<{ reference: unknown }>("/api/proof?verify=1&id=" + valid.id);
  assert.ok(archive && verifyChainReference(archive, reference).verified && verifyQuorumEvidence(archive));
  assert.equal(archive.receipts.filter(receipt => receipt.method === "CastVerifierVote").length, 2);
  assert.equal(archive.quorumAssessments?.length, 2);
  assert.equal(verifyQuorumEvidence({ ...archive, quorumAssessments: [{ ...vote.assessment, verifier: first.address }] }), false);
  assert.equal(verifyQuorumEvidence({ ...archive, quorumAssessments: [{ ...vote.assessment, chainId: "other" }] }), false);
  assert.equal(verifyQuorumEvidence({ ...archive, quorumAssessments: [{ ...vote.assessment, submission: rubricHash }] }), false);

  const split = await seal(3, "Status: READY FOR RELEASE");
  await assert.rejects(call(reviewer, "ReferVerifierQuorum", [split.id]));
  await cast(split, first);
  // A disagreeing signer supplies its own ruling. The realm enforces identity and agreement.
  await cast(split, second, "Status: pending");
  assert.equal((await quorum(split.id)).referable, true);
  await call(poster, "ReferVerifierQuorum", [split.id]);
  assert.equal((await task(split.id)).status, "HELD");
  const profile = await json<{ profile: { active: boolean; votes: number } }>("/api/v2/quorum?wallet=" + first.address);
  assert.deepEqual({ active: profile.profile.active, votes: profile.profile.votes }, { active: true, votes: 2 });
  if (process.env.QUORUM_E2E_PUBLIC_GITHUB === "1") {
    const head = "f6194a2c31fc7d9adcefe07e1f3d97ad803d8ddd";
    const github = await seal(2, "GitHub pull request: https://github.com/gnolang/gno/pull/6601\nGitHub pull head: " + head, {
      title: "Verify a pinned Gno documentation change",
      clauses: ["GitHub pinned pull head: gnolang/gno",
        "GitHub pull adds: gnolang/gno gno.land/adr/pr6601_gnoweb_linear_tests_count_steps.md :: Implemented.",
        "GitHub pull includes commit: gnolang/gno " + head],
    });
    const start = await balance();
    const a = await cast(github, first);
    const b = await cast(github, second);
    assert.ok(a.assessment.approved && b.assessment.approved);
    assert.deepEqual(a.assessment.clauses.map(item => item.passed), [true, true, true]);
    assert.equal((await task(github.id)).status, "PROPOSED");
    assert.equal(await balance(), start);
    console.log(JSON.stringify({ passed: "public pinned GitHub diff and commit history", proposed: github.id, approvals: [a.tx, b.tx] }));
  }
  console.log(JSON.stringify({ passed: ["signed quorum", "challenge and exact payout", "proof and report integrity",
    "conflict referral"], settled: valid.id, referred: split.id, quorumVote: vote.tx }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
