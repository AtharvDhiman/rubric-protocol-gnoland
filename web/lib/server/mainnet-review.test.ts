import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/mainnet/circuit/route";
import { mainnetGasFee, type Task } from "../circuit";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex } from "../hash";
import { chain, creator, realm } from "../mainnet-deployment.mjs";
import { mainnetNetwork } from "../realm-paths";
import { buildReviewedVerdict, reviewHoldHash } from "../review";
import {
  chainHead, chainTime, getBountyView, getSettings, getStats, getTask, getTasks, isReviewer,
  realmStatus, rpcRead, signSettlement, walletFunds,
} from "./chain";
import { checkDatabase, dueSubmissions, jobStatus, putReceipt, readEvidence, receipts, saveEvidence } from "./storage";

// Exercise the dedicated route, SQLite, evidence commitments and receipt decoder.
// All chain reads are isolated from public RPCs and no signing key is used.
vi.mock("./chain", async original => ({
  ...await original<typeof import("./chain")>(),
  chainHead: vi.fn(), chainTime: vi.fn(), getBountyView: vi.fn(), getSettings: vi.fn(), getStats: vi.fn(),
  getTask: vi.fn(), getTasks: vi.fn(), isReviewer: vi.fn(), realmStatus: vi.fn(), rpcRead: vi.fn(),
  signSettlement: vi.fn(), walletFunds: vi.fn(),
}));

const url = "https://example.test/api/mainnet/circuit";
const key = chain + ":" + realm;
const account = (char: string) => "g1" + char.repeat(38);
const reviewer = account("a"), originalVerifier = account("c"), verifier = account("d");
const rubric = { title: "Qualifying", clauses: ["Provide a lap time."] };
const submission = "My lap took 92 seconds.", hold = "Confirm the recorded time against the timing sheet.";
const now = Math.floor(Date.now() / 1000);
const height = 2_350_000;
const canonical = (task: Task) => [
  "# Bounty `" + task.id + "`", "| State | " + task.status + " |",
  "| Criteria commitment | `" + task.rubricHash + "` |",
  "| Submission commitment | `" + task.submissionHash + "` |", "| Hold commitment | `" + task.holdHash + "` |",
].join("\n");
let held: Task;
let sequence = 0;
const quote = (viewer = reviewer, digest = held.submissionHash) =>
  GET(new Request(url + "?" + new URLSearchParams({ funds: "1", id: held.id, method: "RecordVerdict", viewer, submission: digest })));
const publish = (body: object) => POST(new Request(url, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: held.id, ...body }),
}));

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network access is disabled."); }));
  vi.stubEnv("VERCEL", "0").stubEnv("RUBRIC_MAINNET_AUTOPAY", "").stubEnv("DATABASE_URL", "")
    .stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:");
  await checkDatabase();
  held = {
    id: (++sequence).toString(16).padStart(32, "0"), poster: account("e"), worker: account("f"),
    rubricHash: hashRubricHex(rubric), submissionHash: hashSubmissionHex(submission), holdHash: reviewHoldHash(hold),
    status: "HELD", amount: 100_000, deadline: now - 10, confidence: 0, signer: "", method: "",
    verdictHash: "", decidedAt: 0, challenge: false, panelSize: 0,
  };
  vi.mocked(realmStatus).mockResolvedValue("active");
  vi.mocked(chainHead).mockResolvedValue({ time: now, height, rpc: mainnetNetwork.rpc, latency: 0 });
  vi.mocked(chainTime).mockResolvedValue(now);
  vi.mocked(getSettings).mockResolvedValue({
    admin: creator, verifier, feeRecipient: creator, paused: true, maxBounty: 100_000, feeBps: 200, grace: 604800,
  });
  vi.mocked(getStats).mockResolvedValue({ open: 0, submitted: 0, held: 1, settled: 0, refunded: 0, locked: held.amount, paid: 0 });
  vi.mocked(getTasks).mockResolvedValue([held]);
  vi.mocked(getTask).mockResolvedValue(held);
  vi.mocked(getBountyView).mockResolvedValue(canonical(held));
  vi.mocked(isReviewer).mockResolvedValue(true);
  vi.mocked(walletFunds).mockResolvedValue({ balance: 600000, fee: 20000 });
  await saveEvidence(key, held.id, "rubric", held.rubricHash, rubric);
  await saveEvidence(key, held.id, "submission", held.submissionHash, submission);
  await saveEvidence(key, held.id, "hold", held.holdHash, hold);
  await putReceipt(key, { task: held.id, hash: "a".repeat(64), commitment: held.holdHash,
    height, time: now * 1000, signer: originalVerifier, method: "RecordHold" });
});

afterEach(() => {
  expect(signSettlement).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Independent mainnet review", () => {
  it("keeps review available during a deposit pause and with the automatic signer disabled", async () => {
    const listing = await GET(new Request(url + "?view=review&viewer=" + reviewer));
    expect(await listing.json()).toMatchObject({ reviewer: true, tasks: expect.arrayContaining([
      expect.objectContaining({ id: held.id, hold, submission, rubric }),
    ]) });
    expect(await (await quote()).json()).toMatchObject({ chainId: chain, realm, fee: mainnetGasFee,
      viewer: reviewer, funding: false, review: { id: held.id, submission: held.submissionHash } });
    vi.mocked(isReviewer).mockResolvedValue(false);
    expect(await (await GET(new Request(url + "?view=review&viewer=" + reviewer))).json())
      .toMatchObject({ reviewer: false, tasks: [] });
    expect((await quote()).status).toBe(403);
  });

  it("blocks interested wallets, stale commitments, late decisions, missing evidence and milestones", async () => {
    for (const signer of [originalVerifier, verifier, creator, held.poster, held.worker])
      expect((await quote(signer)).status).toBe(409);
    expect((await quote(reviewer, "0".repeat(64))).status).toBe(409);
    vi.mocked(chainTime).mockResolvedValueOnce(held.deadline + 604800);
    expect((await quote()).status).toBe(409);
    vi.mocked(getBountyView).mockResolvedValueOnce(canonical(held) + "\n| Project | child |");
    expect((await quote()).status).toBe(409);
    const next = { ...held, submissionHash: "1".repeat(64) };
    vi.mocked(getTask).mockResolvedValueOnce(next);
    vi.mocked(getBountyView).mockResolvedValueOnce(canonical(next));
    expect((await quote(reviewer, next.submissionHash)).status).toBe(409);
    expect(walletFunds).not.toHaveBeenCalled();
  });

  it.each([true, false])("publishes only the signed human decision with its exact bank outcome, approved=%s", async approved => {
    const value = { summary: "Checked the timing sheet", clauses: [{ index: 0, reason: "Measured lap", passed: approved }] };
    const verdict = buildReviewedVerdict({ reviewerAddress: reviewer, decision: value, rubricTitle: rubric.title,
      clauseCount: 1, outcome: approved ? "approved" : "rejected" });
    const final: Task = { ...held, status: approved ? "SETTLED" : "REFUNDED", signer: reviewer,
      verdictHash: hashVerdictHex(verdict), method: "human", confidence: 100, decidedAt: now };
    const bytes = Buffer.from("local review fixture " + held.id);
    const tx = createHash("sha256").update(bytes).digest("hex");
    const review = { action: "review", value, tx, address: reviewer };
    expect((await publish(review)).status).toBe(409);
    vi.mocked(getTask).mockResolvedValue(final);
    vi.mocked(isReviewer).mockResolvedValue(false); // permission rotated after settlement
    expect((await publish({ ...review, address: held.worker })).status).toBe(403);
    expect((await publish({ ...review, value: { ...value, summary: "Altered" } })).status).toBe(409);
    vi.mocked(getTask).mockResolvedValueOnce({ ...final, status: approved ? "REFUNDED" : "SETTLED" });
    expect((await publish(review)).status).toBe(409);
    const payment = (to: string, amount: number) => ({
      "@type": "/bank.TransferEvent", from: "g1xkutlm74hzt2rjyze6s45rk0svt42j6vrjxf4y", to, coins: amount + "ugnot",
    });
    const event = { "@type": "/tm.Event", type: "RecordVerdict", pkg_path: realm,
      attrs: [{ key: "id", value: held.id }, { key: "reasoning", value: final.verdictHash }, { key: "outcome", value: final.status }] };
    const records = (payments: object[]) => {
      vi.mocked(rpcRead).mockResolvedValueOnce({ height })
        .mockResolvedValueOnce({ height, results: { deliver_tx: [{ ResponseBase: { Error: null, Events: [...payments, event] } }] } })
        .mockResolvedValueOnce({ block: { header: { chain_id: chain, height, time: new Date().toISOString() },
          data: { txs: [bytes.toString("base64")] } } });
    };
    records([payment(held.poster, 1)]);
    expect((await publish(review)).status).toBe(409);
    expect(await readEvidence(key, held.id, "verdict", final.verdictHash)).toBeNull();
    records(approved ? [payment(held.worker, 98000), payment(creator, 2000)] : [payment(held.poster, 100000)]);
    expect(await (await publish(review)).json()).toMatchObject({ task: { ...final, verdict } });
    expect(await receipts(key, held.id)).toContainEqual(expect.objectContaining({ hash: tx, method: "RecordVerdict" }));
    expect(await jobStatus(key, held.id)).toBeFalsy();
  });

  it("prevents both publishing and recovering advanced work from scheduling a standard payout", async () => {
    const work: Task = { ...held, status: "SUBMITTED", holdHash: "" };
    vi.mocked(getTask).mockResolvedValue({ ...work, challenge: true });
    expect((await publish({ action: "submission", value: submission })).ok).toBe(true);
    vi.mocked(getTask).mockResolvedValue(work);
    vi.mocked(getBountyView).mockResolvedValue(canonical(work) + "\n| Project | milestone |");
    expect((await publish({ action: "recover", value: { rubric, submission, hold: null, verdict: null } })).ok).toBe(true);
    expect(await dueSubmissions(key, 3)).toEqual([]);
    vi.mocked(getBountyView).mockResolvedValue(canonical(work));
    expect((await publish({ action: "submission", value: submission })).ok).toBe(true);
    expect(await dueSubmissions(key, 3)).toContainEqual({ task: held.id });
  });
});
