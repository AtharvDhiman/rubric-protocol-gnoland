import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/circuit/monitor/route";
import { onyxV24FirstBlock, onyxV24Realm } from "../onyx-v24";
import { blockHeight, chainHead, getTask, realmStatus, rpcRead, scope, signSettlement } from "./chain";
import { runMonitor } from "./monitor";
import { onyxRPC } from "./rpc";
import { acquireLease, checkDatabase, dbRun, enqueue, jobStatus, monitorState } from "./storage";
import { backfillTasks } from "./task-index";
import { verify } from "./verify";

// Exercise the real route, realm context, indexer, SQLite queues, locks and checkpoints.
vi.mock("./chain", async original => ({
  ...await original<typeof import("./chain")>(),
  chainHead: vi.fn(), blockHeight: vi.fn(), realmStatus: vi.fn(), getSettings: vi.fn(),
  getTask: vi.fn(), rpcRead: vi.fn(), signSettlement: vi.fn(),
}));
vi.mock("./verify", async original => ({ ...await original<typeof import("./verify")>(), verify: vi.fn() }));
vi.mock("./task-index", () => ({ backfillTasks: vi.fn() }));
vi.mock("./gnokey", () => ({ verifierConfigured: () => false }));

const legacy = onyxV24Realm.replace(/\/v24$/, "");
const primary = "onyx-1:" + legacy, secondary = "onyx-1:" + onyxV24Realm;
const secret = "local-monitor-integration-test";
const id = "b".repeat(32);
const head = onyxV24FirstBlock + 2;
const now = 20_000 * 86_400_000;
const calls: string[] = [];

function request(query = "", token = secret, method = "GET") {
  return GET(new Request("https://example.test/api/circuit/monitor" + query, {
    method, headers: { authorization: "Bearer " + token },
  }));
}

function headers(first: number, last: number) {
  return { block_metas: Array.from({ length: last - first + 1 }, (_, i) =>
    ({ header: { height: String(first + i), chain_id: "onyx-1", num_txs: "0" } })) };
}

beforeEach(async () => {
  vi.resetAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(now);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected external request"); }));
  vi.stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:")
    .stubEnv("VERCEL", "0").stubEnv("CRON_SECRET", secret).stubEnv("RUBRIC_MONITOR_V24", undefined)
    .stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_RPC", onyxRPC).stubEnv("RUBRIC_REALM", legacy)
    .stubEnv("RUBRIC_EXPLORER", "https://onyx.testnets.gno.land").stubEnv("RUBRIC_VERIFY_BATCH", "3")
    .stubEnv("RUBRIC_INDEX_BLOCKS", "20").stubEnv("RUBRIC_FIRST_BLOCK", String(onyxV24FirstBlock - 1));
  await checkDatabase();
  await dbRun("DELETE FROM monitor WHERE scope IN (?,?)", primary, secondary);
  await enqueue(primary, id);
  await enqueue(secondary, id);
  vi.stubEnv("VERCEL", "1");
  vi.mocked(chainHead).mockResolvedValue({ height: head, time: now / 1000, rpc: onyxRPC, latency: 0 });
  vi.mocked(realmStatus).mockResolvedValue("active");
  vi.mocked(blockHeight).mockResolvedValue(head);
  vi.mocked(rpcRead).mockImplementation(async path => {
    const params = new URL("https://example.test/" + path).searchParams;
    return headers(Number(params.get("minHeight")), Number(params.get("maxHeight")));
  });
  calls.length = 0;
  vi.mocked(verify).mockImplementation(async () => {
    calls.push("start " + scope());
    await Promise.resolve();
    calls.push("end " + scope());
    return "Checked " + scope();
  });
});

afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(signSettlement).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Authenticated Onyx recovery", () => {
  it("rejects bad authorization, invalid work and implicit HEAD before any reads or verification", async () => {
    expect((await request("", "wrong")).status).toBe(401);
    expect((await request("?work=invalid")).status).toBe(400);
    expect((await request("", secret, "HEAD")).status).toBe(405);
    vi.stubEnv("CRON_SECRET", "short");
    expect((await request("", "short")).status).toBe(401);
    expect(chainHead).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("defaults to hosted index-only V24 with separate floors, preserving the original response", async () => {
    const response = await request("?realm=v24&verify=true");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      results: [{ id, result: "Checked " + primary }], index: { height: head, remaining: 0 },
      v24: { results: [], index: { height: head, remaining: 0 } },
    });
    expect(calls).toEqual(["start " + primary, "end " + primary]);
    expect(vi.mocked(rpcRead).mock.calls.map(([path]) => path)).toEqual([
      `blockchain?minHeight=${onyxV24FirstBlock - 1}&maxHeight=${head}`,
      `blockchain?minHeight=${onyxV24FirstBlock}&maxHeight=${head}`,
    ]);
    expect(await monitorState(primary)).toMatchObject({ height: head, healthy: 1 });
    expect(await monitorState(secondary)).toMatchObject({ height: head, lastRun: null, lastWork: null });
    expect(await jobStatus(secondary, id)).toMatchObject({ status: "queued", tries: 0 });
  });

  it.each(["off", "unrecognized"])("never enables V24 via query parameters when policy is %s", async policy => {
    vi.stubEnv("RUBRIC_MONITOR_V24", policy);
    expect(await (await request("?work=both&v24=both")).json()).not.toHaveProperty("v24");
    expect(realmStatus).toHaveBeenCalledTimes(1);
  });

  it("keeps local monitoring scoped unless opted in and never broadens operator POST work", async () => {
    vi.stubEnv("VERCEL", "0");
    expect(await (await request()).json()).not.toHaveProperty("v24");
    vi.stubEnv("RUBRIC_MONITOR_V24", "index");
    expect(await (await request("?work=verify")).json()).not.toHaveProperty("v24");
    expect(await (await request("?work=index")).json()).toHaveProperty("v24.indexed", true);
    vi.stubEnv("RUBRIC_MONITOR_V24", "both");
    expect(await runMonitor()).not.toHaveProperty("v24");
    expect(calls.every(call => call.endsWith(primary))).toBe(true);
  });

  it("runs explicitly authorized verification sequentially, and index work never verifies", async () => {
    vi.stubEnv("RUBRIC_MONITOR_V24", "both");
    expect(await (await request("?work=index")).json()).toHaveProperty("v24.indexed", true);
    expect(verify).not.toHaveBeenCalled();
    const response = await request("?work=verify");
    expect(await response.json()).toMatchObject({
      indexed: false, results: [{ id, result: "Checked " + primary }],
      v24: { indexed: false, results: [{ id, result: "Checked " + secondary }] },
    });
    expect(calls).toEqual(["start " + primary, "end " + primary, "start " + secondary, "end " + secondary]);
    expect(vi.mocked(verify).mock.calls.map(call => call[1])).toEqual([now + 75_000, now + 75_000]);
    expect(scope()).toBe(primary);
  });

  it("honors the shared verifier lease across both real queues", async () => {
    vi.stubEnv("RUBRIC_MONITOR_V24", "both");
    const verifier = await vi.importActual<typeof import("./verify")>("./verify");
    vi.mocked(verify).mockImplementation(verifier.verify);
    const lock = await acquireLease(primary);
    expect(lock).toBeTruthy();
    try {
      expect(await (await request("?work=verify")).json()).toMatchObject({ results: [], v24: { results: [] } });
      expect(getTask).toHaveBeenCalledTimes(2);
      for (const key of [primary, secondary]) expect(await jobStatus(key, id)).toMatchObject({ status: "queued", tries: 0 });
    } finally {
      await lock!.release();
    }
  });

  it("shares the batch cap and rotates hourly priority to prevent starvation", async () => {
    vi.stubEnv("RUBRIC_MONITOR_V24", "both").stubEnv("RUBRIC_VERIFY_BATCH", "1");
    expect(await (await request("?work=verify")).json()).toHaveProperty("v24.deferred", true);
    vi.mocked(Date.now).mockReturnValue(now + 3_600_000);
    expect(await (await request("?work=verify")).json()).toHaveProperty("deferred", true);
    expect(calls).toEqual(["start " + primary, "end " + primary, "start " + secondary, "end " + secondary]);
  });

  it("does not start another verifier after a slow in-flight job exceeds the time budget", async () => {
    vi.stubEnv("RUBRIC_MONITOR_V24", "both");
    vi.mocked(verify).mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(now + 41_000);
      return "finished";
    });
    expect(await (await request("?work=verify")).json()).toHaveProperty("v24.deferred", true);
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it("keeps completed index windows and recovers deferred work on the next request", async () => {
    vi.mocked(rpcRead).mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(now + 41_000);
      return headers(onyxV24FirstBlock - 1, head);
    });
    expect(await (await request("?work=index")).json()).toMatchObject({
      index: { height: head }, v24: { deferred: true, indexed: false },
    });
    expect(await monitorState(secondary)).toBeFalsy();
    expect(backfillTasks).not.toHaveBeenCalled();
    expect(await (await request("?work=index")).json()).toHaveProperty("v24.index.height", head);
    expect(await monitorState(secondary)).toMatchObject({ lastRun: null, height: head });
  });

  it("refuses a secondary scope on an untrusted RPC origin, even with explicit opt-in", async () => {
    vi.stubEnv("RUBRIC_MONITOR_V24", "both").stubEnv("RUBRIC_RPC", "https://example.test");
    vi.mocked(realmStatus).mockResolvedValue("misconfigured");
    const response = await request();
    expect(response.status).toBe(503);
    expect(await response.json()).toHaveProperty("v24.error");
    expect(realmStatus).toHaveBeenCalledTimes(1);
    expect(verify).not.toHaveBeenCalled();
  });

  it("checks pending status without verification and never crosses into unrelated deployments", async () => {
    vi.stubEnv("RUBRIC_MONITOR_V24", "both");
    vi.mocked(realmStatus).mockImplementation(async () => scope() === secondary ? "pending" : "active");
    expect(await (await request()).json()).toHaveProperty("v24.awaitingApproval", true);
    expect(verify).toHaveBeenCalledTimes(1);
    for (const realm of [onyxV24Realm, legacy + "/other"]) {
      vi.stubEnv("RUBRIC_REALM", realm);
      expect(await (await request("?work=index")).json()).not.toHaveProperty("v24");
    }
    vi.stubEnv("RUBRIC_REALM", legacy).stubEnv("RUBRIC_CHAIN_ID", "gnoland-1");
    expect(await (await request("?work=verify")).json()).toEqual({ results: [], indexed: false, index: null });
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it("isolates a malformed legacy window, saves V24 progress and releases the failed lease", async () => {
    const bad = headers(onyxV24FirstBlock - 1, head);
    bad.block_metas[1].header.height = String(head + 1);
    vi.mocked(rpcRead).mockResolvedValueOnce(bad);
    const response = await request("?work=index");
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "Monitor unavailable.", v24: { index: { height: head } } });
    expect(await monitorState(primary)).toMatchObject({ height: 0, healthy: 0 });
    expect(await monitorState(secondary)).toMatchObject({ height: head });
    expect(await (await request("?work=index")).json()).toHaveProperty("index.height", head);
  });

  it("returns partial failure when secondary work fails without corrupting the primary heartbeat", async () => {
    vi.mocked(backfillTasks).mockImplementation(async () => {
      if (scope() === secondary) throw new Error("internal detail");
      return 0;
    });
    const response = await request();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ indexed: true, v24: { error: "Monitor unavailable." } });
    expect(await monitorState(primary)).toMatchObject({ healthy: 1 });
    expect(await monitorState(secondary)).toMatchObject({ healthy: 0 });
  });
});
