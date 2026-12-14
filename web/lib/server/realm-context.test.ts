import { createHash, createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as original, POST as writeOriginal } from "@/app/api/circuit/route";
import { GET as originalProof } from "@/app/api/proof/route";
import { GET as originalWorkflows } from "@/app/api/v2/workflows/route";
import { GET as v24, POST as writeV24 } from "@/app/api/v24/circuit/route";
import { GET as health } from "@/app/api/v24/circuit/health/route";
import { POST as legacyWebhook } from "@/app/api/v2/github/events/route";
import { POST as v24Webhook } from "@/app/api/v24/github/events/route";
import { GET as quorum, POST as writeQuorum } from "@/app/api/v24/quorum/route";
import { GET as session } from "@/app/api/v24/session/route";
import { GET as legacySession } from "@/app/api/v2/session/route";
import { GET as workflows, POST as saveWorkflow } from "@/app/api/v24/workflows/route";
import { GET as proof } from "@/app/api/v24/proof/route";
import { proofSearchParams, proofSearchValue } from "../proof-search";
import { hashRubricHex, hashSubmissionHex } from "../hash";
import { onyxV24FirstBlock, onyxV24Realm } from "../onyx-v24";
import { network, scope } from "./chain";
import { bindRealm, receiptFloor, verifierResources, withOnyxV24 } from "./realm-context";
import { indexBlocks } from "./receipts";
import { checkDatabase, jobStatus, monitorState, saveEvidence } from "./storage";
import { onyxRPC } from "./rpc";

const { deferred, verified } = vi.hoisted(() => ({
  deferred: [] as Array<() => Promise<void>>, verified: [] as string[],
}));
const cookieRead = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookieRead }) }));
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => deferred.push(fn) }));
vi.mock("./gnokey", () => ({ verifierConfigured: () => true }));
vi.mock("./verify", () => ({
  operator: () => false,
  verify: async () => {
    await Promise.resolve();
    verified.push(scope());
    return "test";
  },
}));

const legacy = onyxV24Realm.replace(/\/v24$/, "");
const originalKey = "onyx-1:" + legacy, newKey = "onyx-1:" + onyxV24Realm;
const id = "a".repeat(32);
const rubric = { title: "Scope test", clauses: ["Deliver a report."] };
const work = "Report delivered";
const wallet = (char: string) => "g1" + char.repeat(38);
const task = {
  id, poster: wallet("a"), worker: wallet("c"), signer: "", status: "SUBMITTED", method: "",
  rubricHash: hashRubricHex(rubric), submissionHash: hashSubmissionHex(work),
  deadline: 2_000_000_000, decidedAt: 0, confidence: 0, verdictHash: "", holdHash: "",
};
const bytes = Buffer.from("isolated test block");
const tx = createHash("sha256").update(bytes).digest("hex");
const height = "1858612", time = "2026-12-14T15:00:00Z";
const calls: string[] = [];

// Exercise the actual RPC decoder, route handlers and SQLite tables without any external calls.
async function rpc(url: string) {
  const { pathname, searchParams } = new URL(url);
  calls.push(url);
  await Promise.resolve();
  const reply = (result: unknown) => Response.json({ result });
  if (pathname === "/status") return reply({ node_info: { network: "onyx-1" },
    sync_info: { catching_up: false, latest_block_height: height, latest_block_time: time } });
  if (pathname === "/tx") return reply({ height: searchParams.get("hash") === "0x" + tx ? height : "1858611" });
  const header = { height, time, chain_id: "onyx-1", num_txs: "1" };
  if (pathname === "/blockchain") return reply({ block_metas: [{ header }] });
  if (pathname === "/block") return reply({ block: { header, data: { txs: [bytes.toString("base64")] } } });
  if (pathname === "/block_results") return reply({ height, results: { deliver_tx: [{ ResponseBase: {
    Error: null, Events: [{ "@type": "/tm.Event", type: "Seal", pkg_path: onyxV24Realm,
      attrs: [{ key: "id", value: id }, { key: "rubric", value: task.rubricHash }] }],
  } }] } });
  if (pathname !== "/abci_query") throw new Error("Unexpected RPC");
  const [realm, field] = Buffer.from(searchParams.get("data")!.slice(2), "hex").toString().split(":");
  const selected = realm === onyxV24Realm;
  if (!selected && realm !== legacy) throw new Error("Unexpected realm");
  const record = { ...task, amount: selected ? 24 : 10 };
  const fields: Record<string, unknown> = {
    config: { admin: wallet("a"), verifier: wallet("c"), feeRecipient: wallet("d"),
      maxBounty: 1_000_000, paused: false, feeBps: 200, grace: 60 },
    stats: { open: 0, submitted: 1, held: 0, settled: 0, refunded: 0, locked: record.amount, paid: 0 },
    ["task/" + id]: record, "list/0": [record], "workflow-version": selected ? "rubric-workflow-v1" : null,
    "quorum-version": selected ? "rubric-quorum-v1" : null,
  };
  const data = field ? fields[field] : { path: realm, status: "live" };
  return reply({ response: { ResponseBase: { Data: Buffer.from(JSON.stringify(data)).toString("base64") } } });
}

const read = (query = "") => new Request("https://example.test/api/circuit?" + query);
const write = (body: unknown) => new Request("https://example.test/api/circuit", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe("opt-in Onyx V24 endpoints", () => {
  beforeAll(async () => {
    vi.stubGlobal("fetch", rpc);
    vi.stubEnv("RUBRIC_REALM", legacy).stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_RPC", onyxRPC)
      .stubEnv("RUBRIC_EXPLORER", "https://onyx.testnets.gno.land").stubEnv("RUBRIC_FIRST_BLOCK", "1801428")
      .stubEnv("RUBRIC_INDEX_BLOCKS", "20").stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "")
      .stubEnv("RUBRIC_DB_PATH", ":memory:").stubEnv("VERCEL", "0");
    await checkDatabase();
  });
  afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("rejects other deployments, chains, explorers and RPCs before accessing the network", async () => {
    const before = calls.length;
    for (const [key, value] of Object.entries({
      RUBRIC_REALM: legacy + "/v25", RUBRIC_CHAIN_ID: "gnoland-1",
      RUBRIC_RPC: "https://example.test", RUBRIC_EXPLORER: "https://gno.land",
    })) {
      const saved = process.env[key];
      vi.stubEnv(key, value);
      try {
        for (const response of await Promise.all([health(), v24(read()), workflows(read()), proof(read()), writeV24(write({})),
          saveWorkflow(write({})), quorum(read()), writeQuorum(write({})), session(read())])) {
          expect(response.status).toBe(503);
          expect(response.headers.get("Cache-Control")).toBe("no-store");
        }
      } finally { vi.stubEnv(key, saved); }
    }
    expect(calls.length).toBe(before);
    vi.stubEnv("RUBRIC_REALM", onyxV24Realm);
    try {
      expect(await (await health()).json()).toMatchObject({ realm: onyxV24Realm, callable: true });
      expect(receiptFloor()).toBe(1858612);
    } finally { vi.stubEnv("RUBRIC_REALM", legacy); }
  });

  it("keeps capability and index caches isolated under concurrent requests, ignoring query overrides", async () => {
    for (let pass = 0; pass < 2; pass++) {
      const responses = await Promise.all([
        original(read("realm=" + onyxV24Realm)), v24(read("realm=" + legacy)), health(),
        originalWorkflows(read()), workflows(read()),
      ]);
      const [old, current, status, oldCaps, newCaps] = await Promise.all(responses.map(res => res.json()));
      expect(old).toMatchObject({ network: { realm: legacy }, tasks: [{ id, amount: 10 }] });
      expect(current).toMatchObject({ network: { realm: onyxV24Realm }, tasks: [{ id, amount: 24 }] });
      expect(status).toMatchObject({ realm: onyxV24Realm, database: "connected", callable: true });
      expect(oldCaps).toMatchObject({ network: { realm: legacy }, version: null });
      expect(newCaps).toMatchObject({ network: { realm: onyxV24Realm }, version: "rubric-workflow-v1" });
    }
    expect(network().realm).toBe(legacy);
  });

  it("preserves shared proof links and keeps title searches scoped to matching public criteria", async () => {
    const query = proofSearchValue("  Scope Test ");
    const title = proofSearchParams(query, "").toString();
    expect(title).toBe("title=Scope+Test&cursor=");
    expect(proofSearchValue(id.toUpperCase())).toBe(id);
    expect(proofSearchValue([id, tx])).toBe("");
    expect(proofSearchValue("x".repeat(121))).toBe("");
    for (const value of [id, wallet("a"), "0x" + tx, tx]) {
      expect(proofSearchParams(value, "").get("q")).toBe(value);
    }
    await v24(read());
    await saveEvidence(newKey, id, "rubric", task.rubricHash, rubric);
    expect(await (await proof(read(title))).json()).toMatchObject({ tasks: [{ id, amount: 24 }] });
    expect(await (await originalProof(read(title))).json()).toMatchObject({ tasks: [] });
    expect(await (await proof(read("title=%25"))).json()).toMatchObject({ tasks: [] });
    expect((await proof(read("q=" + tx + "&" + title))).status).toBe(400);
    expect((await proof(read("title=" + "x".repeat(121)))).status).toBe(400);
  });

  it("opens only the scoped wallet session cookie and cannot publish uncommitted workflow evidence", async () => {
    const current = await session(read("realm=" + legacy));
    expect(await current.json()).toMatchObject({ wallet: null, network: { realm: onyxV24Realm } });
    expect(cookieRead).toHaveBeenLastCalledWith("__Host-rubric_session_v24");
    expect(await (await legacySession(read("realm=" + onyxV24Realm))).json()).toMatchObject({ wallet: null, network: { realm: legacy } });
    expect(cookieRead).toHaveBeenLastCalledWith("__Host-rubric_session");
    expect(await (await quorum(read())).json()).toMatchObject({ version: "rubric-quorum-v1", network: { realm: onyxV24Realm } });
    expect((await saveWorkflow(write({}))).status).toBe(400);
    expect((await writeQuorum(write({}))).status).toBe(400);
    const foreign = write({ id, content: "untrusted" });
    foreign.headers.set("sec-fetch-site", "cross-site");
    expect((await saveWorkflow(foreign)).status).toBe(403);
    expect((await writeQuorum(foreign)).status).toBe(403);
  });

  it("accepts a signed GitHub ping only in the realm that owns the secret", async () => {
    const primary = randomUUID(), secondary = randomUUID();
    vi.stubEnv("RUBRIC_GITHUB_REPOS", "example/repo").stubEnv("RUBRIC_GITHUB_WEBHOOK_SECRET", primary)
      .stubEnv("RUBRIC_GITHUB_WEBHOOK_SECRET_V24", "");
    const ping = (secret: string) => {
      const payload = { repository: { full_name: "example/repo", private: false }, hook_id: 7 };
      const request = write(payload);
      request.headers.set("x-github-event", "ping");
      request.headers.set("x-github-delivery", randomUUID());
      request.headers.set("x-hub-signature-256", "sha256=" + createHmac("sha256", secret).update(JSON.stringify(payload)).digest("hex"));
      return request;
    };
    expect((await legacyWebhook(ping(primary))).status).toBe(202);
    expect((await v24Webhook(ping(primary))).status).toBe(503);
    vi.stubEnv("RUBRIC_GITHUB_WEBHOOK_SECRET_V24", primary);
    expect((await v24Webhook(ping(primary))).status).toBe(503);
    vi.stubEnv("RUBRIC_GITHUB_WEBHOOK_SECRET_V24", secondary);
    expect((await v24Webhook(ping(primary))).status).toBe(403);
    expect((await legacyWebhook(ping(secondary))).status).toBe(403);
    expect((await v24Webhook(ping(secondary))).status).toBe(202);
  });

  it("keeps submissions, jobs and deferred verification bound to V24 while sharing signer resources", async () => {
    vi.stubEnv("VERCEL", "1").stubEnv("GEMINI_API_KEY", "").stubEnv("JUDGE_PROVIDER", "gemini");
    try {
      expect((await writeV24(write({ action: "monitor" }))).status).toBe(401);
      const saved = await writeV24(write({ action: "submission", id, value: work }));
      expect(saved.status).toBe(200);
      expect(await jobStatus(newKey, id)).toBeTruthy();
      expect(await jobStatus(originalKey, id)).toBeFalsy();
      const [old, current] = await Promise.all([original(read("id=" + id)), v24(read("id=" + id))]);
      expect((await old.json()).task.submission).toBeNull();
      expect((await current.json()).task.submission).toBe(work);
      expect(deferred).toHaveLength(1);
      await deferred[0]();
      expect(verified).toEqual([newKey]);
      expect((await monitorState(newKey))?.healthy).toBe(1);
      expect(await monitorState(originalKey)).toBeFalsy();
      expect(verifierResources(newKey)).toBe(verifierResources(originalKey));
    } finally { vi.stubEnv("VERCEL", "0"); }
  });

  it("restores parent context after exceptions and nested callbacks", async () => {
    const earlier = bindRealm(async () => scope());
    await expect(withOnyxV24(async () => {
      expect(await earlier()).toBe(originalKey);
      expect(scope()).toBe(newKey);
      throw new Error("cancelled");
    })).rejects.toThrow("cancelled");
    expect(scope()).toBe(originalKey);
    expect(receiptFloor()).toBeUndefined();
  });

  it("validates receipts and proof references in their own realm, using the V24 deployment block", async () => {
    const [old, current] = await Promise.all([
      writeOriginal(write({ action: "receipt", id, tx })), writeV24(write({ action: "receipt", id, tx })),
    ]);
    expect(old.status).toBe(409);
    expect(current.status).toBe(200);
    const query = "verify=1&id=" + id;
    expect((await (await proof(read(query))).json()).reference).toMatchObject({
      realm: onyxV24Realm, receipts: [{ hash: tx, height: onyxV24FirstBlock }],
    });
    expect((await (await originalProof(read(query))).json()).reference).toMatchObject({ realm: legacy, receipts: [] });
    expect((await writeV24(write({ action: "receipt", id, tx: "b".repeat(64) }))).status).toBe(409);
    expect(calls.some(url => url.includes("block_results?height=1858611"))).toBe(false);
    await withOnyxV24(async () => Response.json(await indexBlocks()));
    expect(calls.some(url => url.endsWith("blockchain?minHeight=1858612&maxHeight=1858612"))).toBe(true);
    expect((await monitorState(newKey))?.height).toBe(1858612);
    expect(await monitorState(originalKey)).toBeFalsy();
  });
});
