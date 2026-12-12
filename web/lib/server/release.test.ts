import { describe, it, expect, beforeAll, vi } from "vitest";
import { makeRpc, rpcOrigins } from "./rpc";
import {
  acquireLease,
  claimJob,
  consumeDailyQuota,
  dueSubmissions,
  enqueue,
  indexTask,
  jobStatus,
  readEvidence,
  retryDelay,
  saveEvidence,
  taskPage,
  resetRetry,
} from "./storage";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex } from "../hash";
import { verifyBundle, parseBundle, transfers, type ProofBundle } from "../proof";
import { reviewHoldHash } from "../review";
import { githubCriteria } from "./github-evidence";
import { runVerdict } from "../verifier";
import { mutationError } from "./request-policy";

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
    expect(() => rpcOrigins("gnoland-1", "https://rpc.gno.land")).toThrow();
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
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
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
