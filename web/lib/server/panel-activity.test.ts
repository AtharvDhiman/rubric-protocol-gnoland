import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import archived from "../../public/proofs/onyx-v25-panel.json";
import type { Task } from "../circuit";
import { panelArchive } from "../onyx-v25-panel";
import { selectTasks } from "./dashboard";
import { indexTask, putReceipt, receiptsForTasks, taskPage } from "./storage";

const { task, panel, receipts } = panelArchive(archived)!.bundle;
const voter = panel!.members.find(member => member.revealed && member.wallet !== task.signer)!.wallet;
const absent = panel!.members.find(member => !member.committed)!.wallet;
const commit = receipts.find(row => row.method === "CommitPanelVote" && row.signer === voter)!;
const reveal = receipts.find(row => row.method === "RevealPanelVote" && row.signer === voter)!;
const disputed: Task = { ...task, status: "DISPUTED", method: "", signer: "", verdictHash: "", decidedAt: 0 };

async function activity(scope: string, viewer: string, role?: string) {
  const page = await taskPage(scope, { viewer, role });
  const events = await receiptsForTasks(scope, page.tasks.map(record => record.id));
  const params = new URLSearchParams({ view: "mine" });
  if (role) params.set("role", role);
  const views = page.tasks.map(record => ({
    ...record, rubric: null, submission: null, verdict: null, hold: null, judgeNote: null,
  }));
  const result = selectTasks(views, params, viewer, events);
  expect(result.total).toBe(page.total);
  return result.activity[task.id];
}

describe("My activity for an Onyx panel", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:").stubEnv("VERCEL", "0");
  });
  afterAll(() => { vi.unstubAllEnvs(); });

  it("lists a committed reviewer once without assigning a payout or another member's work", async () => {
    await indexTask("voting", disputed, null);
    await indexTask("unrelated", disputed, null);
    await putReceipt("voting", commit);
    await putReceipt("voting", commit);
    const expected = [{ label: "Committed panel vote", time: commit.time, hash: commit.hash }];
    expect(await activity("voting", voter, "Reviewed")).toEqual(expected);
    expect(await activity("voting", voter)).toEqual(expected);
    expect(await activity("voting", voter, "Worked")).toBeUndefined();
    expect(await activity("voting", task.signer, "Reviewed")).toBeUndefined();
    expect(await activity("unrelated", voter, "Reviewed")).toBeUndefined();
  });

  it("includes a non-deciding reveal and shows the deciding transaction just once", async () => {
    await indexTask("settled", task, null);
    for (const row of receipts) await putReceipt("settled", row);
    expect(await activity("settled", voter, "Reviewed")).toEqual([
      { label: "Revealed panel vote", hash: reveal.hash, time: reveal.time },
      { label: "Committed panel vote", hash: commit.hash, time: commit.time },
    ]);
    const decisive = await activity("settled", task.signer, "Reviewed");
    expect(decisive).toHaveLength(2);
    expect(decisive.filter(row => row.hash === receipts.find(r => r.method === "RecordVerdict")!.hash)).toHaveLength(1);
    expect(await activity("settled", absent, "Reviewed")).toBeUndefined();
    expect(await activity("settled", task.poster, "Reviewed")).toBeUndefined();
    expect((await activity("settled", task.worker)).filter(row => row.label === "Payout")).toHaveLength(1);
  });

  it("recognizes a reveal during backfill without treating other repeatable events as votes", async () => {
    await indexTask("backfill", disputed, null);
    await putReceipt("backfill", { ...commit, method: "RequestRevision" });
    expect(await activity("backfill", voter)).toBeUndefined();
    await putReceipt("backfill", reveal);
    expect(await activity("backfill", voter, "Reviewed")).toEqual([
      { label: "Revealed panel vote", hash: reveal.hash, time: reveal.time },
    ]);
  });
});
