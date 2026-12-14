import { describe, it, expect, beforeAll, vi } from "vitest";
import { makeRpc, rpcOrigins } from "./rpc";
import {
  acquireLease,
  claimJob,
  consumeDailyQuota,
  dueSubmissions,
  enqueue,
  holdNotes,
  indexAnalytics,
  indexTask,
  jobStatus,
  readEvidence,
  putReceipt,
  retryDelay,
  saveEvidence,
  saveNote,
  taskPage,
  resetRetry,
  quorumVoteAnalytics,
} from "./storage";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex } from "../hash";
import { verifyBundle, parseBundle, transfers, verifyChainReference, verifyQuorumEvidence, type ProofBundle } from "../proof";
import { quorumPolicy, type VerifierAssessment } from "../quorum";
import { challengeHash, reviewHoldHash } from "../review";
import { githubCriteria } from "./github-evidence";
import { runVerdict } from "../verifier";
import { mutationError } from "./request-policy";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { base64, bech32 } from "@scure/base";
import { disputePurpose, disputeText } from "../circuit";
import { canonicalBytes, signDoc, verifyArchivedReview, type ArchivedReview } from "../signed-review";

const realm = "gno.land/r/demo/proofcircuit";
const poster = "g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm";
const worker = "g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0";
const rubric = { title: "Finish", clauses: ["Contains exact text: VIOLET"] };
const work = "Result VIOLET";
const verdict = { approved: true, summary: "Passed" };
function fixture(): ProofBundle {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    network: { realm, chainId: "dev", rpc: "http://127.0.0.1:26657", explorer: "" },
    task: {
      id: "f".repeat(32),
      poster,
      worker,
      signer: "",
      amount: 300000,
      deadline: 1800000000,
      decidedAt: 1799999999,
      confidence: 100,
      rubricHash: hashRubricHex(rubric),
      submissionHash: hashSubmissionHex(work),
      verdictHash: hashVerdictHex(verdict),
      holdHash: "",
      status: "SETTLED",
      method: "ai",
    },
    feeBps: 200,
    evidence: { rubric, submission: work, hold: null, verdict },
    receipts: [],
  };
}

beforeAll(() => {
  if (process.env.RUBRIC_TEST_POSTGRES !== "1") {
    vi.stubEnv("RUBRIC_DB_PATH", ":memory:");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
  }
  vi.stubEnv("VERCEL", "0");
});

describe("production safety contracts", () => {
  it("checks fresh chain state, each required receipt and tampered proof evidence", () => {
    const bundle = fixture();
    bundle.receipts = [
      ["Seal", bundle.task.rubricHash],
      ["SubmitWork", bundle.task.submissionHash],
      ["RecordVerdict", bundle.task.verdictHash],
    ].map(([method, commitment], index) => ({
      task: bundle.task.id, hash: String(index + 1).repeat(64), height: index + 2, time: 1000, signer: "", method, commitment,
    }));
    const reference = { ...bundle.network, block: 6, feeBps: bundle.feeBps, task: bundle.task, receipts: bundle.receipts };
    expect(verifyChainReference(bundle, reference).verified).toBe(true);
    expect(verifyChainReference({ ...bundle, evidence: { ...bundle.evidence, submission: "changed" } }, reference).verified).toBe(false);
    expect(verifyChainReference(bundle, { ...reference, receipts: reference.receipts.slice(1) }).missingReceipts).toEqual(["Seal"]);
    expect(verifyChainReference(bundle, { ...reference, task: { ...reference.task, amount: 310000 } }).stateMatches).toBe(false);
    expect(() => verifyChainReference(bundle, { ...reference, chainId: "gnoland-1" })).toThrow("differs");
  });

  it("requires identical quorum state, authenticated vote receipts and bound report evidence", () => {
    const bundle = fixture();
    const members = Array.from({ length: 3 }, () => bech32.encode("g", bech32.toWords(
      ripemd160(sha256(secp256k1.getPublicKey(secp256k1.utils.randomSecretKey()))))));
    const assessment: VerifierAssessment = {
      policy: quorumPolicy, evaluationPolicy: "rubric-hybrid-v2.1", chainId: "dev", realm, bounty: bundle.task.id,
      rubric: bundle.task.rubricHash, submission: bundle.task.submissionHash, approved: true, confidence: 85,
      clauses: [{ index: 0, passed: true, reason: "Literal verified.", evidence: "VIOLET" }],
      evaluatedAt: "2026-12-14T07:00:00.000Z", model: "rubric-adapters-v1", verifier: members[0],
    };
    const votes = [assessment, { ...assessment, verifier: members[1] }].map(report => ({
      approved: report.approved, confidence: report.confidence, verifier: report.verifier, evidence: hashVerdictHex(report),
    }));
    bundle.quorum = { members, threshold: 2, votes, voteUntil: 1800000000, challengeSeconds: 21600, referable: false };
    const transcript = { approved: true, id: bundle.task.id, policy: quorumPolicy, realm, rubric: bundle.task.rubricHash,
      submission: bundle.task.submissionHash, threshold: 2, votes };
    const digest = hashVerdictHex(transcript);
    Object.assign(bundle.task, { quorumThreshold: 2, method: "quorum", proposedApproved: true, proposedHash: digest, verdictHash: digest });
    Object.assign(bundle.evidence, { proposal: transcript, verdict: transcript });
    bundle.quorumAssessments = [assessment];
    const records = [
      ["Seal", bundle.task.rubricHash, poster], ["SubmitWork", bundle.task.submissionHash, worker],
      ["ProposeVerdict", digest, members[1]], ["RecordVerdict", digest, members[2]],
      ...votes.map(vote => ["CastVerifierVote", vote.evidence, vote.verifier]),
    ];
    bundle.receipts = records.map(([method, commitment, signer], index) => ({
      task: bundle.task.id, hash: String(index + 1).repeat(64), height: index + 2, time: 1000, signer, method, commitment,
    }));
    const reference = { ...bundle.network, block: 12, feeBps: bundle.feeBps, task: bundle.task,
      receipts: bundle.receipts, quorum: bundle.quorum };
    expect(parseBundle(bundle)).not.toBeNull();
    expect(verifyChainReference(bundle, reference).verified).toBe(true);
    expect(verifyChainReference(bundle, { ...reference, receipts: reference.receipts.slice(0, -1) }).missingReceipts)
      .toEqual(["CastVerifierVote"]);
    expect(verifyQuorumEvidence({ ...bundle, quorum: { ...bundle.quorum, threshold: 3 } })).toBe(false);
    expect(verifyQuorumEvidence({ ...bundle, evidence: { ...bundle.evidence, proposal: { ...transcript, realm: "other" } } }))
      .toBe(false);
    expect(verifyQuorumEvidence({ ...bundle, quorumAssessments: [{ ...assessment, confidence: 100 }] })).toBe(false);
    expect(verifyQuorumEvidence({ ...bundle, quorumAssessments: [{ ...assessment, chainId: "onyx-1" }] })).toBe(false);
    expect(verifyQuorumEvidence({ ...bundle, task: { ...bundle.task, quorumThreshold: undefined } })).toBe(false);
  });

  it("binds published challenge evidence to the chain, realm, bounty and proposal", () => {
    const bundle = fixture();
    const proposedHash = bundle.task.verdictHash;
    const reason = "The report satisfies the sealed rubric.";
    bundle.task = { ...bundle.task, proposedHash, disputeHash: challengeHash("dev", realm, bundle.task.id, proposedHash, reason) };
    bundle.evidence = { ...bundle.evidence, proposal: verdict, dispute: reason };
    expect(verifyBundle(bundle).find(check => check.field === "dispute")?.status).toBe("matching");
    expect(verifyBundle({ ...bundle, network: { ...bundle.network, chainId: "onyx-1" } })
      .find(check => check.field === "dispute")?.status).toBe("mismatch");
  });

  it("filters indexed bounties by matching rubric title, reward and UTC deadline", async () => {
    const first = { ...fixture().task, id: "1".repeat(32), amount: 250000, deadline: 1800000000 };
    const second = { ...first, id: "2".repeat(32), amount: 350000, deadline: 1800010000 };
    for (const task of [first, second]) {
      await indexTask("market-filters", task, null);
      await saveEvidence("market-filters", task.id, "rubric", task.rubricHash, rubric);
    }
    const records = await taskPage("market-filters", { title: "finish", minimum: 200000, sort: "reward" });
    expect(records.tasks.map(task => task.id)).toEqual([second.id, first.id]);
    expect((await taskPage("market-filters", { dueBefore: first.deadline })).tasks.map(task => task.id)).toEqual([first.id]);
    expect((await taskPage("market-filters", { title: "%" })).tasks).toEqual([]);
  });

  it("checks repository files only on the sealed GitHub repository at a full commit SHA", async () => {
    const commit = "a".repeat(40);
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://api.github.com");
      return Response.json(url.pathname.includes("/commits/") ? { sha: commit } : { type: "file", path: "README.md" });
    });
    const checks = await githubCriteria(["GitHub repository file: owner/repo README.md"],
      `GitHub repository: https://github.com/owner/repo/tree/${commit}`, fetcher as typeof fetch);
    expect(checks.get(0)).toMatchObject({ passed: true, evidence: `https://github.com/owner/repo/blob/${commit}/README.md` });
    const foreign = await githubCriteria(["GitHub repository file: other/repo README.md"],
      `GitHub repository: https://github.com/owner/repo/tree/${commit}`, fetcher as typeof fetch);
    expect(foreign.get(0)?.status).toBe("uncertain");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not use an unmerged pull request's provisional merge commit to prove an issue closed", async () => {
    const commit = "b".repeat(40);
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      merged: false,
      merge_commit_sha: commit,
      head: { sha: "c".repeat(40) },
      changed_files: 1,
    }));
    const result = await githubCriteria(["GitHub closes issue: owner/repo#4"],
      "GitHub pull request: https://github.com/owner/repo/pull/5", fetcher);
    expect(result.get(0)?.status).toBe("uncertain");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("reports elapsed verdict time only for indexed submission and verdict pairs", async () => {
    const scope = "timing";
    const receipt = { task: "d".repeat(32), hash: "0".repeat(64), height: 10, signer: poster,
      commitment: "e".repeat(64), method: "RecordVerdict", time: 12000 };
    await putReceipt(scope, receipt);
    await putReceipt("other-realm", { ...receipt, method: "SubmitWork", time: 10000 });
    expect(await indexAnalytics(scope, 200)).toMatchObject({meanVerdictMs:null,verdictTimingSamples:0});
    await putReceipt(scope, { ...receipt, height: 9, method: "SubmitWork", time: 9000 });
    expect(await indexAnalytics(scope, 200)).toMatchObject({meanVerdictMs:3000,verdictTimingSamples:1});
  });

  it("counts only distinct verifier wallets and votes from the selected indexed scope and period", async () => {
    const scope = "quorum-metrics";
    const ballot = { task: "d".repeat(32), hash: "0".repeat(64), height: 10, signer: poster,
      commitment: "e".repeat(64), method: "CastVerifierVote", time: 12000 };
    await putReceipt(scope, ballot);
    await putReceipt(scope, ballot);
    await putReceipt(scope, { ...ballot, hash: "1".repeat(64), signer: worker, time: 13000 });
    await putReceipt("another-realm", { ...ballot, time: 14000 });
    await putReceipt(scope, { ...ballot, hash: "2".repeat(64), time: 1000 });
    expect(await quorumVoteAnalytics(scope, 10000)).toEqual({ votes: 2, verifiers: 2, latest: 13000 });
    expect(await quorumVoteAnalytics(scope, 15000)).toEqual({ votes: 0, verifiers: 0, latest: null });
  });

  it("bounds recent signed-note exports while preserving the full task history", async () => {
    const scope = "archive";
    const task = "a".repeat(32);
    const note = { signer: poster, reason: "Review record", proof: "{}", time: 1000 };
    await saveNote(scope, task, "first", note);
    await saveNote(scope, task, "third", { ...note, time: 3000 });
    await saveNote(scope, task, "second", { ...note, time: 2000 });
    expect((await holdNotes(scope, task, 2)).map((item) => item.time)).toEqual([2000, 3000]);
    expect((await holdNotes(scope, task)).map((item) => item.time)).toEqual([1000, 2000, 3000]);
  });

  it("validates archived party disputes against the realm, submission and signed purpose", () => {
    const bundle = fixture();
    const secret = secp256k1.utils.randomSecretKey();
    const publicKey = secp256k1.getPublicKey(secret);
    const signer = bech32.encode("g", bech32.toWords(ripemd160(sha256(publicKey))));
    const task = { ...bundle.task, poster: signer, holdHash: "3".repeat(64) };
    const time = 1_750_000_000_000;
    const nonce = "c0104825-22d1-4246-a3cf-ff0faf47f237";
    const origin = "https://rubric.example";
    const reason = "Review the archived work.";
    const signed = signDoc(
      bundle.network.chainId,
      origin,
      signer,
      disputeText(realm, task, reason, nonce, time + 240_000),
      disputePurpose,
    );
    const signature = {
      pubKey: { typeUrl: "/tm.PubKeySecp256k1", value: base64.encode(publicKey) },
      signature: base64.encode(secp256k1.sign(canonicalBytes(signed), secret)),
    };
    const record: ArchivedReview = {
      kind: "dispute",
      signer,
      reason,
      time,
      proof: JSON.stringify({ signed, signature }),
    };
    expect(verifyArchivedReview(record, task, bundle.network)).toEqual({ origin, nonce });
    expect(verifyArchivedReview({ ...record, kind: "note" }, task, bundle.network)).toBeNull();
    expect(verifyArchivedReview(record, { ...task, submissionHash: "a".repeat(64) }, bundle.network)).toBeNull();
    expect(verifyArchivedReview(record, task, { ...bundle.network, chainId: "onyx-1" })).toBeNull();
    expect(verifyArchivedReview(record, { ...task, poster }, bundle.network)).toBeNull();
    expect(
      verifyArchivedReview(
        { ...record, proof: record.proof.replace(origin, "https://other.example") },
        task,
        bundle.network,
      ),
    ).toBeNull();
  });

  it("fails over only to a synchronized RPC for the expected chain", async () => {
    const calls: string[] = [];
    const nodes = rpcOrigins("onyx-1", "https://gno.rpc.testnet.cumulo.me");
    const rpc = makeRpc("onyx-1", nodes, async (input) => {
      const url = new URL(String(input));
      calls.push(url.hostname + url.pathname);
      if (url.pathname === "/status")
        return Response.json({
          result: {
            node_info: { network: url.hostname.includes("cumulo") ? "dev" : "onyx-1" },
            sync_info: { catching_up: false, latest_block_height: "50", latest_block_time: "2026-01-01T00:00:00Z" },
          },
        });
      return Response.json({ result: { valid: true } });
    });
    expect(await rpc.read("block?height=50")).toEqual({ valid: true });
    expect(calls.some((call) => call.includes("cumulo") && call.endsWith("block"))).toBe(false);
    expect(rpcOrigins("gnoland-1", "https://rpc.gno.land")).toEqual(["https://rpc.gno.land"]);
    expect(() => rpcOrigins("gnoland-1", "https://rpc.onyx.testnets.gno.land")).toThrow();
  });

  it("preserves immutable evidence and serializes worker claims", async () => {
    expect(await saveEvidence(realm, "id", "rubric", "hash", rubric)).toBe(1);
    expect(await saveEvidence(realm, "id", "rubric", "hash", { title: "another" })).toBe(0);
    expect(await readEvidence(realm, "id", "rubric", "hash")).toEqual(rubric);
    expect(await enqueue(realm, "id")).toBe(1);
    expect(await enqueue(realm, "id")).toBe(0);
    const held = await Promise.all([acquireLease(realm), acquireLease(realm)]);
    expect(held.filter(Boolean)).toHaveLength(1);
    await held.find(Boolean)?.release();
    const claims = await Promise.all([claimJob(realm, "id"), claimJob(realm, "id")]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await claims.find(Boolean)?.renew()).toBe(1);
    await claims.find(Boolean)?.finish("dead", "needs attention");
    expect(await dueSubmissions(realm, 4)).toEqual([]);
    expect((await jobStatus(realm, "id"))?.status).toBe("dead");
    expect(await resetRetry(realm, "id")).toBe(1);
    expect(await dueSubmissions(realm, 4)).toEqual([{ task: "id" }]);
    expect(await consumeDailyQuota(realm, 1)).toBe(true);
    expect(await consumeDailyQuota(realm, 1)).toBe(false);
    expect(retryDelay(3, 0.5)).toBeGreaterThan(retryDelay(1, 0.5));
  });

  it("leaves quorum evidence outside the legacy queue and recovers expired worker claims", async () => {
    const scope = "worker-recovery";
    const sample = fixture().task;
    const quorumTask = { ...sample, id: "a".repeat(32), status: "SUBMITTED" as const, quorumThreshold: 2 as const };
    await indexTask(scope, quorumTask, null);
    await saveEvidence(scope, quorumTask.id, "submission", quorumTask.submissionHash, work);
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    try {
      expect(await dueSubmissions(scope, 4)).toEqual([]);
      expect(await enqueue(scope, "legacy")).toBe(1);
      const previous = await claimJob(scope, "legacy");
      expect(previous?.tries).toBe(1);
      expect(await claimJob(scope, "legacy")).toBeNull();
      clock.mockReturnValue(start + 180_001);
      expect(await previous?.renew()).toBe(0);
      expect(await previous?.finish("completed", "expired worker")).toBe(0);
      expect(await dueSubmissions(scope, 4)).toEqual([{ task: "legacy" }]);
      const recovered = await claimJob(scope, "legacy");
      expect(recovered?.tries).toBe(2);
      expect(await previous?.finish("completed", "lost ownership")).toBe(0);
      expect(await recovered?.finish("completed", "recovered")).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });

  it("paginates filtered tasks without repeats and retains newer status", async () => {
    const sample = fixture().task;
    for (let i = 0; i < 38; i++)
      await indexTask("page", { ...sample, id: i.toString(16).padStart(32, "0") }, i % 2 ? "Code" : "Content");
    const first = await taskPage("page", { category: "Code", limit: 12 });
    const second = await taskPage("page", { category: "Code", limit: 12, cursor: first.nextCursor! });
    expect(first.total).toBe(19);
    expect(new Set([...first.tasks, ...second.tasks].map((t) => t.id)).size).toBe(19);
    await indexTask("page", { ...first.tasks[0], status: "OPEN" }, null);
    expect((await taskPage("page", { search: first.tasks[0].id })).tasks[0].status).toBe("SETTLED");
  });

  it("checks evidence locally and distinguishes missing from changed data", () => {
    const bundle = fixture();
    expect(parseBundle(bundle)).not.toBeNull();
    expect(verifyBundle(bundle).map((item) => item.status)).toEqual([
      "matching",
      "matching",
      "uncommitted",
      "matching",
    ]);
    bundle.evidence.submission = "Different";
    bundle.evidence.verdict = null;
    expect(verifyBundle(bundle).map((item) => item.status)).toEqual([
      "matching",
      "mismatch",
      "uncommitted",
      "missing",
    ]);
    expect(transfers(bundle)).toEqual({ fee: 6000, payout: 294000, refund: 0 });
  });

  it("verifies a held assessment through the signed hold reason", () => {
    const bundle = fixture();
    const assessment = { outcome: "needs_manual_review", confidence: 64 };
    const reason = "Some criteria need review. Assessment SHA-256 " + hashVerdictHex(assessment);
    bundle.task.holdHash = reviewHoldHash(reason);
    bundle.evidence.hold = reason;
    expect(verifyBundle(bundle).at(-1)).toMatchObject({ field: "assessment", status: "missing" });
    bundle.evidence.assessment = assessment;
    expect(verifyBundle(bundle).at(-1)).toMatchObject({ field: "assessment", status: "matching" });
    bundle.evidence.hold = reason.toUpperCase();
    expect(verifyBundle(bundle).at(-1)).toMatchObject({ field: "assessment", status: "mismatch" });
  });

  it("checks deterministic criteria independently and flags unsupported evidence", async () => {
    const ask = vi.fn();
    expect((await runVerdict(rubric, { content: work, workerAddress: worker }, { ask })).approved).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    const report = await runVerdict(
      { title: "A", clauses: ["Explain the result"] },
      { content: "Result VIOLET", workerAddress: worker },
      {
        ask: async () => ({
          kind: "ok",
          value: {
            approved: true,
            confidence: 100,
            summary: "Pass",
            clauses: [
              {
                index: 0,
                passed: true,
                reason: "The source supports it",
                evidence: "An excerpt absent from this submission",
              },
            ],
          },
        }),
        requireGrounding: true,
        fallbackModel: null,
      },
    );
    expect(report.outcome).toBe("needs_manual_review");
    expect((await runVerdict(rubric, { content: "VIOLET\u202E", workerAddress: worker }, { ask })).outcome).toBe(
      "needs_manual_review",
    );
  });

  it("uses the fixed GitHub API and records missing public evidence as uncertain", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        merged: true,
        merge_commit_sha: "a".repeat(40),
        head: { sha: "b".repeat(40) },
        changed_files: 1,
      }),
    );
    const checks = await githubCriteria(
      ["GitHub merged pull request: owner/project"],
      "GitHub pull request: https://github.com/owner/project/pull/12",
      fetcher,
    );
    expect(checks.get(0)?.status).toBe("pass");
    expect(String(fetcher.mock.calls[0][0])).toBe("https://api.github.com/repos/owner/project/pulls/12");
    expect(fetcher.mock.calls[0][1]?.redirect).toBe("error");
    const absent = await githubCriteria(
      ["GitHub merged pull request: owner/project"],
      "No pull request link",
      fetcher,
    );
    expect(absent.get(0)?.status).toBe("uncertain");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("verifies exact additions and commit history at a single pinned pull head", async () => {
    const head = "b".repeat(40);
    const commit = "a".repeat(40);
    const content = "GitHub pull request: https://github.com/owner/project/pull/12\nGitHub pull head: " + head;
    const rules = ["GitHub pinned pull head: owner/project", "GitHub pull adds: owner/project README.md :: Read the guide",
      "GitHub pull includes commit: owner/project " + commit];
    const pull = { merged: false, merge_commit_sha: null, head: { sha: head }, changed_files: 1, commits: 2 };
    const diff = { filename: "README.md", additions: 1, patch: "@@ -1 +1 @@\n-Old guide\n+Read the guide" };
    const fixture = (patch = diff, changed = false) => {
      let reads = 0;
      return vi.fn<typeof fetch>(async url => {
        const path = new URL(String(url)).pathname;
        if (path.endsWith("/files")) return Response.json([patch]);
        if (path.endsWith("/commits")) return Response.json([{ sha: commit }, { sha: head }]);
        const revised = changed && ++reads > 1;
        return Response.json(revised ? { ...pull, head: { sha: "c".repeat(40) } } : pull);
      });
    };
    const passed = await githubCriteria(rules, content, fixture());
    expect([...passed.values()].map(item => item.status)).toEqual(["pass", "pass", "pass"]);
    const removed = await githubCriteria([rules[1].replace("Read the guide", "Old guide")], content, fixture());
    expect(removed.get(0)?.status).toBe("fail");
    const missing = await githubCriteria([rules[1]], content, fixture({ ...diff, additions: 3 }));
    expect(missing.get(0)?.status).toBe("uncertain");
    const moved = await githubCriteria(rules, content, fixture(diff, true));
    expect([...moved.values()].map(item => item.status)).toEqual(["pass", "uncertain", "uncertain"]);
    const ambiguous = await githubCriteria(rules, content + "\nGitHub pull head: " + commit, fixture());
    expect([...ambiguous.values()].map(item => item.status)).toEqual(["uncertain", "uncertain", "uncertain"]);
  });

  it("checks actions, issue closure, releases and workflow artifacts without executing repository code", async () => {
    const head = "b".repeat(40);
    const merge = "a".repeat(40);
    let conclusion = "success";
    let completed = true;
    const fetcher = vi.fn<typeof fetch>(async url => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/pulls/12")) return Response.json({
        merged: true, merge_commit_sha: merge, head: { sha: head }, changed_files: 1,
      });
      if (path.endsWith("/check-runs")) return Response.json({
        total_count: 1, check_runs: [{ status: completed ? "completed" : "in_progress", conclusion }],
      });
      if (path.endsWith("/timeline")) return Response.json([{ event: "closed", commit_id: merge }]);
      if (path.endsWith("/files")) return Response.json([{ filename: "tests/example.test.ts" }]);
      if (path.endsWith("/releases/tags/v1")) return Response.json({ draft: false, tag_name: "v1" });
      return Response.json({ artifacts: [{ name: "test-report", expired: false }] });
    });
    const content = ["GitHub pull request: https://github.com/owner/project/pull/12",
      "GitHub release: https://github.com/owner/project/releases/tag/v1",
      "GitHub workflow: https://github.com/owner/project/actions/runs/23"].join("\n");
    const rules = ["GitHub passing checks: owner/project", "GitHub closes issue: owner/project#4",
      "GitHub changed file: owner/project tests/example.test.ts", "GitHub release: owner/project v1",
      "GitHub workflow artifact: owner/project test-report"];
    const passed = await githubCriteria(rules, content, fetcher);
    expect([...passed.values()].map(item => item.status)).toEqual(rules.map(() => "pass"));
    conclusion = "failure";
    expect((await githubCriteria([rules[0]], content, fetcher)).get(0)?.status).toBe("fail");
    completed = false;
    expect((await githubCriteria([rules[0]], content, fetcher)).get(0)?.status).toBe("uncertain");
    const missing = await githubCriteria([rules[2].replace("example", "other"), rules[4].replace("test-report", "missing")],
      content, fetcher);
    expect([missing.get(0)?.status, missing.get(1)?.status]).toEqual(["fail", "uncertain"]);
  });

  it("uses an optional read token only for a named repository that stays public", async () => {
    const token = process.env.RUBRIC_GITHUB_EVIDENCE_TOKEN;
    const repositories = process.env.RUBRIC_GITHUB_EVIDENCE_REPOS;
    vi.stubEnv("RUBRIC_GITHUB_EVIDENCE_TOKEN", "fixture");
    vi.stubEnv("RUBRIC_GITHUB_EVIDENCE_REPOS", "owner/project");
    try {
      const content = "GitHub pull request: https://github.com/owner/project/pull/12";
      const rules = ["GitHub merged pull request: owner/project"];
      let metadataReads = 0;
      const fetcher = vi.fn<typeof fetch>(async (url, config) => {
        expect(new URL(String(url)).origin).toBe("https://api.github.com");
        expect(new Headers(config?.headers).get("authorization")).toBe("Bearer fixture");
        if (String(url).endsWith("/repos/owner/project")) {
          const available = ++metadataReads === 1;
          return Response.json({ full_name: "Owner/Project", visibility: available ? "public" : "private", private: !available });
        }
        return Response.json({ merged: true, merge_commit_sha: "a".repeat(40), head: { sha: "b".repeat(40) }, changed_files: 1 });
      });
      expect((await githubCriteria(rules, content, fetcher)).get(0)?.status).toBe("uncertain");
      expect(fetcher).toHaveBeenCalledTimes(3);
      const limited = vi.fn<typeof fetch>(async (_, config) => {
        expect(new Headers(config?.headers).get("authorization")).toBeNull();
        return new Response(null, { status: 429 });
      });
      const other = await githubCriteria(["GitHub merged pull request: other/project"], content.replace("owner", "other"), limited);
      expect(other.get(0)?.status).toBe("uncertain");
      expect(limited).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubEnv("RUBRIC_GITHUB_EVIDENCE_TOKEN", token);
      vi.stubEnv("RUBRIC_GITHUB_EVIDENCE_REPOS", repositories);
    }
  });

  it("rejects non-JSON and cross-site browser mutations", () => {
    expect(mutationError(new Request("https://rubric.example", { method: "POST" }))).toBe(415);
    expect(
      mutationError(
        new Request("https://rubric.example", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Sec-Fetch-Site": "cross-site",
          },
        }),
      ),
    ).toBe(403);
  });
});
