import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Telemetry, type Report } from "../../components/Telemetry";
import type { RealmConfig } from "../circuit";
import { onyxV24Realm } from "../onyx-v24";
import { chainHead, walletFunds } from "./chain";
import { health } from "./dashboard";
import { verifierConfigured } from "./gnokey";
import { inOnyxV24 } from "./realm-context";
import { onyxRPC } from "./rpc";
import { monitorState, quotaUsed } from "./storage";

vi.mock("./chain", async () => {
  const { network } = await import("./realm-context");
  return {
    scope: () => network().chainId + ":" + network().realm,
    chainHead: vi.fn(),
    walletFunds: vi.fn(),
  };
});
vi.mock("./gnokey", () => ({
  signingKey: async () => ({}), keyAddress: async () => "verifier", verifierConfigured: vi.fn(() => true),
}));
vi.mock("./storage", () => ({
  quotaUsed: vi.fn(async () => 1),
  monitorState: vi.fn(),
  queueCounts: async () => [
    { status: "queued", count: 2 }, { status: "retry", count: 1 }, { status: "running", count: 1 },
    { status: "dead", count: 3 }, { status: "completed", count: 19 },
  ],
}));

const config: RealmConfig = {
  admin: "admin", verifier: "verifier", feeRecipient: "treasury", maxBounty: 100_000, paused: false,
  feeBps: 200, grace: 604800,
};
const legacy = onyxV24Realm.replace(/\/v24$/, "");
const checkpoint = { height: 2_000_000, lastRun: null, lastWork: null, healthy: null, result: null };
const secret = "scheduler".repeat(4);
const v24Health = () => inOnyxV24<Report["health"]>(() => health(config), () => { throw Error("V24 disabled"); });

beforeEach(() => {
  vi.stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_REALM", legacy)
    .stubEnv("RUBRIC_RPC", onyxRPC).stubEnv("RUBRIC_EXPLORER", "https://onyx.testnets.gno.land")
    .stubEnv("RUBRIC_MONITOR_V24", "both").stubEnv("CRON_SECRET", secret).stubEnv("VERCEL", "1");
  vi.mocked(monitorState).mockResolvedValue(checkpoint);
  vi.mocked(chainHead).mockResolvedValue({ height: checkpoint.height, time: 1, latency: 8, rpc: onyxRPC });
  vi.mocked(walletFunds).mockResolvedValue({ balance: 5_020_000, fee: 20_000 });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

function markup(h: Report["health"], monitor = true) {
  const analytics: Report["analytics"] = {
    total: 0, paid_count: 0, volume: 0, fees: 0, returned: 0, posters: 0, workers: 0, ai: 0,
    humans: 0, expired: 0, cancelled: 0, decided: 0, confidence: null, approval: null, meanVerdictMs: null,
    meanSettlementMs: null, verdictTimingSamples: 0, settlementTimingSamples: 0, categories: [],
  };
  const stats = { open: 0, submitted: 50, held: 0, settled: 0, refunded: 0, locked: 0, paid: 0 };
  return renderToStaticMarkup(<Telemetry report={{ health: h, queue: [], analytics }}
    config={config} monitor={monitor} stats={stats} circuitPath="/v24/circuit" />);
}

it("reports a caught-up index without inventing a verifier heartbeat", async () => {
  const result = await v24Health();
  expect(result).toMatchObject({ lagBlocks: 0, monitor: "No heartbeat", scheduledRetries: "configured" });
  expect(monitorState).toHaveBeenCalledWith("onyx-1:" + onyxV24Realm);
  expect(quotaUsed).toHaveBeenCalledWith("onyx-1:" + legacy);
  expect(JSON.stringify(result)).not.toContain(secret);
  const html = markup(result);
  expect(html).toContain("Caught up");
  expect(html).toContain("No heartbeat");
  expect(html).toContain("Configured");
  expect(html).toContain("<strong>4</strong><span>Active verifier jobs</span>");
});

it.each([1, 5207])("shows %i blocks of lag independently of recent verification", async (lag) => {
  const indexed = checkpoint.height - lag;
  vi.mocked(monitorState).mockResolvedValue({ ...checkpoint, height: indexed, lastRun: Date.now(), healthy: 1 });
  vi.stubEnv("RUBRIC_MONITOR_V24", "index");
  const result = await v24Health();
  expect(result).toMatchObject({ height: checkpoint.height, indexed, lagBlocks: lag, monitor: "Running", scheduledRetries: "off" });
  for (const monitor of [true, false]) {
    const html = markup(result, monitor);
    expect(html).toContain(lag === 1 ? "1 block behind" : "5207 blocks behind");
    expect(html).toContain("Chain head · 2000000");
    expect(html).toContain("Indexed through · " + indexed);
    expect(html).toContain("Recent");
    expect(html).toContain("Off");
    expect(html).toContain("/v24/circuit?view=" + (monitor ? "stats" : "monitor"));
  }
});

it.each([undefined, "unknown", "off", "index"])("does not infer secondary retries under policy %s", async policy => {
  vi.stubEnv("RUBRIC_MONITOR_V24", policy);
  expect((await v24Health()).scheduledRetries).toBe("off");
  expect((await health(config)).scheduledRetries).toBe("configured");
});

it("does not advertise retries without a credential, a matching signer, funds or trusted Onyx configuration", async () => {
  vi.stubEnv("CRON_SECRET", "too short");
  expect((await v24Health()).scheduledRetries).toBe("unavailable");
  vi.stubEnv("CRON_SECRET", secret);
  expect((await health({ ...config, verifier: "other" })).scheduledRetries).toBe("unavailable");
  vi.mocked(verifierConfigured).mockReturnValueOnce(false);
  expect((await v24Health()).scheduledRetries).toBe("unavailable");
  vi.mocked(walletFunds).mockRejectedValueOnce(Error("Unavailable"));
  expect((await v24Health()).scheduledRetries).toBe("unavailable");
  vi.mocked(walletFunds).mockResolvedValueOnce({ balance: 5_019_999, fee: 20_000 });
  expect((await v24Health()).scheduledRetries).toBe("unavailable");
  vi.stubEnv("RUBRIC_RPC", "https://example.invalid");
  expect((await health(config)).scheduledRetries).toBe("unavailable");
  vi.stubEnv("RUBRIC_CHAIN_ID", "gnoland-1");
  expect((await health(config)).scheduledRetries).toBe("off");
});

it("distinguishes missing or inconsistent sources from zero lag", async () => {
  vi.mocked(chainHead).mockImplementationOnce(() => { throw Error("RPC unavailable"); });
  const missingHead = await v24Health();
  expect(missingHead).toMatchObject({ height: null, lagBlocks: null, scheduledRetries: "unavailable" });
  expect(markup(missingHead)).toContain("Chain head · Unavailable");
  vi.mocked(monitorState).mockRejectedValueOnce(Error("Storage unavailable"));
  const missingState = await v24Health();
  expect(missingState).toMatchObject({ monitor: "Unavailable", lagBlocks: null, scheduledRetries: "unavailable" });
  expect(markup(missingState)).toContain("Receipt lag is unknown.");
  for (const height of [0, checkpoint.height + 1]) {
    vi.mocked(monitorState).mockResolvedValueOnce({ ...checkpoint, height, lastRun: Date.now(), healthy: 1 });
    const result = await v24Health();
    expect(result).toMatchObject({ monitor: "Running", lagBlocks: null });
    expect(markup(result)).not.toContain("Caught up");
  }
});

it("keeps stale, failed and invalid heartbeat observations separate", async () => {
  vi.mocked(monitorState)
    .mockResolvedValueOnce({ ...checkpoint, lastRun: Date.now() - 7_300_000, healthy: 1 })
    .mockResolvedValueOnce({ ...checkpoint, lastRun: Date.now(), healthy: 0 })
    .mockResolvedValueOnce({ ...checkpoint, lastRun: Date.now() + 60_000, healthy: 1 });
  expect((await v24Health()).monitor).toBe("Stale");
  expect((await v24Health()).monitor).toBe("Error");
  expect(await v24Health()).toMatchObject({ monitor: "Unavailable", lastRun: null, scheduledRetries: "unavailable" });
});
