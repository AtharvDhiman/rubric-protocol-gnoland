import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as legacy, POST as submitLegacy } from "@/app/api/circuit/route";
import { GET as monitor } from "@/app/api/circuit/monitor/route";
import { GET as v24, POST as submitV24 } from "@/app/api/v24/circuit/route";
import { GET as v25, POST as submitV25 } from "@/app/api/v25/circuit/route";
import { GET as health } from "@/app/api/v25/circuit/health/route";
import { GET as workflows } from "@/app/api/v25/workflows/route";
import { GET as session } from "@/app/api/v25/session/route";
import type { RealmConfig } from "../circuit";
import { hashRubricHex, hashSubmissionHex } from "../hash";
import { onyxV24Realm } from "../onyx-v24";
import { onyxAdmin, onyxLegacyRealm, onyxOperator, onyxV25FirstBlock, onyxV25Realm } from "../realm-release";
import { chainHead, chainTime, getSettings, getStats, getTask, realmStatus, scope, signSettlement, walletFunds, workflowVersion } from "./chain";
import { githubWebhookSecret } from "./github-webhook";
import { keyAddress, signingKey, verifierConfigured } from "./gnokey";
import { runMonitor } from "./monitor";
import { inOnyxV25, receiptFloor, verifierResources } from "./realm-context";
import { onyxRPC } from "./rpc";
import { checkDatabase, jobStatus, readEvidence } from "./storage";

const cookieRead = vi.fn();
const deferred: Array<() => Promise<void>> = [];
const verified: string[] = [];
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookieRead }) }));
vi.mock("next/server", () => ({ after: (callback: () => Promise<void>) => deferred.push(callback) }));
vi.mock("./verify", async original => ({
  ...await original<typeof import("./verify")>(),
  verify: async () => { verified.push(scope()); return "local test"; },
}));
vi.mock("./gnokey", () => ({ signingKey: vi.fn(), keyAddress: vi.fn(), verifierConfigured: vi.fn() }));
vi.mock("./chain", async original => ({
  ...await original<typeof import("./chain")>(),
  chainHead: vi.fn(), chainTime: vi.fn(), realmStatus: vi.fn(), getSettings: vi.fn(), getStats: vi.fn(),
  getTask: vi.fn(), walletFunds: vi.fn(), workflowVersion: vi.fn(), quorumVersion: vi.fn(), signSettlement: vi.fn(),
}));
vi.mock("./monitor", async original => ({ ...await original<typeof import("./monitor")>(), runMonitor: vi.fn() }));

const config: RealmConfig = {
  admin: onyxAdmin, verifier: onyxOperator, feeRecipient: onyxAdmin, maxBounty: 100_000,
  paused: false, feeBps: 200, grace: 604800, panelCommitSeconds: 300,
};
const read = (query = "") => new Request("https://example.test/api/circuit?" + query);
const funds = "funds=1&viewer=" + onyxAdmin;
const funding = funds + "&funding=1";
const secret = "scheduled-check".repeat(2);

describe("Onyx V25 release", () => {
  beforeEach(async () => {
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network access"); }));
    vi.stubEnv("RUBRIC_REALM", onyxLegacyRealm).stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_RPC", onyxRPC)
      .stubEnv("RUBRIC_EXPLORER", "https://onyx.testnets.gno.land").stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v25")
      .stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:").stubEnv("VERCEL", "0")
      .stubEnv("JUDGE_PROVIDER", "gemini").stubEnv("GEMINI_API_KEY", "local-test-only").stubEnv("CRON_SECRET", secret);
    vi.mocked(realmStatus).mockResolvedValue("active");
    vi.mocked(getSettings).mockResolvedValue(config);
    vi.mocked(getStats).mockResolvedValue({ open: 0, submitted: 0, held: 0, settled: 0, refunded: 0, locked: 0, paid: 0 });
    vi.mocked(chainHead).mockResolvedValue({ rpc: onyxRPC, height: onyxV25FirstBlock + 1, time: 2_000_000_000, latency: 1 });
    vi.mocked(chainTime).mockResolvedValue(2_000_000_000);
    vi.mocked(workflowVersion).mockResolvedValue("rubric-workflow-v1");
    vi.mocked(walletFunds).mockResolvedValue({ balance: 8_000_000, fee: 20_000 });
    vi.mocked(verifierConfigured).mockReturnValue(true);
    vi.mocked(signingKey).mockResolvedValue({ name: "fixture", bin: "fixture", home: "fixture", wsl: false });
    vi.mocked(keyAddress).mockResolvedValue(onyxOperator);
    await checkDatabase();
  });
  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    expect(signSettlement).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("keeps V25 disabled on old builds or unsupported deployments", async () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", undefined);
    expect((await v25(read(funding))).status).toBe(503);
    expect((await v24(read(funding))).status).toBe(200);
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v25").stubEnv("RUBRIC_CHAIN_ID", "gnoland-1");
    expect((await v25(read(funding))).status).toBe(503);
    expect((await health()).status).toBe(503);
    expect((await session(read())).status).toBe(503);
  });

  it.each(["paused", "v25"])("gates new deposits separately from legacy recovery and settlement in %s", async release => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", release);
    for (const [route, realm] of [[legacy, onyxLegacyRealm], [v24, onyxV24Realm]] as const) {
      expect((await route(read(funding))).status).toBe(409);
      expect(await (await route(read(funds))).json()).toMatchObject({ realm, fee: 20_000 });
      expect(await (await route(read("view=create"))).json()).toMatchObject({ ready: true, fundingError: expect.any(String) });
    }
    expect((await v25(read("funding=1"))).status).toBe(400);
    expect((await v25(read(funding))).status).toBe(release === "paused" ? 409 : 200);
    expect(await (await v25(read(funds))).json()).toMatchObject({ realm: onyxV25Realm, fee: 20_000 });
    for (const response of [await v25(read("view=create")), await workflows(read()), await health()]) {
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.realm ?? body.network.realm).toBe(onyxV25Realm);
      expect(Boolean(body.fundingError)).toBe(release === "paused");
    }
  });

  it("rechecks fee, operator, limits, voting, model and gas before accepting new V25 escrow", async () => {
    expect((await v25(read(funding))).status).toBe(200);
    const changes: Partial<RealmConfig>[] = [
      { admin: onyxOperator }, { verifier: onyxAdmin }, { feeRecipient: onyxOperator }, { paused: true },
      { panelCommitSeconds: 43_200 }, { maxBounty: 100_001 }, { feeBps: 201 },
    ];
    for (const change of changes) {
      vi.mocked(getSettings).mockResolvedValueOnce({ ...config, ...change });
      expect((await v25(read(funding))).status).toBe(409);
    }
    vi.mocked(keyAddress).mockResolvedValueOnce(onyxAdmin);
    expect((await v25(read(funding))).status).toBe(409);
    vi.mocked(walletFunds).mockResolvedValueOnce({ balance: 0, fee: 20_000 });
    expect((await v25(read(funding))).status).toBe(409);
    vi.mocked(verifierConfigured).mockReturnValueOnce(false);
    expect((await v25(read(funding))).status).toBe(409);
    vi.stubEnv("GEMINI_API_KEY", "");
    expect((await v25(read(funding))).status).toBe(409);
    expect((await v25(read(funds))).status).toBe(200);
  });

  it("isolates sessions, webhook secrets and receipt indexing while sharing the verifier quota", async () => {
    vi.stubEnv("RUBRIC_ORIGIN", "https://example.test").stubEnv("RUBRIC_GITHUB_WEBHOOK_SECRET", "primary")
      .stubEnv("RUBRIC_GITHUB_WEBHOOK_SECRET_V24", "secondary");
    expect(await (await session(read())).json()).toMatchObject({ network: { realm: onyxV25Realm } });
    expect(cookieRead).toHaveBeenCalledWith("__Host-rubric_session_v25");
    await inOnyxV25(async () => {
      expect(receiptFloor()).toBe(onyxV25FirstBlock);
      expect(verifierResources(scope())).toBe("onyx-1:" + onyxLegacyRealm);
      for (const value of ["primary", "secondary", "distinct"]) {
        vi.stubEnv("RUBRIC_GITHUB_WEBHOOK_SECRET_V25", value);
        expect(githubWebhookSecret()).toBe(value === "distinct" ? value : "");
      }
    }, () => { throw new Error("Unexpected disabled realm"); });
    expect(scope()).toBe("onyx-1:" + onyxLegacyRealm);
  });

  it("keeps evidence and deferred jobs in the original escrow realm even when all new funding is paused", async () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "paused").stubEnv("VERCEL", "1");
    const id = "b".repeat(32);
    const rubricHash = hashRubricHex({ title: "Existing work", clauses: ["Deliver the report."] });
    vi.mocked(getTask).mockImplementation(async () => ({
      id, poster: onyxAdmin, worker: "g1" + "c".repeat(38), signer: "", status: "SUBMITTED", method: "",
      rubricHash, submissionHash: hashSubmissionHex(scope()), holdHash: "", verdictHash: "", amount: 5000,
      deadline: 2_010_000_000, decidedAt: 0, confidence: 0,
    }));
    const realms = [onyxLegacyRealm, onyxV24Realm, onyxV25Realm].map(realm => "onyx-1:" + realm);
    await Promise.all([submitLegacy, submitV24, submitV25].map(async (route, i) => {
      const value = realms[i];
      const response = await route(new Request("https://example.test/api/circuit", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submission", id, value }),
      }));
      expect(response.status).toBe(200);
      expect(await jobStatus(value, id)).toBeTruthy();
      expect(await readEvidence(value, id, "submission", hashSubmissionHex(value))).toBe(value);
      expect(await readEvidence(value, id, "submission", hashSubmissionHex(realms[(i + 1) % 3]))).toBeFalsy();
    }));
    expect(deferred).toHaveLength(3);
    await Promise.all(deferred.map(callback => callback()));
    expect(verified.sort()).toEqual(realms.sort());
  });

  it("schedules each enabled realm once within a shared budget and respects index-only permissions", async () => {
    vi.stubEnv("RUBRIC_MONITOR_V24", "both").stubEnv("RUBRIC_MONITOR_V25", "index");
    const realms: string[] = [];
    vi.mocked(runMonitor).mockImplementation(async () => {
      realms.push(scope());
      return { results: [], indexed: false, index: null };
    });
    const run = (work: string) => monitor(new Request("https://example.test/api/circuit/monitor?work=" + work,
      { headers: { authorization: "Bearer " + secret } }));
    const response = await run("both");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ v24: { indexed: false }, v25: { indexed: false } });
    expect(new Set(realms)).toEqual(new Set([onyxLegacyRealm, onyxV24Realm, onyxV25Realm].map(r => "onyx-1:" + r)));
    const calls = vi.mocked(runMonitor).mock.calls;
    expect(calls.map(([mode]) => mode)).toEqual(["both", "both", "index"]);
    expect(calls[2][1]!.jobs).toBe(calls[0][1]!.jobs);
    expect(calls[2][1]!.indexUntil).toBeLessThanOrEqual(Date.now() + 80_000);
    expect(await (await run("verify")).json()).not.toHaveProperty("v25");
    vi.stubEnv("RUBRIC_MONITOR_V25", "both");
    expect(await (await run("verify")).json()).toHaveProperty("v25");
    expect(calls.at(-1)![1]!.verifyUntil).toBeLessThanOrEqual(Date.now() + 40_000);
  });
});
