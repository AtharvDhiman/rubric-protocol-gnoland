import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as circuit, POST as writeCircuit } from "@/app/api/mainnet/circuit/route";
import { GET as health } from "@/app/api/mainnet/circuit/health/route";
import { GET as session, POST as signIn } from "@/app/api/mainnet/session/route";
import { POST as manifest } from "@/app/api/mainnet/evidence/manifests/route";
import { GET as proof } from "@/app/api/mainnet/proof/route";
import { GET as legacySession } from "@/app/api/v2/session/route";
import { creator, realm, chain } from "../mainnet-deployment.mjs";
import { mainnetNetwork } from "../realm-paths";
import { onyxLegacyRealm } from "../realm-release";
import { hashRubricHex } from "../hash";
import { network, scope, signSettlement } from "./chain";
import { bindRealm, inMainnet, isMainnetScope, mainnetAutopayEnabled, receiptFloor, verifierResources } from "./realm-context";
import { mainnetRPC, onyxRPC } from "./rpc";
import { checkDatabase, saveEvidence } from "./storage";

const { cookieRead } = vi.hoisted(() => ({ cookieRead: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookieRead }) }));
vi.mock("./chain", async original => ({
  ...await original<typeof import("./chain")>(), signSettlement: vi.fn(),
}));

const id = "b".repeat(32);
const rubric = { title: "Check the input", clauses: ["Provide the number of laps."] };
const key = chain + ":" + realm;
const origin = "https://example.test";
const read = (query = "") => new Request(origin + "/api/mainnet/circuit?" + query);
const write = (body: unknown, source = origin) => new Request(origin + "/api/mainnet/session", {
  method: "POST", headers: { origin: source, "content-type": "application/json" }, body: JSON.stringify(body),
});

// Exercise real decoding, request handlers and SQLite without a network or signing key.
const calls: string[] = [];
async function rpc(url: string) {
  calls.push(url);
  const { pathname, searchParams } = new URL(url);
  const reply = (result: unknown) => Response.json({ result });
  if (pathname === "/status") return reply({
    node_info: { network: chain },
    sync_info: { catching_up: false, latest_block_height: "2340171", latest_block_time: "2026-12-17T03:15:00Z" },
  });
  if (pathname !== "/abci_query") throw new Error("Unexpected RPC");
  const [selected, field] = Buffer.from(searchParams.get("data")!.slice(2), "hex").toString().split(":");
  if (selected !== realm) throw new Error("Unexpected realm");
  const fields: Record<string, unknown> = {
    config: { admin: creator, verifier: "g1" + "z".repeat(38), feeRecipient: creator,
      maxBounty: 100_000, paused: true, feeBps: 200, grace: 604800, panelCommitSeconds: 300 },
    stats: { open: 1, submitted: 0, held: 0, settled: 0, refunded: 0, locked: 5, paid: 0 },
    ["task/" + id]: {
      id, poster: creator, worker: "", signer: "", status: "OPEN", method: "",
      rubricHash: hashRubricHex(rubric), submissionHash: "", amount: 5,
      deadline: 2_000_000_000, decidedAt: 0, confidence: 0, verdictHash: "", holdHash: "",
    },
  };
  const data = field ? fields[field] : { path: realm, status: "live" };
  return reply({ response: { ResponseBase: { Data: Buffer.from(JSON.stringify(data)).toString("base64") } } });
}

describe("Mainnet scope", () => {
  beforeEach(async () => {
    calls.length = 0;
    vi.stubGlobal("fetch", rpc);
    vi.stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_REALM", onyxLegacyRealm).stubEnv("RUBRIC_RPC", onyxRPC)
      .stubEnv("RUBRIC_MAINNET_AUTOPAY", undefined).stubEnv("RUBRIC_ORIGIN", origin)
      .stubEnv("VERCEL", "0").stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:");
    await checkDatabase();
  });

  afterEach(() => {
    expect(signSettlement).not.toHaveBeenCalled();
    expect(calls.every(url => new URL(url).origin === mainnetRPC)).toBe(true);
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("isolates concurrent requests and after callbacks even when the primary has identical settings", async () => {
    vi.stubEnv("RUBRIC_MAINNET_AUTOPAY", "enabled").stubEnv("RUBRIC_CHAIN_ID", chain)
      .stubEnv("RUBRIC_REALM", realm).stubEnv("RUBRIC_RPC", mainnetRPC).stubEnv("RUBRIC_EXPLORER", mainnetNetwork.explorer);
    const check = async () => {
      await Promise.resolve();
      return { key: scope(), scoped: isMainnetScope(), optIn: mainnetAutopayEnabled(), floor: receiptFloor() };
    };
    const [scoped, primary] = await Promise.all([inMainnet(check), check()]);
    expect(scoped).toEqual({ key, scoped: true, optIn: true, floor: 2_340_170 });
    expect(primary).toEqual({ key, scoped: false, optIn: false, floor: undefined });
    const later = await inMainnet(async () => bindRealm(check));
    const legacy = bindRealm(check);
    expect(await inMainnet(legacy)).toEqual(primary);
    expect(await later()).toEqual(scoped);
    vi.stubEnv("RUBRIC_MAINNET_AUTOPAY", "true");
    expect(await later()).toMatchObject({ optIn: false });
    expect(verifierResources(key)).toBe(key);
    expect(isMainnetScope()).toBe(false);
  });

  it("serves circuit and proof reads only from the pinned chain while autopay is disabled", async () => {
    const malicious = "realm=" + onyxLegacyRealm + "&rpc=" + onyxRPC + "&chainId=onyx-1";
    await saveEvidence(scope(), id, "rubric", hashRubricHex(rubric), rubric);
    const [state, status, bundle, live] = await Promise.all([
      circuit(read("view=create&" + malicious)), health(), proof(read("id=" + id + "&" + malicious)),
      proof(read("verify=1&id=" + id + "&" + malicious)),
    ]);
    expect(await state.json()).toMatchObject({ ready: true, network: mainnetNetwork, config: { paused: true } });
    expect(await status.json()).toMatchObject({ network: chain, realm, callable: true, verifierConfigured: false });
    expect(await bundle.json()).toMatchObject({ proof: { network: mainnetNetwork, evidence: { rubric: null } } });
    expect(await live.json()).toMatchObject({ reference: { realm, chainId: chain, task: { id }, receipts: [] } });
    expect(calls.length).toBeGreaterThan(0);
    expect(network().chainId).toBe("onyx-1");
    expect((await writeCircuit(write({ action: "verify", id }))).ok).toBe(false);
  });

  it("uses a separate host-only cookie and labels the mainnet challenge", async () => {
    expect(await (await session(read())).json()).toMatchObject({ wallet: null, network: mainnetNetwork });
    await legacySession(read());
    expect(cookieRead.mock.calls).toEqual([["__Host-rubric_session_mainnet"], ["__Host-rubric_session"]]);
    const request = { action: "challenge", wallet: creator };
    expect((await signIn(write(request, "https://untrusted.example"))).status).toBe(403);
    expect(await (await signIn(write(request))).json()).toMatchObject({ data: expect.stringContaining("mainnet (gnoland-1)") });
    expect((await manifest(write({ action: "save" }))).status).toBe(401);
  });
});
