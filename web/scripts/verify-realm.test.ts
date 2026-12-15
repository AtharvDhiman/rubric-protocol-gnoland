import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onyxAdmin, onyxOperator, onyxV25Realm } from "../lib/realm-release";
import { onyxV24Realm } from "../lib/onyx-v24";

const chain = vi.hoisted(() => ({
  network: () => ({ chainId: process.env.RUBRIC_CHAIN_ID, realm: process.env.RUBRIC_REALM }),
  chainHead: vi.fn(async () => ({ height: 1 })),
  realmStatus: async () => "active",
  getSettings: vi.fn(),
  getStats: async () => ({}),
  workflowVersion: async () => "rubric-workflow-v1",
  quorumVersion: async () => "rubric-quorum-v1",
  isReviewer: vi.fn(),
  getQuorumVerifier: vi.fn(),
}));
vi.mock("../lib/server/chain", () => chain);

const config = { admin: onyxAdmin, verifier: onyxOperator, feeRecipient: onyxAdmin, maxBounty: 100_000,
  paused: false, feeBps: 200, grace: 604800, challengeWindow: 86400, panelCommitSeconds: 300 };
const argv = process.argv;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("RUBRIC_CHAIN_ID", "onyx-1");
  vi.stubEnv("RUBRIC_RPC", "https://rpc.onyx.testnets.gno.land");
  vi.stubEnv("RUBRIC_REALM", onyxV25Realm);
  vi.spyOn(console, "log").mockImplementation(() => {});
  chain.getSettings.mockResolvedValue(config);
});
afterEach(() => {
  process.argv = argv;
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

function verify(...args: string[]) {
  process.argv = ["node", "verify-realm.mts", ...args];
  return import("./verify-realm.mjs");
}

it.each(["v25-open", "v25-paused"])("limits %s to standard bounties", async stage => {
  chain.getSettings.mockResolvedValue({ ...config, paused: stage === "v25-paused" });
  await verify(stage);
  expect(chain.isReviewer).not.toHaveBeenCalled();
  expect(chain.getQuorumVerifier).not.toHaveBeenCalled();
  expect(JSON.parse(vi.mocked(console.log).mock.calls[0][0])).toMatchObject({
    stage, scope: "standard bounties only", reviewerPermissions: "not checked", quorumVerifierPermissions: "not checked",
  });
});

it.each([["onyx-1", onyxV24Realm], ["gnoland-1", onyxV25Realm], ["dev", onyxV25Realm]])(
  "refuses %s %s before any RPC", async (chainId, realm) => {
    vi.stubEnv("RUBRIC_CHAIN_ID", chainId);
    vi.stubEnv("RUBRIC_REALM", realm);
    await expect(verify("v25-open")).rejects.toThrow("exact Onyx V25");
    expect(chain.chainHead).not.toHaveBeenCalled();
  });

it.each([{ admin: onyxOperator }, { feeRecipient: onyxOperator }, { verifier: onyxAdmin }, { paused: true },
  { maxBounty: 100_001 }, { feeBps: 201 }, { panelCommitSeconds: 43200 }])("rejects changed terms %j", async delta => {
  chain.getSettings.mockResolvedValue({ ...config, ...delta });
  await expect(verify("v25-open")).rejects.toThrow();
  expect(console.log).not.toHaveBeenCalled();
});

it("keeps the full open check strict about shared role addresses", async () => {
  await expect(verify("open", onyxAdmin, onyxOperator, onyxAdmin, onyxOperator)).rejects.toThrow("distinct public role");
});
