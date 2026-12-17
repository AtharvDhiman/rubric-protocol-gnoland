import { afterEach, describe, expect, it, vi } from "vitest";
import { readMainnetOverview } from "./server/mainnet-overview";
import { verifyMainnet } from "./server/mainnet-upload.mjs";
import { chain, creator, realm, uploadHash, height, enablement } from "./mainnet-deployment.mjs";
import { mainnetRPC } from "./server/rpc";

vi.mock("./server/mainnet-upload.mjs", () => ({ verifyMainnet: vi.fn() }));
const verify = vi.mocked(verifyMainnet);
async function freshRoute() {
  vi.resetModules();
  const { GET } = await import("@/app/api/mainnet/overview/route");
  return (suffix = "") => GET(new Request("https://example.org/api/mainnet/overview" + suffix));
}
const observedHeight = enablement.height + 10;
const config = {
  admin: creator, verifier: creator, feeRecipient: creator, paused: true,
  maxBounty: 50_000_000, feeBps: 200, grace: 604800, challengeWindow: 86400, panelCommitSeconds: 43200,
};
const stats = { open: 0, submitted: 0, held: 0, proposed: 0, disputed: 0, settled: 0, refunded: 0,
  locked: 0, paid: 0, fees: 0, returned: 0 };
const active = {
  chain, realm, creator, observedHeight, activation: "live", callable: true, paused: config.paused, config,
  upload: { verified: true, hash: uploadHash, height, index: 1, time: "2026-12-16T18:37:20Z", maxDeposit: "10500000ugnot" },
  enablement: { ...enablement, verified: true, time: "2026-12-16T19:37:26Z" },
};
const task = {
  id: "a".repeat(32), poster: creator, worker: "", signer: "", rubricHash: "b".repeat(64),
  submissionHash: "", holdHash: "", verdictHash: "", amount: 50000, deadline: 1_900_000_000,
  decidedAt: 0, confidence: 0, status: "OPEN", method: "",
};

function fixture() {
  verify.mockResolvedValue(active);
  const head = { node_info: { network: String(chain) }, sync_info: {
    latest_block_height: String(observedHeight), latest_block_time: new Date().toISOString(), catching_up: false,
  } };
  const views: Record<string, unknown> = { config, stats, "list/0": [] };
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const { origin, pathname, searchParams } = new URL(url);
    expect(origin).toBe(mainnetRPC);
    expect(init.method ?? "GET").toBe("GET");
    expect(init.redirect).toBe("error");
    expect(init.cache).toBe("no-store");
    if (pathname === "/status") return Response.json({ result: head });
    expect(pathname).toBe("/abci_query");
    expect(searchParams.get("path")).toBe('"vm/qrender"');
    expect(searchParams.get("height")).toBe(String(observedHeight));
    const input = Buffer.from(searchParams.get("data")!.slice(2), "hex").toString();
    expect(input.startsWith(realm + ":")).toBe(true);
    const value = views[input.slice(realm.length + 1)];
    const Data = Buffer.from(JSON.stringify(value)).toString("base64");
    return Response.json({ result: { response: { ResponseBase: { Error: null, Data } } } });
  });
  vi.stubGlobal("fetch", fetcher);
  return { head, views, fetcher };
}

describe("read-only mainnet overview", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

  it("uses only the pinned realm and reports chain data independent of the Onyx app", async () => {
    vi.stubEnv("RUBRIC_CHAIN_ID", "onyx-1");
    vi.stubEnv("RUBRIC_REALM", realm + "/v25");
    vi.stubEnv("RUBRIC_RPC", "https://rpc.onyx.testnets.gno.land");
    const { views, fetcher } = fixture();
    views.stats = { ...stats, open: 1, locked: task.amount };
    views["list/0"] = [task];
    const info = await readMainnetOverview();
    expect(info).toMatchObject({ chain, realm, observedHeight, activation: "live", callable: true, paused: true,
      config, stats: views.stats, tasks: [task], upload: { verified: true, hash: uploadHash, height },
      enablement: { verified: true, hash: enablement.hash, storageDeposit: enablement.storageDeposit } });
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(process.env.RUBRIC_CHAIN_ID).toBe("onyx-1");
  });

  it("rejects an unverified activation, stale mainnet head or wrong network", async () => {
    const { head } = fixture();
    verify.mockResolvedValueOnce({ ...active, enablement: { ...active.enablement, verified: false } });
    await expect(readMainnetOverview()).rejects.toThrow();
    head.sync_info.latest_block_time = new Date(Date.now() - 300_000).toISOString();
    await expect(readMainnetOverview()).rejects.toThrow();
    head.node_info.network = "onyx-1";
    head.sync_info.latest_block_time = new Date().toISOString();
    await expect(readMainnetOverview()).rejects.toThrow();
  });

  it("rejects partial, contradictory and malformed views instead of showing zero amounts", async () => {
    const { views } = fixture();
    for (const patch of [
      { stats: { ...stats, locked: -1 } },
      { stats: { ...stats, paid: Number.MAX_SAFE_INTEGER + 1 } },
      { stats: { ...stats, fees: undefined } },
      { stats: { ...stats, open: 1 } },
      { "list/0": [{ ...task, id: "invalid" }], stats: { ...stats, open: 1 } },
      { "list/0": [task, task], stats: { ...stats, open: 2 } },
      { config: { ...config, paused: false } },
    ]) {
      Object.assign(views, { stats, config, "list/0": [] }, patch);
      await expect(readMainnetOverview()).rejects.toThrow();
    }
  });

  it("shares checks for ten seconds and refuses to serve expired data on RPC failure", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fixture();
    const lookup = await freshRoute();
    const results = await Promise.all([lookup(), lookup(), lookup()]);
    for (const response of results) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({ paused: true, config, stats, tasks: [] });
    }
    expect((await lookup()).status).toBe(200);
    expect(verify).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_001);
    verify.mockRejectedValueOnce(new Error("upstream details"));
    const down = await lookup();
    expect(down.status).toBe(503);
    expect(await down.text()).not.toContain("upstream details");
    expect((await lookup()).status).toBe(200);
    expect(verify).toHaveBeenCalledTimes(3);
  });

  it("rejects caller overrides and rate limits per client in production", async () => {
    fixture();
    vi.stubEnv("VERCEL", "1");
    const lookup = await freshRoute();
    for (const query of ["?chain=dev", "?height=1", "?rpc=http://example.org", "?realm=other"])
      expect((await lookup(query)).status).toBe(400);
    expect(verify).not.toHaveBeenCalled();
    for (let i = 0; i < 15; i++) expect((await lookup()).status).toBe(200);
    expect((await lookup()).status).toBe(429);
  });
});
