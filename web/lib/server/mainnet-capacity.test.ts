import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { creator } from "../mainnet-deployment.mjs";
import { mainnetBountyCap, type RealmConfig } from "../circuit";
import { fundingError } from "./dashboard";
import { inMainnet } from "./realm-context";

const mocks = vi.hoisted(() => ({ stats: vi.fn(), tasks: vi.fn(), standard: vi.fn() }));
vi.mock("./mainnet-review", () => ({ standardMainnetTask: mocks.standard }));
vi.mock("./chain", () => ({ getStats: mocks.stats, getTasks: mocks.tasks }));
vi.mock("./gnokey", () => ({ verifierConfigured: () => true }));
vi.mock("../verifier", () => ({ judgeConfigured: () => true }));

const config: RealmConfig = {
  admin: creator, feeRecipient: creator, verifier: "g1" + "v".repeat(38), feeBps: 200,
  maxBounty: mainnetBountyCap, paused: false, grace: 604800, challengeWindow: 86400, panelCommitSeconds: 43200,
};
const read = (balance: number) => inMainnet(() => fundingError(config, {
  funded: true, signerMatches: true, funds: { fee: 20_000, balance },
}));

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:")
    .stubEnv("VERCEL", "").stubEnv("RUBRIC_MAINNET_AUTOPAY", "enabled").stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", "3");
  mocks.stats.mockResolvedValue({ open: 1, submitted: 1 });
  mocks.standard.mockResolvedValue(true);
  mocks.tasks.mockResolvedValue([{ status: "OPEN", id: "a" }, { status: "SUBMITTED", id: "b" }]);
});
afterEach(() => vi.unstubAllEnvs());

it("requires coverage for outstanding standard work plus the new bounty", async () => {
  expect(await read(809_999)).toMatch(/reserve/);
  expect(await read(810_000)).toBeUndefined();
  vi.stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", "2");
  expect(await read(3_000_000)).toMatch(/budget/);
  vi.stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", "0");
  expect(await read(3_000_000)).toMatch(/budget/);
});

it("excludes manual workflows only with a complete and distinct set of open tasks", async () => {
  const manual = { id: "a", status: "OPEN", revisionLimit: 2 };
  mocks.tasks.mockResolvedValueOnce([manual]).mockResolvedValueOnce([manual, manual])
    .mockResolvedValueOnce([manual, { status: "SUBMITTED", id: "b" }]);
  expect(await read(540_000)).toMatch(/reserve/);
  expect(await read(540_000)).toMatch(/reserve/);
  expect(await read(540_000)).toBeUndefined();
});

it("does not charge manual project milestones to the automatic budget and keeps uncertain tasks covered", async () => {
  mocks.standard.mockResolvedValue(false);
  expect(await read(270_000)).toBeUndefined();
  mocks.standard.mockRejectedValue(new Error("RPC unavailable"));
  expect(await read(270_000)).toMatch(/reserve/);
  mocks.tasks.mockRejectedValueOnce(new Error("list unavailable"));
  expect(await read(270_000)).toMatch(/reserve/);
  mocks.stats.mockRejectedValueOnce(new Error("stats unavailable"));
  expect(await read(270_000)).toMatch(/capacity/);
});
