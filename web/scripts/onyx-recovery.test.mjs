import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recoverOnyx } from "./onyx-recovery.mjs";

const endpoint = "https://rubric-protocol-gnoland.vercel.app/api/circuit";
const health = {
  network: "onyx-1", realm: "gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit", callable: true,
};
const v25HealthUrl = "https://rubric-protocol-gnoland.vercel.app/api/v25/circuit/health";
const v25Health = { ...health, realm: health.realm + "/v25" };
const secret = "scheduler-test-only".repeat(2);
const index = remaining => ({ indexed: true, index: { remaining } });
const checkpoint = (v1, v24) => ({ ...index(v1), v24: index(v24) });
const fetchStub = vi.fn();
const urls = () => fetchStub.mock.calls.map(([url]) => url);
const indexCalls = () => urls().filter(url => url.endsWith("work=index")).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("WORKER_TOKEN", secret).stubEnv("RUN_VERIFIER", "false")
    .stubEnv("RUBRIC_API", "https://other.example/api/circuit");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", fetchStub.mockReset().mockResolvedValueOnce(Response.json(health)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("hosted recovery", () => {
  it("schedules index passes every 15 minutes while keeping hourly verification", () => {
    const workflow = readFileSync(new URL("../../.github/workflows/monitor.yml", import.meta.url), "utf8");
    expect(workflow).toContain('cron: "8,38,53 * * * *"');
    expect(workflow).toContain('cron: "23 * * * *"');
    expect(workflow).toContain("github.event.schedule == '23 * * * *' || (github.event_name == 'workflow_dispatch' && inputs.workload == 'both')");
    expect(workflow).toMatch(/workload:\s+description: [^\n]+\s+type: choice\s+default: both\s+options:\s+- index\s+- both/);
    expect(workflow).toContain("timeout-minutes: 5");
    expect(workflow).toContain("github.ref == 'refs/heads/main'");
    expect(workflow).toContain("node web/scripts/onyx-recovery.mjs");
  });

  it("catches up all three receipt indexes without requesting verification in index mode", async () => {
    fetchStub.mockResolvedValueOnce(Response.json({ ...checkpoint(615, 700), v25: index(735) }))
      .mockResolvedValueOnce(Response.json({ ...checkpoint(0, 0), v25: index(0) }));
    await recoverOnyx();
    expect(urls()).toEqual([endpoint + "/health", endpoint + "/monitor?work=index", endpoint + "/monitor?work=index"]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("retries a temporary preflight failure once and leaves an unavailable realm untouched", async () => {
    vi.stubEnv("RUN_VERIFIER", "true");
    fetchStub.mockReset().mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(Response.json({ ...health, callable: false }))
      .mockResolvedValueOnce(Response.json({ ...v25Health, callable: false }));
    const task = recoverOnyx();
    await vi.runAllTimersAsync();
    await task;
    expect(urls()).toEqual([endpoint + "/health", endpoint + "/health", v25HealthUrl]);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it.each([404, 503])("skips work when V1 is inactive and V25 is unavailable (%i)", async status => {
    fetchStub.mockReset().mockResolvedValueOnce(Response.json({ ...health, callable: false }))
      .mockResolvedValueOnce(new Response(null, { status }));
    await recoverOnyx();
    expect(urls()).toEqual([endpoint + "/health", v25HealthUrl]);
    expect(fetchStub.mock.calls.every(([, init]) => !init.headers.authorization)).toBe(true);
  });

  it("checks the exact V25 network and realm before calling the shared scheduler", async () => {
    for (const state of [{ network: "gnoland-1" }, { realm: health.realm }, { realm: health.realm + "/v24" }]) {
      fetchStub.mockReset().mockResolvedValueOnce(Response.json({ ...health, callable: false }))
        .mockResolvedValueOnce(Response.json({ ...v25Health, ...state }));
      await expect(recoverOnyx()).rejects.toThrow("Unexpected production realm.");
      expect(urls()).toEqual([endpoint + "/health", v25HealthUrl]);
      expect(fetchStub.mock.calls.every(([, init]) => !init.headers.authorization)).toBe(true);
    }
  });

  it("recovers V25 and V24 during a V1 outage, including a mixed 503 response", async () => {
    vi.stubEnv("RUN_VERIFIER", "true");
    const partial = v25 => Response.json({ error: "Monitor unavailable.", v24: index(10),
      v25: { results: [], ...v25 } }, { status: 503 });
    fetchStub.mockReset().mockResolvedValueOnce(Response.json({ ...health, callable: false }))
      .mockResolvedValueOnce(Response.json({ ...v25Health, fundingError: "New funding paused" }))
      .mockResolvedValueOnce(partial(index(1200)))
      .mockResolvedValueOnce(partial({ indexed: false, index: null }))
      .mockResolvedValueOnce(Response.json({ ...checkpoint(0, 51), v25: index(0) }))
      .mockResolvedValueOnce(partial(index(50)));
    await recoverOnyx();
    expect(urls()).toEqual([endpoint + "/health", v25HealthUrl, endpoint + "/monitor?work=index",
      endpoint + "/monitor?work=verify", endpoint + "/monitor?work=index", endpoint + "/monitor?work=index"]);
    for (const [url, init] of fetchStub.mock.calls) {
      expect(init.redirect).toBe("error");
      expect(init.headers.authorization).toBe(url.endsWith("/health") ? undefined : "Bearer " + secret);
    }
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("keeps V25 failures visible while V1 is inactive and never retries verification", async () => {
    vi.stubEnv("RUN_VERIFIER", "true");
    fetchStub.mockReset().mockResolvedValueOnce(Response.json({ ...health, callable: false }))
      .mockResolvedValueOnce(Response.json(v25Health))
      .mockResolvedValueOnce(Response.json({ ...index(0), v25: index(0) }))
      .mockResolvedValueOnce(Response.json({ error: secret, v25: { error: secret } }, { status: 503 }));
    await expect(recoverOnyx()).rejects.toThrow("A scheduled workload failed.");
    expect(urls().filter(url => url.endsWith("work=verify"))).toHaveLength(1);
    expect(JSON.stringify([console.log.mock.calls, console.warn.mock.calls])).not.toContain(secret);
  });

  it("refuses a missing V25 index checkpoint after preflighting a callable V25", async () => {
    fetchStub.mockReset().mockResolvedValueOnce(Response.json({ ...health, callable: false }))
      .mockResolvedValueOnce(Response.json(v25Health))
      .mockResolvedValueOnce(Response.json(checkpoint(0, 0)));
    await expect(recoverOnyx()).rejects.toThrow("A scheduled workload failed.");
    expect(indexCalls()).toBe(1);
  });

  it("checks both realms until each is within 50 blocks and carries no token on health checks", async () => {
    for (const [first, second] of [[3300, 2500], [1300, 900], [30, 51], [50, 25]]) {
      fetchStub.mockResolvedValueOnce(Response.json(checkpoint(first, second)));
    }
    await recoverOnyx();
    expect(urls()).toEqual([endpoint + "/health", ...Array(4).fill(endpoint + "/monitor?work=index")]);
    for (const [url, init] of fetchStub.mock.calls) {
      expect(init.redirect).toBe("error");
      expect(init.headers.authorization).toBe(url.endsWith("/health") ? undefined : "Bearer " + secret);
    }
  });

  it("retries only receipts when deferred or locked, even if verification fails", async () => {
    vi.stubEnv("RUN_VERIFIER", "true");
    fetchStub.mockResolvedValueOnce(Response.json({ ...index(1), v24: { deferred: true } }))
      .mockResolvedValueOnce(new Response(secret, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ indexed: false, index: null, v24: index(0) }))
      .mockResolvedValueOnce(Response.json(checkpoint(0, 0)));
    const task = expect(recoverOnyx()).rejects.toThrow("A scheduled workload failed.");
    await vi.runAllTimersAsync();
    await task;
    expect(indexCalls()).toBe(3);
    expect(urls().filter(url => url.endsWith("work=verify"))).toHaveLength(1);
  });

  it("bounds index catch-up at seven calls and reports unresolved lag", async () => {
    fetchStub.mockImplementation(async () => Response.json(checkpoint(9000, 0)));
    await recoverOnyx();
    expect(indexCalls()).toBe(7);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("stops before another full request would cross the four-minute time budget", async () => {
    fetchStub.mockImplementation(async () => {
      vi.advanceTimersByTime(51_000);
      return Response.json(checkpoint(0, 200));
    });
    await recoverOnyx();
    expect(indexCalls()).toBe(4);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("supports single-realm deployments, retries temporary failures and never logs response content", async () => {
    fetchStub.mockResolvedValueOnce(new Response(secret, { status: 503 }))
      .mockRejectedValueOnce(new Error(secret))
      .mockResolvedValueOnce(Response.json({ ...index(0), results: [{ result: secret }] }));
    const task = recoverOnyx();
    await vi.runAllTimersAsync();
    await task;
    expect(indexCalls()).toBe(3);
    expect(JSON.stringify([console.log.mock.calls, console.warn.mock.calls])).not.toContain(secret);
  });

  it.each([401, 403, 302, 200])("rejects refused, redirected or invalid responses (%i) without leaking data", async status => {
    fetchStub.mockResolvedValueOnce(Response.json({ index: { remaining: secret } }, { status }));
    await expect(recoverOnyx()).rejects.toThrow("A scheduled workload failed.");
    expect(indexCalls()).toBe(1);
    expect(console.log).not.toHaveBeenCalled();
  });

  it("sends no credentials to a different chain or realm and fails closed without a secret", async () => {
    for (const state of [{ network: "gnoland-1" }, { realm: "gno.land/r/other" }]) {
      fetchStub.mockReset().mockResolvedValueOnce(Response.json({ ...health, ...state }));
      await expect(recoverOnyx()).rejects.toThrow("Unexpected production realm.");
      expect(urls()).toEqual([endpoint + "/health"]);
    }
    vi.stubEnv("WORKER_TOKEN", "");
    fetchStub.mockReset();
    await expect(recoverOnyx()).rejects.toThrow("Missing scheduler credential.");
    expect(fetchStub).not.toHaveBeenCalled();
  });
});
