import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/circuit/route";
import { GET as search } from "@/app/api/proof/route";
import { type Task } from "../circuit";
import { onyxV24FirstBlock, onyxV24Realm } from "../onyx-v24";
import { type Panel } from "../workflow";
import { blockHeight, chainHead, chainTime, getPanel, getSettings, getStats, getTask, realmStatus, rpcRead, scope } from "./chain";
import { capture, confirmReceipts, eventRecords, indexBlocks, matchesProofEvent } from "./receipts";
import { type ChainEvent } from "./settlement";
import { receipts } from "./storage";

vi.mock("./chain", async original => ({
  ...await original<typeof import("./chain")>(),
  rpcRead: vi.fn(), getTask: vi.fn(), getPanel: vi.fn(), getPanelVerdict: vi.fn(async () => null),
  blockHeight: vi.fn(), chainHead: vi.fn(), chainTime: vi.fn(),
  getSettings: vi.fn(), getStats: vi.fn(), realmStatus: vi.fn(),
}));

const wallet = (c: string) => "g1" + c.repeat(38);
const first = wallet("c"), last = wallet("d"), absent = wallet("e");
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const panel: Panel = {
  status: "SETTLED", quorum: 2, commitUntil: 1800000000, revealUntil: 1800050000,
  members: [first, last, absent].map(wallet => ({ wallet, committed: wallet !== absent, revealed: wallet !== absent })),
};
let task: Task, sequence = 0;
const event = (type: string, data: Record<string, string>): ChainEvent => ({
  "@type": "/tm.Event", pkg_path: onyxV24Realm, type,
  attrs: Object.entries({ id: task.id, ...data }).map(([key, value]) => ({ key, value })),
});
const vote = (signer: string, reveal = true) => reveal
  ? event("RevealPanelVote", { signer, evidence: digest("evidence-" + signer) })
  : event("CommitPanelVote", { signer, commitment: digest("commitment-" + signer) });
const verdict = () => event("RecordVerdict", { reasoning: task.verdictHash, outcome: task.status });
const tip = onyxV24FirstBlock + 40;
type Tx = { name: string; events: ChainEvent[]; failed?: boolean };
const blocks = new Map<number, Tx[]>();
function setBlock(height: number, ...transactions: Tx[]) {
  blocks.set(height, transactions);
}
const firstReveal = () => ({ name: "prior", events: [vote(first)] });
const settlement = () => ({ name: "final", events: [vote(last), verdict()] });
const post = (name: string) => POST(new Request("https://example.test/api/circuit", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "receipt", id: task.id, tx: digest(name) }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:")
    .stubEnv("VERCEL", "0").stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_REALM", onyxV24Realm)
    .stubEnv("RUBRIC_INDEX_BLOCKS", "120");
  task = {
    id: String(++sequence).padStart(32, "0"), poster: wallet("p"), worker: wallet("w"), signer: last,
    amount: 1000, status: "SETTLED", method: "panel", panelSize: 3, confidence: 100, holdHash: "",
    rubricHash: digest("rubric"), submissionHash: digest("work"), proposedHash: digest("proposal"),
    disputeHash: digest("dispute"), verdictHash: digest("decision"), deadline: 1800020000, decidedAt: 1800000010,
  };
  vi.mocked(getTask).mockResolvedValue(task);
  vi.mocked(getPanel).mockResolvedValue(panel);
  vi.mocked(blockHeight).mockResolvedValue(tip);
  vi.mocked(realmStatus).mockResolvedValue("active");
  vi.mocked(chainHead).mockResolvedValue({ height: tip, time: task.decidedAt, rpc: "https://example.test", latency: 0 });
  vi.mocked(chainTime).mockResolvedValue(task.decidedAt);
  vi.mocked(getSettings).mockResolvedValue({
    admin: wallet("a"), feeRecipient: wallet("f"), verifier: wallet("v"), maxBounty: 10000, feeBps: 200, paused: false, grace: 30000,
  });
  vi.mocked(getStats).mockResolvedValue({ open: 0, submitted: 0, held: 0, settled: 1, refunded: 0, locked: 0, paid: 980 });
  blocks.clear();
  vi.mocked(rpcRead).mockImplementation(async path => {
    if (path.startsWith("blockchain?")) {
      const params = new URLSearchParams(path.split("?")[1]);
      const min = Number(params.get("minHeight")), max = Number(params.get("maxHeight"));
      return { block_metas: Array.from({ length: max - min + 1 }, (_, i) => ({
        header: { height: String(min + i), chain_id: "onyx-1", num_txs: String(blocks.get(min + i)?.length ?? 0) },
      })) };
    }
    if (path.startsWith("tx?hash=0x")) {
      const found = [...blocks].find(([, txs]) => txs.some(tx => path.endsWith(digest(tx.name))));
      return { height: String(found?.[0] ?? tip) };
    }
    const height = Number(path.split("=")[1]);
    const txs = blocks.get(height) ?? [];
    if (path.startsWith("block_results?")) return {
      height: String(height), results: { deliver_tx: txs.map(tx => ({ ResponseBase: {
        Error: tx.failed ? "failed" : null, Events: tx.events,
      } })) },
    };
    if (path.startsWith("block?")) return { block: {
      header: { height: String(height), chain_id: "onyx-1", time: new Date((task.decidedAt + height - tip) * 1000).toISOString() },
      data: { txs: txs.map(tx => Buffer.from(tx.name).toString("base64")) },
    } };
    throw new Error("Unexpected RPC call");
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("Panel transaction receipts", () => {
  it("accepts only successful realm events with the right field, member and participation flags", () => {
    const events = [
      vote(first, false), vote(first), { ...vote(last), pkg_path: "gno.land/r/unrelated" },
      vote("invalid"), event("CommitPanelVote", { signer: first, evidence: digest("bad") }),
      event("RevealPanelVote", { signer: first, commitment: digest("bad") }),
      event("RevealPanelVote", { signer: last, evidence: "malformed" }),
    ];
    const found = eventRecords({ ResponseBase: { Error: null, Events: events } }, onyxV24Realm);
    expect(found.map(row => row.commitment)).toEqual([digest("commitment-" + first), digest("evidence-" + first)]);
    const [commit, reveal] = found.map(row => ({ ...row, hash: digest("tx"), time: 1, height: tip }));
    const pending = { ...panel, members: panel.members.map(m => ({ ...m, revealed: false })) };
    expect(matchesProofEvent(task, commit, null, null, pending)).toBe(true);
    expect(matchesProofEvent(task, reveal, null, null, pending)).toBe(false);
    expect(matchesProofEvent(task, reveal, null, null, panel)).toBe(true);
    expect(matchesProofEvent(task, reveal)).toBe(false);
    for (const signer of [absent, task.worker])
      expect(matchesProofEvent(task, { ...commit, signer }, null, null, panel)).toBe(false);
    expect(matchesProofEvent(task, { ...reveal, task: "f".repeat(32) }, null, null, panel)).toBe(false);
    expect(matchesProofEvent(task, { ...reveal, commitment: "invalid" }, null, null, panel)).toBe(false);
  });

  it("backfills prior votes from a final receipt, retains both final events and exposes searchable history", async () => {
    setBlock(tip - 12, { name: "one", events: [vote(first, false)] }, { name: "two", events: [vote(last, false)] });
    setBlock(tip - 2, firstReveal());
    setBlock(tip - 1, { name: "failed", events: [vote(first)], failed: true },
      { name: "wrong-task", events: [event("RevealPanelVote", { id: "a".repeat(32), signer: first, evidence: digest("other") })] });
    setBlock(tip, settlement());
    for (const name of ["one", "two", "final"]) expect((await post(name)).status).toBe(200);
    expect((await post("mismatch")).status).toBe(409);
    const result = await GET(new Request("https://example.test/api/circuit?id=" + task.id));
    expect(result.status).toBe(200);
    const detail = await result.json();
    expect(detail.panel).toEqual(panel);
    const history = await receipts(scope(), task.id);
    expect(detail.receipts).toEqual(history);
    expect(history.map(r => r.method)).toEqual(["CommitPanelVote", "CommitPanelVote", "RevealPanelVote", "RevealPanelVote", "RecordVerdict"]);
    expect(history.slice(2).map(r => r.hash)).toEqual([digest("prior"), digest("final"), digest("final")]);
    expect(await receipts("other-realm", task.id)).toEqual([]);
    for (const query of [first, digest("prior"), digest("commitment-" + first), digest("evidence-" + first)]) {
      const response = await search(new Request("https://example.test/api/proof?q=" + query));
      expect((await response.json()).tasks.map((t: Task) => t.id)).toContain(task.id);
    }
    vi.mocked(rpcRead).mockClear();
    expect(await capture(task, digest("final"))).toBe(true);
    expect(rpcRead).toHaveBeenCalledTimes(3);
    expect(await receipts(scope(), task.id)).toEqual(history);
    expect((await confirmReceipts(task, digest("final"), null, null, 200, panel)).map(r => r.method))
      .toEqual(["RevealPanelVote", "RecordVerdict"]);
    const url = "https://example.test/api/proof?id=" + task.id;
    const { proof } = await (await search(new Request(url))).json();
    expect(proof).toMatchObject({ panel, observedAt: task.decidedAt, receipts: history });
    const { reference } = await (await search(new Request(url + "&verify=1"))).json();
    expect(reference.panel).toEqual(panel);
    expect(reference.receipts).toHaveLength(history.length);
    // A fresh re-read cannot infer a successful payment just from a verdict.
    expect(reference.receipts.at(-1)).toMatchObject({ method: "RecordVerdict", transfersMatch: false });
    vi.mocked(getPanel).mockResolvedValueOnce(null);
    expect((await search(new Request(url))).status).toBe(503);
    vi.mocked(getPanel).mockResolvedValueOnce({ ...panel, commitSeconds: 300 });
    expect((await search(new Request(url + "&verify=1"))).status).toBe(503);
  });

  it("reuses the current block for a preceding vote and keeps the deciding reveal next to its payout", async () => {
    setBlock(tip, firstReveal(), settlement());
    expect(await capture(task, digest("final"))).toBe(true);
    expect(rpcRead).toHaveBeenCalledTimes(3);
    expect((await receipts(scope(), task.id)).map(r => r.signer)).toEqual([first, last, ""]);
  });

  it("bounds discovery, never invents a vote, and allows explicit backfill from older blocks", async () => {
    setBlock(tip - 9, firstReveal());
    setBlock(tip, settlement());
    expect(await capture(task, digest("final"))).toBe(true);
    expect(rpcRead).not.toHaveBeenCalledWith("block_results?height=" + (tip - 9));
    expect((await receipts(scope(), task.id)).map(r => r.method)).toEqual(["RevealPanelVote", "RecordVerdict"]);
    expect(await capture(task, digest("prior"))).toBe(true);
    expect((await receipts(scope(), task.id)).map(r => r.signer)).toEqual([first, last, ""]);
  });

  it("keeps a confirmed payout if a prior block is unavailable and lets the indexer recover it", async () => {
    setBlock(tip - 13, { name: "one", events: [vote(first, false)] }, { name: "two", events: [vote(last, false)] });
    setBlock(tip - 1, firstReveal());
    setBlock(tip, settlement());
    const read = vi.mocked(rpcRead).getMockImplementation()!;
    vi.mocked(rpcRead).mockImplementation(async path => {
      if (path === "block_results?height=" + (tip - 1)) throw new Error("Unavailable");
      return read(path);
    });
    expect(await capture(task, digest("final"))).toBe(true);
    expect((await receipts(scope(), task.id)).map(r => r.method)).toEqual(["RevealPanelVote", "RecordVerdict"]);
    vi.mocked(rpcRead).mockImplementation(read);
    expect(await indexBlocks()).toEqual({ height: tip, remaining: 0 });
    expect((await receipts(scope(), task.id)).map(r => r.method)).toEqual([
      "CommitPanelVote", "CommitPanelVote", "RevealPanelVote", "RevealPanelVote", "RecordVerdict",
    ]);
  });
});
