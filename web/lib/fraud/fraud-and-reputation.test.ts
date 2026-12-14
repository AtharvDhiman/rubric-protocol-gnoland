import { describe, expect, it } from "vitest";
import type { Receipt, Task } from "../circuit";
import { buildWalletGraph } from "./graph";
import {
  analyzeBehavioralAnomalies,
  detectSubmissionDuplicates,
  interquartileRange,
  median,
  medianAbsoluteDeviation,
  robustZScore,
} from "./anomalies";
import { computeReputationV2, podiumCompositeScore } from "../reputation";

const wA = "g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm";
const wB = "g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0";
const wC = "g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j";
const wRev = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";

function makeTask(id: string, poster: string, worker: string, amount: number, status: Task["status"] = "SETTLED", signer = ""): Task {
  return {
    id,
    poster,
    worker,
    amount,
    deadline: 2_000_000,
    rubricHash: "1".repeat(64),
    submissionHash: "2".repeat(64),
    verdictHash: status === "SETTLED" || status === "REFUNDED" ? "3".repeat(64) : "",
    status,
    decidedAt: 1_750_000_000,
    signer: signer || wRev,
    method: "ai",
    confidence: 95,
  } as Task;
}

describe("Wallet graph, collusion analysis, and reputation-v2", () => {
  it("detects circular payment loops, connected components, and concentration without labeling wallets fraudulent", () => {
    const tasks: Task[] = [
      makeTask("a".repeat(32), wA, wB, 1_000_000, "SETTLED"),
      makeTask("b".repeat(32), wB, wC, 1_000_000, "SETTLED"),
      makeTask("c".repeat(32), wC, wA, 1_000_000, "SETTLED"),
    ];
    const receipts: Receipt[] = tasks.flatMap((t, idx) => [
      { task: t.id, method: "Seal", hash: "4".repeat(63) + idx, height: 100 + idx * 10, time: 1_700_000_000_000 + idx * 1000, signer: t.poster, commitment: t.rubricHash },
      { task: t.id, method: "SubmitWork", hash: "5".repeat(63) + idx, height: 101 + idx * 10, time: 1_700_000_001_000 + idx * 1000, signer: t.worker, commitment: t.submissionHash },
      { task: t.id, method: "RecordVerdict", hash: "6".repeat(63) + idx, height: 102 + idx * 10, time: 1_700_000_002_000 + idx * 1000, signer: wRev, commitment: t.verdictHash },
    ]);

    const graph = buildWalletGraph(tasks, receipts, []);
    expect(graph.cycles.length).toBeGreaterThanOrEqual(1);
    expect(graph.cycles[0].wallets).toEqual(expect.arrayContaining([wA, wB, wC]));
    expect(graph.componentCount).toBe(1);

    const findings = analyzeBehavioralAnomalies(tasks, receipts, graph);
    const circular = findings.find((f) => f.riskCategory === "circular_payment");
    expect(circular).toBeDefined();
    expect(circular?.sampleSize).toBeGreaterThanOrEqual(3);
    expect(circular?.limitations).toBeTruthy();
  });

  it("identifies exact digest duplicates and near-duplicate submissions using 3-shingle Jaccard similarity", () => {
    const baseText = "Comprehensive verification report evaluating determinism security replay resilience across all smart contract escrow flows";
    const nearText = baseText + " verified";
    const digestA = "a".repeat(64);
    const digestB = "b".repeat(64);
    const dupes = detectSubmissionDuplicates([
      { task: "1".repeat(32), hash: digestA, body: JSON.stringify(baseText) },
      { task: "2".repeat(32), hash: digestA, body: JSON.stringify(baseText) },
      { task: "3".repeat(32), hash: digestB, body: JSON.stringify(nearText) },
    ]);
    expect(dupes.map((d) => d.riskCategory)).toContain("duplicate_evidence");
    expect(dupes.map((d) => d.riskCategory)).toContain("near_duplicate_evidence");
  });

  it("computes robust statistical measures (median, IQR, MAD, robust z-score)", () => {
    const baseline = [1, 2, 2, 2, 3, 2, 1];
    expect(median(baseline)).toBe(2);
    expect(medianAbsoluteDeviation(baseline)).toBe(0);
    expect(interquartileRange(baseline).iqr).toBeGreaterThanOrEqual(0);
    expect(robustZScore(100, baseline)).toBeGreaterThan(3);
    expect(robustZScore(2, baseline)).toBe(0);
  });

  it("computes reputation-v2 cleanly without rewarding wash volume or penalizing new wallets", () => {
    const newWalletRep = computeReputationV2({
      wallet: wA,
      paid: 0,
      counterparties: 0,
      posted: 0,
      expired: 0,
      reviews: 0,
      skills: [],
      tasks: [],
    });
    expect(newWalletRep.sampleSufficiency).toBe("none");
    expect(newWalletRep.contributorScore).toBe(50);
    expect(newWalletRep.reviewerReliability.reliabilityScore).toBeNull();

    // Volume-heavy single counterparty vs diverse small-bounty contributor
    expect(podiumCompositeScore(1, 1)).toBeLessThan(podiumCompositeScore(5, 5));

    const veteran = computeReputationV2({
      wallet: wB,
      paid: 6,
      counterparties: 4,
      posted: 1,
      expired: 0,
      reviews: 5,
      skills: [{ category: "Code", paid: 4 }, { category: "Verification", paid: 2 }],
      tasks: [
        makeTask("a".repeat(32), wA, wB, 500_000, "SETTLED"),
        makeTask("b".repeat(32), wC, wB, 500_000, "SETTLED"),
        makeTask("c".repeat(32), wA, wC, 500_000, "SETTLED", wB),
      ],
      verifierJobs: [
        { task: "d".repeat(32), status: "submitted", agreementMatched: true, responseTimeMs: 420 },
        { task: "e".repeat(32), status: "submitted", agreementMatched: false, responseTimeMs: 580 },
      ],
    });
    expect(veteran.formulaVersion).toBe("reputation-v2");
    expect(veteran.contributorScore).toBeGreaterThan(50);
    expect(veteran.reviewerReliability.subjectiveAgreementRate).toBe(50);
    expect(veteran.reviewerReliability.objectiveNonOverturnRate).not.toBeNull();
    expect(veteran.reviewerReliability.avgResponseMs).toBe(500);
  });
});
