import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BountyDraft } from "@/components/BountyDraft";
import { FundingPreview, WalletCheck } from "@/components/BountyPreflight";
import { Circuit } from "@/components/Circuit";
import { mainnetCallError, MainnetCosts, MainnetTerms, standardBounty } from "@/components/MainnetTerms";
import { MainnetDecision, MainnetReview } from "@/components/MainnetReview";
import { Certificate } from "@/components/ProofExplorer";
import { bountyQuote } from "@/lib/bounty-preflight";
import { mainnetBountyCap, mainnetGasFee, type RealmConfig, type TaskView } from "@/lib/circuit";
import { hashRubricHex, hashSubmissionHex } from "@/lib/hash";
import { creator } from "@/lib/mainnet-deployment.mjs";
import { reviewHoldHash } from "@/lib/review";
import { mainnetNetwork } from "@/lib/realm-paths";
import type { ProofBundle } from "@/lib/proof";
import Mainnet from "./page";
import Proofs from "./proof/page";
import Proof from "./proof/[id]/page";

vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

const config: RealmConfig = {
  admin: "creator", verifier: "verifier", feeRecipient: "creator", maxBounty: mainnetBountyCap, paused: false,
  feeBps: 200, grace: 604800, challengeWindow: 86400, panelCommitSeconds: 43200,
};
const rubric = { title: "Lap time", clauses: ["Contains exact text: 1:40"] };
const state = { ready: true, config, serverTime: 1_800_000_000 };
const id = "a".repeat(32);
const task: TaskView = {
  id, poster: "creator", worker: "", signer: "", rubric, rubricHash: hashRubricHex(rubric),
  status: "OPEN", method: "", deadline: state.serverTime + 300, amount: mainnetBountyCap,
  submissionHash: "", holdHash: "", verdictHash: "", decidedAt: 0, confidence: 0,
  submission: null, verdict: null, hold: null, judgeNote: null,
};
const seal = {
  method: "Seal", signer: "creator", amount: task.amount,
  args: [id, task.rubricHash, String(task.deadline), String(task.amount)],
};
const submit = { method: "SubmitWork", signer: "worker", args: [id, "b".repeat(64)], amount: 0 };
const reclaim = { method: "Reclaim", signer: "creator", args: [id], amount: 0 };
const funds = { balance: 1_000_000, fee: mainnetGasFee };

describe("mainnet circuit navigation", () => {
  it("keeps the dashboard, standard controls, search and proof links on mainnet", async () => {
    expect(html(<Mainnet />)).toContain('href="/mainnet/circuit"');
    const grid = html(<Circuit mainnet />);
    expect(grid).toContain("Real GNOT");
    for (const path of ["/mainnet", "/mainnet/proof", "/mainnet/circuit?view=create", "/mainnet/circuit?view=mine",
      "/mainnet/workflows", "/mainnet/circuit?view=review"])
      expect(grid).toContain('href="' + path + '"');
    expect(grid).not.toMatch(/Onyx|test GNOT|\/v25|\/v24|safety-car|garage|verifiers/);
    const listing = html(await Proofs({ searchParams: Promise.resolve({ search: " Lap time " }) }));
    expect(listing).toContain('action="/mainnet/proof"');
    expect(listing).toContain('value="Lap time"');
    expect(listing).toContain('href="/mainnet/circuit"');
    expect(listing).not.toMatch(/local validator|Onyx|test GNOT/);
    expect(html(await Proof({ params: Promise.resolve({ id }) }))).toContain('href="/mainnet/proof"');
    await expect(Proof({ params: Promise.resolve({ id: "bad-id" }) })).rejects.toThrow(/404/);
  });

  it("keeps the mainnet circuit separate from Onyx at the same package path", () => {
    const bundle: ProofBundle = {
      version: 1, network: mainnetNetwork, generatedAt: "2026-12-17T00:00:00Z", task,
      feeBps: config.feeBps, receipts: [], evidence: { rubric, verdict: null, hold: null, submission: null },
    };
    const proof = html(<Certificate live bundle={bundle} />);
    expect(proof).toContain('href="/mainnet/circuit?id=' + id + '"');
    expect(proof).not.toMatch(/passport|test GNOT|proof-badge/);
    const onyx = html(<Certificate live bundle={{ ...bundle, network: { ...mainnetNetwork, chainId: "onyx-1" } }} />);
    expect(onyx).toContain('href="/circuit?id=' + id + '"');
    expect(onyx).not.toContain("/mainnet/circuit");
  });

  it("offers only a standard draft without challenge or unsupported tools", () => {
    const draft = { title: "", clauses: "", amount: "", deadline: "", category: "Content", challenge: false };
    const form = html(<BountyDraft prefix="/mainnet" draft={draft} setDraft={vi.fn()} setNotice={vi.fn()}
      quote={bountyQuote("", config.maxBounty, 200)} config={config} serverTime={state.serverTime} />);
    expect(form).toContain("Maximum 0.1 GNOT");
    expect(form).not.toMatch(/challenge|workbench|Onyx/);
  });
});

describe("mainnet wallet review", () => {
  it("rechecks held evidence, roles and expiry while reviewing a manual decision", () => {
    const wallet = (letter: string) => "g1" + letter.repeat(38);
    const hold = "Inspect telemetry", submission = "Lap time 1:40";
    const held: TaskView = { ...task, status: "HELD", worker: wallet("a"), poster: wallet("c"),
      hold, holdHash: reviewHoldHash(hold), submission, submissionHash: hashSubmissionHex(submission) };
    const terms = { ...config, paused: true, admin: creator, feeRecipient: creator, verifier: wallet("d") };
    const holder = wallet("e"), reviewer = wallet("f");
    const context = { ...state, config: terms, reviewer: true,
      receipts: [{ task: id, commitment: held.holdHash, signer: holder, method: "RecordHold",
        height: 1, time: 1, hash: "a".repeat(64) }] };
    const call = { method: "RecordVerdict", signer: reviewer, amount: 0,
      args: [id, held.submissionHash, "b".repeat(64), "true", "100"] };
    expect(mainnetCallError(call, context, held)).toBeUndefined();
    for (const signer of [held.worker, held.poster, terms.verifier, terms.admin, holder, ""])
      expect(mainnetCallError({ ...call, signer }, context, held)).toBeTruthy();
    for (const change of [{ reviewer: false }, { receipts: [] }, { serverTime: task.deadline + terms.grace },
      { projectMilestone: true }, { config: { ...terms, feeRecipient: wallet("z") } }])
      expect(mainnetCallError(call, { ...context, ...change }, held)).toBeTruthy();
    for (const change of [{ submission: "stale" }, { hold: "stale" }, { rubric: null }, { challenge: true },
      { submissionHash: "d".repeat(64) }, { status: "SUBMITTED" as const }])
      expect(mainnetCallError(call, context, { ...held, ...change })).toBeTruthy();
    const panel = html(<MainnetReview task={held} config={terms} />);
    expect(panel).toContain("Manual review uses no AI attempts");
    expect(html(<MainnetReview task={held} config={terms} reason="Not authorized" />)).not.toContain("Ready for your review");
    for (const approved of [true, false]) {
      const decision = { clauses: [{ index: 0, passed: approved, reason: "Timing sheet" }], summary: "Public review" };
      const preview = html(<MainnetDecision task={held} config={terms} decision={decision} approved={approved} />);
      expect(preview).toContain(approved ? held.worker : held.poster);
      expect(preview).not.toContain(approved ? held.poster : held.worker);
      expect(preview).toContain("Timing sheet");
      const costs = html(<MainnetCosts method="RecordVerdict" funds={funds} amount={0} bounty={held.amount}
        config={terms} approved={approved} />);
      expect(costs).toContain(approved ? "Release escrow" : "Refund escrow");
      expect(costs.includes("Fee on approval")).toBe(approved);
    }
  });
  it("distinguishes escrow, fee, storage, gas and the creator or worker shortfall", () => {
    const review = (call: typeof seal) => html(<MainnetCosts {...call} funds={funds} bounty={task.amount} config={config} />);
    for (const text of ["0.1 GNOT", "0.098 GNOT", "0.002 GNOT", "1 GNOT", "0.022 GNOT", "1.122 GNOT", "real GNOT"])
      expect(review(seal)).toContain(text);
    expect(review(submit)).toContain("0.522 GNOT");
    expect(review(reclaim)).toContain("Return to creator");
    expect(review(reclaim)).not.toContain("Fee on approval");
    const preview = html(<FundingPreview config={config} criteria={["Provide a screenshot."]} address="creator"
      chainId={mainnetNetwork.chainId} funds={funds} quote={bountyQuote("0.1", config.maxBounty, 200)} challenge={false} />);
    for (const text of ["0.122 more GNOT", "up to 1 GNOT", "1.122 GNOT", "inspect the image"]) expect(preview).toContain(text);
    expect(html(<WalletCheck address="worker" funds={funds} chainId={mainnetNetwork.chainId}/>)).toContain("up to 0.5 GNOT");
    expect(html(<WalletCheck address="worker" funds={funds}/>)).toContain("up to 5 GNOT");
  });

  it("states the decision risk and real budget and computes both expiry times", () => {
    const terms = html(<MainnetTerms config={config} deadline={task.deadline} attempts={0} />);
    for (const text of ["<b>0</b>", "independent review", "does not reserve", "no challenge window", "7 days",
      new Date(task.deadline * 1000).toISOString(), new Date((task.deadline + config.grace) * 1000).toISOString()])
      expect(terms).toContain(text);
    expect(html(<MainnetTerms config={config} deadline={NaN} />)).toContain("Unknown");
  });

  it("blocks changed terms, unsupported methods, conflicts, missing evidence and stale state", () => {
    expect(mainnetCallError(seal, state, null)).toBeUndefined();
    expect(mainnetCallError(submit, state, task)).toBeUndefined();
    for (const method of ["SealWithChallenge", "RecordVerdict", "CancelBounty", "OpenDispute", "FinalizeVerdict"])
      expect(mainnetCallError({ ...submit, method }, state, task)).toBeTruthy();
    expect(mainnetCallError(seal, { ...state, config: { ...config, paused: true } }, null)).toBeTruthy();
    expect(mainnetCallError(seal, { ...state, serverTime: task.deadline }, null)).toBeTruthy();
    expect(mainnetCallError(submit, undefined, task)).toBeTruthy();
    expect(mainnetCallError(submit, state, { ...task, rubric: null })).toBeTruthy();
    expect(mainnetCallError(submit, state, { ...task, status: "SUBMITTED" })).toBeTruthy();
    for (const signer of [task.poster, config.verifier])
      expect(mainnetCallError({ ...submit, signer }, state, task)).toBeTruthy();
    for (const changed of [{ challenge: true }, { panelSize: 3 }, { participation: "team" as const }, { revisionLimit: 1 }])
      expect(standardBounty({ ...task, ...changed })).toBe(false);
  });

  it("permits reclaim only at expiry by the creator, even if deposits were paused", () => {
    const expiry = { ...state, config: { ...config, paused: true }, serverTime: task.deadline };
    const end = { ...expiry, serverTime: task.deadline + config.grace };
    expect(mainnetCallError(reclaim, state, task)).toBeTruthy();
    expect(mainnetCallError(reclaim, expiry, task)).toBeUndefined();
    expect(mainnetCallError({ ...reclaim, signer: "worker" }, end, task)).toBeTruthy();
    for (const status of ["SUBMITTED", "HELD"] as const) {
      expect(mainnetCallError(reclaim, { ...end, serverTime: end.serverTime - 1 }, { ...task, status })).toBeTruthy();
      expect(mainnetCallError(reclaim, end, { ...task, status })).toBeUndefined();
    }
    expect(mainnetCallError(reclaim, end, { ...task, status: "SETTLED" })).toBeTruthy();
  });
});
