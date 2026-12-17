import { bech32 } from "@scure/base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { creator, enablement, height, realm } from "../mainnet-deployment.mjs";
import { onyxOperator } from "../realm-release";
import { validateHostedEnvironment } from "../../scripts/deployment-config.mjs";
import type { RealmConfig, Task } from "../circuit";
import type { Settlement } from "./storage";
import { signSettlement } from "./chain";
import { mainnetSignerMatches, mainnetVerifierAddress, signingKey, verifierConfigured, verifierKey } from "./gnokey";
import { inMainnet } from "./realm-context";

// No keyring, real wallet material, process or network access in this suite.
const mock = vi.hoisted(() => ({
  exec: vi.fn(), remove: vi.fn(), reserve: vi.fn(), head: vi.fn(), read: vi.fn(),
}));
vi.mock("node:child_process", () => ({ execFile: mock.exec }));
vi.mock("node:fs/promises", () => ({
  mkdtemp: async () => "/fake-temporary-home", copyFile: async () => {}, chmod: async () => {}, rm: mock.remove,
}));
vi.mock("./mainnet-budget", () => ({ reserveMainnetAttempt: mock.reserve }));
vi.mock("./rpc", async importOriginal => ({
  ...await importOriginal<typeof import("./rpc")>(), makeRpc: () => ({ head: mock.head, read: mock.read }),
}));

const address = (n: number) => bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(n)));
const verifier = address(1);
const fixtureWords = "fixture ".repeat(24).trim();
const env = {
  RUBRIC_CHAIN_ID: "onyx-1", RUBRIC_REALM: realm, RUBRIC_RPC: "https://rpc.onyx.testnets.gno.land",
  RUBRIC_ORIGIN: "https://host.example", DATABASE_URL: "postgresql://db.example/rubric",
  VERCEL: "1", VERCEL_ENV: "production", RUBRIC_MAINNET_AUTOPAY: "enabled",
  RUBRIC_MAINNET_VERIFIER_ADDRESS: verifier, RUBRIC_MAINNET_VERIFIER_MNEMONIC: fixtureWords,
};
const task: Task = {
  id: "a".repeat(32), poster: address(2), worker: address(3), amount: 100_000, status: "SUBMITTED",
  rubricHash: "b".repeat(64), submissionHash: "c".repeat(64), holdHash: "", verdictHash: "",
  signer: "", method: "", deadline: Math.floor(Date.now() / 1000) + 500, decidedAt: 0, confidence: 0,
  panelSize: 0, challenge: false,
};
const hash = "d".repeat(64);
const hold: Settlement = { hash, method: "RecordHold", args: [task.id, task.submissionHash, hash] };
const verdict: Settlement = { hash, method: "RecordVerdict", args: [...hold.args, "true", "83"] };
const config: RealmConfig = {
  admin: creator, verifier, feeRecipient: creator, paused: true, maxBounty: 100_000,
  grace: 604800, challengeWindow: 86400, feeBps: 200, panelCommitSeconds: 43200,
};
const sent = () => mock.exec.mock.calls.filter(([, args]) => args[0] === "maketx");
const settle = (decision = verdict, expected = task) =>
  inMainnet(() => signSettlement(verifier, decision, expected));

function fixture() {
  return {
    current: { ...task }, config: { ...config }, derived: verifier, coins: "270000ugnot",
    price: "1ugnot", status: "live", project: false, rpc: "https://rpc.gno.land", upload: height as number,
    height: enablement.height + 1, time: Date.now() / 1000,
  };
}
let state = fixture();
beforeEach(() => {
  state = fixture();
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  for (const name of ["RUBRIC_VERIFIER_MNEMONIC", "RUBRIC_VERIFIER_KEY", "RUBRIC_GNOKEY_HOME", "RUBRIC_GNOKEY_PASSWORD"])
    vi.stubEnv(name, undefined);
  mock.reserve.mockResolvedValue(undefined);
  mock.remove.mockResolvedValue(undefined);
  mock.exec.mockImplementation((_bin, args, _options, callback) => ({
    stdin: { on: vi.fn(), end: () => {
      const output = args[0] === "list" ? "0. rubric-mainnet-verifier (local) addr: " + state.derived :
        args[0] === "maketx" ? "OK!\nTX HASH: " + hash : "";
      callback(null, output, "");
    } },
  }));
  mock.head.mockImplementation(async () => ({ rpc: state.rpc, height: state.height, time: state.time }));
  mock.read.mockImplementation(async (path: string) => {
    const params = new URL(path, "https://rpc.gno.land").searchParams;
    const query = JSON.parse(params.get("path")!);
    const input = Buffer.from((params.get("data") ?? "").slice(2), "hex").toString();
    const payload = query === "vm/qpkgmeta_json" && input === realm
      ? { path: realm, status: state.status, creator, height: state.upload, max_deposit: "10500000ugnot" }
      : query === "auth/gasprice" ? { gas: "1000", price: state.price }
      : query === "bank/balances/" + verifier ? state.coins
      : input === realm + ":config" ? state.config
      : input === realm + ":task/" + task.id ? state.current
      : input === realm + ":bounty/" + task.id ? "# Bounty `" + task.id + "`\n| State | SUBMITTED |\n" +
        "| Criteria commitment | `" + task.rubricHash + "` |\n| Submission commitment | `" + task.submissionHash +
        "` |\n" + (state.project ? "| Project | [parent] |" : "") : undefined;
    if (payload === undefined) throw new Error("Unexpected test RPC query.");
    const body = input.includes(":bounty/") ? String(payload) : JSON.stringify(payload);
    return { response: { ResponseBase: { Data: Buffer.from(body).toString("base64") } } };
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("mainnet verifier isolation", () => {
  it("keeps the default Onyx scope and legacy signer isolated", async () => {
    expect(mainnetVerifierAddress()).toBeUndefined();
    expect(verifierConfigured()).toBe(false);
    expect(await signingKey()).toBeNull();
    vi.stubEnv("RUBRIC_VERIFIER_KEY", "legacy");
    vi.stubEnv("RUBRIC_GNOKEY_HOME", "legacy-home");
    vi.stubEnv("RUBRIC_GNOKEY_PASSWORD", "local-fixture");
    expect((await signingKey())?.name).toBe("legacy");
    await inMainnet(async () => {
      expect(mainnetVerifierAddress()).toBe(verifier);
      expect(verifierKey()).toBeNull();
      expect(await signingKey()).toBeNull();
    });
    vi.stubEnv("RUBRIC_CHAIN_ID", "gnoland-1");
    await expect(signSettlement(verifier, verdict, task)).rejects.toThrow(/disabled/);
    expect(mock.exec).not.toHaveBeenCalled();
  });

  it("fails closed when production activation or dedicated credentials are missing", async () => {
    expect(() => validateHostedEnvironment(env)).not.toThrow();
    for (const patch of [
      { VERCEL_ENV: "preview" }, { VERCEL: "0" }, { RUBRIC_MAINNET_AUTOPAY: "true" },
      { RUBRIC_MAINNET_VERIFIER_ADDRESS: creator }, { RUBRIC_MAINNET_VERIFIER_ADDRESS: onyxOperator },
      { RUBRIC_MAINNET_VERIFIER_ADDRESS: verifier.slice(0, -1) + "i" },
      { RUBRIC_MAINNET_VERIFIER_MNEMONIC: "" }, { RUBRIC_VERIFIER_MNEMONIC: fixtureWords, RUBRIC_OPERATOR_TOKEN: "x".repeat(32) },
    ]) {
      expect(() => validateHostedEnvironment({ ...env, ...patch })).toThrow();
      for (const [name, value] of Object.entries(patch)) vi.stubEnv(name, value);
      await expect(settle()).rejects.toThrow(/disabled/);
      vi.unstubAllEnvs();
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    }
    vi.stubEnv("RUBRIC_MAINNET_AUTOPAY", "disabled");
    await expect(settle()).rejects.toThrow(/disabled/);
    expect(mock.exec).not.toHaveBeenCalled();
  });

  it("checks the derived identity and removes the ephemeral key on mismatch", async () => {
    state.derived = onyxOperator;
    expect(await inMainnet(() => mainnetSignerMatches(verifier))).toBe(false);
    await expect(settle()).rejects.toThrow(/wallet/);
    expect(mock.remove).toHaveBeenCalledTimes(2);
    expect(mock.reserve).not.toHaveBeenCalled();
    expect(sent()).toHaveLength(0);
  });
});

describe("bounded mainnet settlement", () => {
  it.each([hold, verdict, { ...verdict, args: [...hold.args, "false", "70"] }])(
    "sends only the exact $method commitment for a previously funded bounty", async decision => {
      expect(await settle(decision)).toBe(hash);
      expect(mock.reserve).toHaveBeenCalledExactlyOnceWith(task.id);
      expect(sent()).toHaveLength(1);
      const [, args, options] = sent()[0];
      expect(args).toEqual(["maketx", "call", "-home", "/fake-temporary-home", "-insecure-password-stdin",
        "-chainid", "gnoland-1", "-remote", "https://rpc.gno.land", "-pkgpath", realm, "-func", decision.method,
        "-gas-wanted", "12000000", "-gas-fee", "20000ugnot", "-max-deposit", "250000ugnot",
        ...decision.args.flatMap(arg => ["-args", arg]), "rubric-mainnet-verifier"]);
      expect(options.env).not.toHaveProperty("RUBRIC_MAINNET_VERIFIER_MNEMONIC");
      expect(mock.remove).toHaveBeenCalledOnce();
    });

  it("rejects missing commitments, other methods, extra arguments and noncanonical verdicts", async () => {
    await expect(inMainnet(() => signSettlement(verifier, verdict))).rejects.toThrow();
    for (const malformed of [
      { ...hold, method: "SetOperators" }, { ...hold, hash: task.rubricHash }, { ...hold, args: [...hold.args, "extra"] },
      { ...hold, args: [task.id, task.rubricHash, hash] }, { ...verdict, args: [...hold.args, "yes", "99"] },
      ...["69", "101", "070", "99.0"].map(confidence => ({ ...verdict, args: [...hold.args, "true", confidence] })),
    ]) await expect(settle(malformed as Settlement)).rejects.toThrow();
    expect(mock.exec).not.toHaveBeenCalled();
  });

  it("rejects conflicts and unsupported, large, changed or expired tasks", async () => {
    for (const patch of [
      { amount: 100_001 }, { worker: verifier }, { poster: verifier }, { status: "HELD" }, { challenge: true },
      { quorumThreshold: 2 }, { panelSize: 3 }, { participation: "open" }, { deadline: 1 },
    ]) {
      state.current = { ...task, ...patch } as Task;
      await expect(settle(verdict, state.current)).rejects.toThrow();
    }
    state.current = { ...task, amount: task.amount - 1 };
    await expect(settle()).rejects.toThrow(/changed/);
    expect(mock.reserve).not.toHaveBeenCalled();
    expect(sent()).toHaveLength(0);
  });

  it("rereads roles, status, deployment, balance and fees before reserving an attempt", async () => {
    for (const patch of [
      { config: { ...config, feeRecipient: verifier } }, { config: { ...config, verifier: onyxOperator } },
      { config: { ...config, admin: verifier } }, { config: { ...config, grace: 1 } },
      { config: { ...config, feeRecipient: address(4) } }, { config: { ...config, maxBounty: 100_001 } },
      { coins: "269999ugnot" }, { price: "2ugnot" }, { project: true }, { status: "absent" },
      { rpc: env.RUBRIC_RPC }, { height: 1 }, { upload: height + 2 }, { time: Date.now() / 1000 - 150 },
    ]) {
      state = { ...fixture(), ...patch };
      await expect(settle()).rejects.toThrow();
    }
    expect(mock.reserve).not.toHaveBeenCalled();
    expect(sent()).toHaveLength(0);
  });

  it("cannot sign after the lifetime budget is exhausted", async () => {
    mock.reserve.mockRejectedValueOnce(new Error("Attempt limit reached."));
    await expect(settle()).rejects.toThrow(/limit/);
    expect(sent()).toHaveLength(0);
    expect(mock.remove).toHaveBeenCalledOnce();
  });
});
