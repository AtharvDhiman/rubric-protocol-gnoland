import { bech32 } from "@scure/base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/mainnet/workflows/route";
import { POST as check } from "@/app/api/mainnet/workflows/funding/route";
import { GET as quorum } from "@/app/api/mainnet/quorum/route";
import { creator } from "../mainnet-deployment.mjs";
import { mainnetNetwork as net } from "../realm-paths";
import { hashRubricHex, hashSubmissionHex } from "../hash";
import { readEvidence, saveEvidence, checkDatabase } from "./storage";
import { isMainnetScope } from "./realm-context";

const [caller, reviewer, verifier, third, fourth] = [1,2,3,4,5].map(value =>
  bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(value))));
const id = "a".repeat(32);
const key = net.chainId + ":" + net.realm;
const api = "https://example.test/api/mainnet/workflows";
const write = (data: object) => new Request(api, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
const now = Math.floor(Date.now() / 1000);
const deadline = now + 1800;
const rubric = { title: "A test of scope", clauses: ["Provide one qualifying lap."] };
const proposal = "I can send a timed lap.";
const hash = hashRubricHex(rubric);
const task = {
  id, poster: caller, worker: "", signer: "", status: "OPEN", method: "", rubricHash: hash, submissionHash: "",
  amount: 1000, deadline, decidedAt: 0, confidence: 0, verdictHash: "", holdHash: "", challenge: false, panelSize: 0,
};
const call = { caller, reviewer, amount: 1000, method: "SealWorkflow",
  args: [id, hash, String(deadline), "1000", "selection", "0", "0", "", ""] };
const config = { admin: creator, feeRecipient: creator, verifier, feeBps: 200, maxBounty: 100000,
  paused: false, grace: 604800, challengeWindow: 86400, panelCommitSeconds: 43200 };
const view = "# Bounty `" + id + "`\n| State | OPEN |\n| Criteria commitment | `" + hash + "` |";
const profile = { active: true, votes: 0, approvals: 0, decisive: 0, lastVote: 0 };
let data: Record<string, unknown>;
let balance: string;
const urls: URL[] = [];

async function rpc(input: string) {
  const url = new URL(input);
  urls.push(url);
  const { pathname, searchParams } = url;
  if (pathname === "/status") return Response.json({ result: {
    node_info: { network: net.chainId }, sync_info: { catching_up: false, latest_block_height: "2340171",
      latest_block_time: new Date(now * 1000).toISOString() },
  } });
  const query = JSON.parse(searchParams.get("path")!);
  const field = Buffer.from((searchParams.get("data") || "").slice(2), "hex").toString().split(":")[1];
  const body = query === "vm/qpkgmeta_json" ? { path: net.realm, status: "live" } :
    query === "auth/gasprice" ? { gas: 1000, price: "1ugnot" } :
    query === "bank/balances/" + caller ? balance : data[field];
  const raw = field?.startsWith("bounty/") ? String(body) : JSON.stringify(body);
  return Response.json({ result: { response: { ResponseBase: { Data: Buffer.from(raw).toString("base64") } } } });
}

beforeEach(async () => {
  urls.length = 0;
  balance = "1023000ugnot";
  data = {
    config, "workflow-version": "rubric-workflow-v1", "quorum-version": "rubric-quorum-v1",
    ["reviewer/" + reviewer]: true, ["task/" + id]: null, ["bounty/" + id]: view,
    ["workflow/" + id]: null, ["verifier/" + third]: profile,
  };
  vi.stubEnv("VERCEL", "0").stubEnv("RUBRIC_DB_PATH", ":memory:").stubEnv("DATABASE_URL", "")
    .stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_MAINNET_AUTOPAY", undefined).stubEnv("RUBRIC_CHAIN_ID", "onyx-1");
  vi.stubGlobal("fetch", rpc);
  await checkDatabase();
});

afterEach(() => {
  expect(isMainnetScope()).toBe(false);
  expect(urls.every(url => url.origin === net.rpc && ["/status", "/abci_query"].includes(url.pathname))).toBe(true);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("mainnet workflow APIs with read-only RPC and SQLite", () => {
  it("verifies manual deposits independently of the AI signer and rejects changed terms, balance, grants and duplicates", async () => {
    expect((await check(write({ ...call, method: "SealWithPanel" }))).status).toBe(400);
    expect((await check(write({ ...call, chainId: "onyx-1" }))).status).toBe(400);
    expect(urls).toHaveLength(0);
    expect(await (await check(write(call))).json()).toMatchObject({ network: net, call, reviewer: true,
      funds: { balance: 1023000, fee: 22000 } });
    data.config = { ...config, paused: true };
    expect((await check(write(call))).status).toBe(409);
    data.config = config;
    data["reviewer/" + reviewer] = false;
    expect((await check(write(call))).status).toBe(409);
    data["reviewer/" + reviewer] = true;
    balance = "1022999ugnot";
    expect((await check(write(call))).status).toBe(409);
    balance = "1023000ugnot";
    data["task/" + id] = task;
    expect((await check(write(call))).status).toBe(409);
  });

  it("stores only matching proposals and reads mainnet commitments even with an identically named Onyx realm", async () => {
    data["task/" + id] = { ...task, participation: "selection", revisionLimit: 0 };
    data["workflow/" + id] = {
      mode: "selection", selected: "", accepted: false, reservedUntil: 0, revisionUntil: 0, reviewUntil: deadline + config.grace,
      revisionReasons: "", maxRevisions: 0, shares: [], revisions: [],
      applications: [{ wallet: third, proposal: hashSubmissionHex(proposal), status: "pending" }],
    };
    await saveEvidence("onyx-1:" + net.realm, id, "rubric", hash, rubric);
    const url = api + "?id=" + id + "&viewer=" + reviewer + "&chainId=onyx-1";
    const first = await (await GET(new Request(url))).json();
    expect(first).toMatchObject({ network: net, reviewer: true, viewer: reviewer, details: { rubric: null, unlocked: true } });
    expect(first.fundingError).toBeUndefined();
    expect((await POST(write({ id, content: "Mismatch" }))).status).toBe(409);
    expect((await POST(write({ id, content: proposal }))).status).toBe(200);
    expect(await readEvidence(key, id, "workflow", hashSubmissionHex(proposal))).toBe(proposal);
    await saveEvidence(key, id, "rubric", hash, rubric);
    expect((await (await GET(new Request(url))).json()).details.rubric).toEqual(rubric);
  });

  it("resolves the on-chain parent project before allowing a sequential milestone", async () => {
    const project = "c".repeat(32);
    const previous = { ...task, id: "b".repeat(32) };
    data["task/" + id] = task;
    data["bounty/" + id] = view + "\n| Project | [" + project + "](link) |";
    data["milestones/" + project] = { total: 2000, sequential: true, milestones: [previous, task] };
    const read = async () => (await (await GET(new Request(api + "?id=" + id))).json()).details;
    expect(await read()).toMatchObject({ projectId: project, unlocked: false });
    previous.status = "SETTLED";
    expect(await read()).toMatchObject({ projectId: project, unlocked: true });
    data["bounty/" + id] = view.replace("OPEN", "REFUNDED");
    expect((await GET(new Request(api + "?id=" + id))).status).toBe(503);
  });

  it("checks each verifier registration before a mainnet quorum can be sealed", async () => {
    const input = { ...call, method: "SealWithQuorum",
      args: [...call.args.slice(0, 4), [third, fourth, "g1p4mpnd6290qaetl23fxmv4q0gdjvjm3xf39nxy"].join(","), "2", "21600"] };
    data["verifier/" + fourth] = null;
    data["verifier/g1p4mpnd6290qaetl23fxmv4q0gdjvjm3xf39nxy"] = profile;
    expect((await check(write(input))).status).toBe(409);
    data["verifier/" + fourth] = profile;
    expect((await check(write(input))).status).toBe(200);
    expect(await (await quorum(new Request(api + "?wallet=" + third))).json()).toMatchObject({ network: net, profile });
  });
});
