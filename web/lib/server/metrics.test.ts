import { beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v2/metrics/route";
import { dbRun, indexAnalytics, indexTask, putReceipt } from "./storage";

vi.mock("./chain", () => ({
  scope: () => "metrics-test",
  network: () => ({ chainId: "dev", realm: "gno.land/r/demo/proofcircuit" }),
  realmStatus: async () => "active",
  quorumVersion: async () => 1,
  chainHead: async () => ({ height: 500, latency: 1 }),
}));
vi.mock("./request-policy", () => ({ throttle: () => false }));
vi.mock("./dashboard", () => ({ queue: async () => [] }));

const scope = "metrics-test";
const hash = "d".repeat(64);

async function metrics(query: string) {
  const response = await GET(new Request("http://localhost/api/v2/metrics?" + query));
  expect(response.status).toBe(200);
  return response.json();
}

beforeAll(async () => {
  if (process.env.RUBRIC_TEST_POSTGRES !== "1") {
    vi.stubEnv("RUBRIC_DB_PATH", ":memory:");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
  }
  vi.stubEnv("VERCEL", "0");
  const task = {
    id: "a".repeat(32), poster: "poster", worker: "worker", signer: "", rubricHash: hash,
    submissionHash: hash, holdHash: "", verdictHash: hash, status: "SETTLED", method: "ai",
    amount: 100_049, deadline: 1000, decidedAt: 100, confidence: 95,
  } as const;
  await indexTask(scope, task, "Code");
  await indexTask(scope, { ...task, id: "b".repeat(32), amount: 200_000, status: "REFUNDED" }, "Content");
  await indexTask("metrics-other", { ...task, id: "b".repeat(32) }, "Code");
  for (const [id, height, finish] of [[task.id, 1, 5000], ["b".repeat(32), 5, 9000],
    ["c".repeat(32), 10, 15000]] as const) {
    const base = { task: id, height, hash, commitment: hash, signer: "" };
    await putReceipt(scope, { ...base, method: "Seal", time: 1000 });
    await putReceipt(scope, { ...base, method: "SubmitWork", time: 2000 });
    await putReceipt(scope, { ...base, method: "RecordVerdict", time: finish });
  }
  await putReceipt(scope, { task: task.id, height: 1, hash, signer: "", commitment: hash,
    method: "ProposeVerdict", time: 3000 });
  await putReceipt(scope, { task: task.id, height: 1, hash, signer: "member", commitment: hash,
    method: "CastVerifierVote", time: Date.now() - 2 * 86_400_000 });
});

describe("telemetry filters", () => {
  it("keeps protocol amounts, decisions and paired receipt times in the selected category", async () => {
    const code = await metrics("days=1&category=Code");
    expect(code).toMatchObject({ days: 1, category: "Code", protocol: {
      total: 1, settled: 1, refunded: 0, volumeUgnot: 100_049, feesUgnot: 2000, returnedUgnot: 0,
      approvalPct: 100, meanVerdictMs: 1000, meanSettlementMs: 4000,
    }, quorum: { votes: 0 } });
    expect(await metrics("days=7&category=Content")).toMatchObject({ protocol: {
      total: 1, settled: 0, refunded: 1, volumeUgnot: 200_000, feesUgnot: 0, returnedUgnot: 200_000,
      approvalPct: 0, meanVerdictMs: 7000, meanSettlementMs: 8000,
    }, quorum: { votes: 1 } });
    expect((await metrics("days=7&category=Code")).protocol).toEqual(code.protocol);
  });

  it("excludes unindexed events and reports no timing samples for an empty category", async () => {
    expect(await metrics("")).toMatchObject({ category: null, protocol: {
      total: 2, volumeUgnot: 300_049, feesUgnot: 2000, returnedUgnot: 200_000,
      approvalPct: 50, meanVerdictMs: 4000, meanSettlementMs: 6000,
    } });
    expect(await metrics("category=Labeling")).toMatchObject({ protocol: {
      total: 0, volumeUgnot: 0, feesUgnot: 0, returnedUgnot: 0, approvalPct: null,
      meanVerdictMs: null, meanSettlementMs: null,
    } });
  });

  it("selects the category before applying the recent 100-event limit", async () => {
    const key = "metrics-limited";
    await dbRun(`INSERT INTO task_index SELECT ?,id,state,rank,poster,worker,signer,rubric_hash,
      verdict_hash,category,amount,method,confidence,body FROM task_index WHERE scope=?`, key, scope);
    await dbRun(`INSERT INTO receipts SELECT ?,task,method,hash,height,time,signer,commitment
      FROM receipts WHERE scope=?`, key, scope);
    await dbRun(`WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM nums WHERE n<100)
      INSERT INTO task_index SELECT ?,CAST(n AS TEXT),state,rank,poster,worker,signer,rubric_hash,
      verdict_hash,category,amount,method,confidence,body FROM task_index CROSS JOIN nums
      WHERE scope=? AND category='Content'`, key, scope);
    await dbRun(`INSERT INTO receipts SELECT scope,id,'RecordVerdict',verdict_hash,100,5000,signer,verdict_hash
      FROM task_index WHERE scope=? AND category='Content' AND id<>?`, key, "b".repeat(32));
    expect(await indexAnalytics(key, 200, { category: "Code" })).toMatchObject({
      total: 1, meanVerdictMs: 1000, meanSettlementMs: 4000, categories: [["Code", 1]],
    });
  });
});
