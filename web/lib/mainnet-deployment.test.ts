import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/mainnet/deployment/route";
import { verifyMainnet } from "./server/mainnet-upload.mjs";
import { chain, height, realm, uploadHash, enablement } from "./mainnet-deployment.mjs";

vi.mock("./server/mainnet-upload.mjs", () => ({ verifyMainnet: vi.fn() }));
const verify = vi.mocked(verifyMainnet);
const lookup = (suffix = "") => GET(new Request("https://example.org/api/mainnet/deployment" + suffix));
const upload = { verified: true, height, hash: uploadHash, index: 1, time: "2026-12-16T18:37:20Z", maxDeposit: "10500000ugnot" };
const base = { chain, realm, creator: realm.split("/")[2], upload, observedHeight: height + 1 };
const enabled = { ...enablement, verified: true, time: "2026-12-16T19:37:26Z" };
const active = { ...base, observedHeight: enablement.height, activation: "live", enablement: enabled,
  callable: true, paused: true, config: {} };

describe("mainnet deployment read API", () => {
  afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

  it("does not accept network, path or transaction overrides", async () => {
    for (const query of ["?chain=onyx-1", "?realm=other", "?hash=abc", "?rpc=http://example.org"])
      expect((await lookup(query)).status).toBe(400);
    expect(verify).not.toHaveBeenCalled();
  });

  it("shares simultaneous checks but obtains fresh state after activation", async () => {
    const waiting = { ...base, activation: "pending", callable: false, paused: null, reason: "waiting" };
    verify.mockResolvedValueOnce(waiting);
    const results = await Promise.all([lookup(), lookup()]);
    expect(verify).toHaveBeenCalledTimes(1);
    for (const response of results) {
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({ activation: "pending", callable: false, paused: null, upload });
    }
    verify.mockResolvedValueOnce(active);
    const live = await (await lookup()).json();
    expect(live).toMatchObject({ callable: true, paused: true, upload, enablement: enabled });
    expect(live).not.toHaveProperty("config");
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it("returns an unavailable status without caching RPC errors", async () => {
    verify.mockRejectedValueOnce(new Error("upstream response"));
    const result = await lookup();
    expect(result.status).toBe(503);
    expect(await result.text()).not.toContain("upstream response");
    verify.mockResolvedValueOnce({ ...base, activation: "rejected", callable: false, paused: null, reason: "rejected" });
    expect(await (await lookup()).json()).toMatchObject({ activation: "rejected", callable: false });
  });

  it("limits repeated checks per client in production", async () => {
    vi.stubEnv("VERCEL", "1");
    verify.mockResolvedValue(active);
    for (let i = 0; i < 10; i++) expect((await lookup()).status).toBe(200);
    expect((await lookup()).status).toBe(429);
    expect(verify).toHaveBeenCalledTimes(10);
  });
});
