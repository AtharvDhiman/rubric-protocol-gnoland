import type { Receipt, Task } from "../circuit";
import type { WalletGraphAnalysis } from "./graph";

export type RiskSeverity = "info" | "low" | "medium" | "high";

export type RiskObservation = {
  id: string;
  riskCategory:
    | "duplicate_evidence"
    | "near_duplicate_evidence"
    | "circular_payment"
    | "relationship_concentration"
    | "payout_frequency_anomaly"
    | "refund_frequency_anomaly"
    | "dispute_concentration"
    | "reviewer_overlap"
    | "timing_anomaly"
    | "coordinated_activity";
  subjectType: "wallet" | "pair" | "bounty" | "cluster";
  subjectId: string;
  severity: RiskSeverity;
  advisoryScore: number;
  sampleSize: number;
  observations: string[];
  evidenceRefs: string[];
  scoringExplanation: string;
  limitations: string;
};

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function interquartileRange(values: number[]): { q1: number; q3: number; iqr: number; upperFence: number } {
  if (!values.length) return { q1: 0, q3: 0, iqr: 0, upperFence: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = median(sorted.slice(0, Math.floor(sorted.length / 2)));
  const q3 = median(sorted.slice(Math.ceil(sorted.length / 2)));
  const iqr = q3 - q1;
  return { q1, q3, iqr, upperFence: q3 + 1.5 * iqr };
}

export function medianAbsoluteDeviation(values: number[]): number {
  if (!values.length) return 0;
  const med = median(values);
  return median(values.map((v) => Math.abs(v - med)));
}

export function robustZScore(value: number, baseline: number[]): number {
  if (baseline.length < 3) return 0;
  const med = median(baseline);
  const mad = medianAbsoluteDeviation(baseline);
  if (mad === 0) {
    const { iqr } = interquartileRange(baseline);
    if (iqr === 0) return value === med ? 0 : value > med ? 3.5 : -3.5;
    return (value - med) / (iqr * 0.7413);
  }
  return (0.6745 * (value - med)) / mad;
}

function shingles(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, 400);
  if (tokens.length < 3) return new Set(tokens);
  const set = new Set<string>();
  for (let i = 0; i <= tokens.length - 3; i++) {
    set.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }
  return set;
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let intersect = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) {
    if (large.has(item)) intersect++;
  }
  const union = a.size + b.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

export function detectSubmissionDuplicates(
  submissions: { task: string; hash: string; body: string }[],
): RiskObservation[] {
  const findings: RiskObservation[] = [];
  const byHash = new Map<string, string[]>();
  const parsed: { task: string; hash: string; text: string; set: Set<string> }[] = [];

  for (const row of submissions.slice(0, 150)) {
    const tasks = byHash.get(row.hash) ?? [];
    if (!tasks.includes(row.task)) tasks.push(row.task);
    byHash.set(row.hash, tasks);
    let text = row.body;
    try {
      const decoded = JSON.parse(row.body);
      if (typeof decoded === "string") text = decoded;
    } catch {
      /* keep raw */
    }
    if (text.length >= 24) {
      parsed.push({ task: row.task, hash: row.hash, text, set: shingles(text) });
    }
  }

  for (const [digest, taskIds] of byHash.entries()) {
    if (taskIds.length >= 2) {
      findings.push({
        id: `dup:${digest.slice(0, 16)}`,
        riskCategory: "duplicate_evidence",
        subjectType: "bounty",
        subjectId: taskIds[0],
        severity: taskIds.length >= 3 ? "high" : "medium",
        advisoryScore: Math.min(90, 45 + taskIds.length * 15),
        sampleSize: taskIds.length,
        observations: [`Identical SHA-256 submission digest ${digest.slice(0, 16)}… appears across ${taskIds.length} bounties.`],
        evidenceRefs: taskIds.slice(0, 8),
        scoringExplanation: "Exact digest collision across independent bounty IDs.",
        limitations: "Repeated standard templates or boilerplate test outputs can match legitimately; verify task rubrics.",
      });
    }
  }

  const seenPairs = new Set<string>();
  for (let i = 0; i < parsed.length; i++) {
    for (let j = i + 1; j < parsed.length; j++) {
      if (parsed[i].hash === parsed[j].hash || parsed[i].task === parsed[j].task) continue;
      const sim = jaccardSimilarity(parsed[i].set, parsed[j].set);
      if (sim >= 0.8) {
        const key = [parsed[i].task, parsed[j].task].sort().join(":");
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        findings.push({
          id: `neardup:${key.slice(0, 24)}`,
          riskCategory: "near_duplicate_evidence",
          subjectType: "bounty",
          subjectId: parsed[i].task,
          severity: sim >= 0.92 ? "medium" : "low",
          advisoryScore: Math.round(sim * 70),
          sampleSize: 2,
          observations: [`Submission 3-shingle Jaccard similarity of ${(sim * 100).toFixed(1)}% with bounty ${parsed[j].task}.`],
          evidenceRefs: [parsed[i].task, parsed[j].task],
          scoringExplanation: "Token 3-gram Jaccard similarity exceeded 80% threshold over bounded recent public submissions.",
          limitations: "Small structured JSON/CSV outputs or common wording may overlap without improper reuse.",
        });
      }
    }
  }
  return findings;
}

export function analyzeBehavioralAnomalies(
  tasks: Task[],
  receipts: Receipt[],
  graph: WalletGraphAnalysis,
): RiskObservation[] {
  const findings: RiskObservation[] = [];

  for (const cycle of graph.cycles) {
    findings.push({
      id: `cycle:${cycle.wallets.slice(0, 3).map((w) => w.slice(0, 8)).join("-")}`,
      riskCategory: "circular_payment",
      subjectType: "cluster",
      subjectId: cycle.wallets[0],
      severity: cycle.edgeCount === 2 ? "medium" : "high",
      advisoryScore: Math.min(92, 55 + cycle.edgeCount * 10),
      sampleSize: cycle.edgeCount,
      observations: [
        `Directed payment cycle detected across ${cycle.edgeCount} settlement edges (${cycle.wallets.join(" -> ")}).`,
      ],
      evidenceRefs: cycle.wallets,
      scoringExplanation: "Simple directed cycle in settled payment/team edges.",
      limitations: "Legitimate contributors can hire one another on separate tasks; advisory indicator only.",
    });
  }

  for (const conc of graph.highConcentrationWallets) {
    findings.push({
      id: `conc:${conc.wallet}`,
      riskCategory: "relationship_concentration",
      subjectType: "wallet",
      subjectId: conc.wallet,
      severity: conc.sampleSize >= 5 && conc.hhi >= 0.8 ? "medium" : "low",
      advisoryScore: Math.round(conc.hhi * 75),
      sampleSize: conc.sampleSize,
      observations: [
        `Counterparty HHI ${conc.hhi} (top counterparty share ${(conc.topShare * 100).toFixed(0)}%) across ${conc.sampleSize} settled interactions.`,
      ],
      evidenceRefs: [conc.wallet],
      scoringExplanation: "Herfindahl-Hirschman Index >= 0.60 over settled counterparties with sampleSize >= 3.",
      limitations: "Early networks or dedicated team collaborations naturally exhibit concentrated counterparties.",
    });
  }

  for (const overlap of graph.reviewerOverlapPairs) {
    if (overlap.count >= 3) {
      findings.push({
        id: `rev:${overlap.reviewer.slice(0, 10)}:${overlap.counterparty.slice(0, 10)}`,
        riskCategory: "reviewer_overlap",
        subjectType: "pair",
        subjectId: overlap.reviewer,
        severity: overlap.count >= 5 ? "medium" : "low",
        advisoryScore: Math.min(80, 30 + overlap.count * 8),
        sampleSize: overlap.count,
        observations: [
          `Reviewer/verifier ${overlap.reviewer} evaluated ${overlap.count} bounties involving ${overlap.counterparty}.`,
        ],
        evidenceRefs: overlap.bountyIds,
        scoringExplanation: "Repeated evaluation overlap count >= 3.",
        limitations: "Small active verifier pools naturally see repeat pairings.",
      });
    }
  }

  // Statistical anomalies across settled payouts, refunds, disputes, and timing
  const payoutCounts = graph.nodes.filter((n) => n.settledCount > 0).map((n) => n.settledCount);
  const refundRates = graph.nodes
    .filter((n) => n.fundedCount >= 3)
    .map((n) => ({ wallet: n.id, count: n.fundedCount, rate: n.refundedCount / n.fundedCount }));
  const disputeRates = graph.nodes
    .filter((n) => n.fundedCount >= 3)
    .map((n) => ({ wallet: n.id, count: n.fundedCount, rate: n.disputedCount / n.fundedCount }));

  if (payoutCounts.length >= 4) {
    const fence = interquartileRange(payoutCounts).upperFence;
    for (const node of graph.nodes) {
      if (node.settledCount < 4) continue;
      const z = robustZScore(node.settledCount, payoutCounts);
      if (z >= 3.0 && node.settledCount > fence) {
        findings.push({
          id: `payout-freq:${node.id}`,
          riskCategory: "payout_frequency_anomaly",
          subjectType: "wallet",
          subjectId: node.id,
          severity: "low",
          advisoryScore: Math.min(75, Math.round(30 + z * 8)),
          sampleSize: node.settledCount,
          observations: [
            `Settled payout count (${node.settledCount}) exceeds Tukey upper fence (${fence.toFixed(1)}) with robust z-score ${z.toFixed(2)}.`,
          ],
          evidenceRefs: [node.id],
          scoringExplanation: "MAD-based robust z-score >= 3.0 and above Q3 + 1.5*IQR.",
          limitations: "High-activity automated agents or regular contributors can exceed median payout counts legitimately.",
        });
      }
    }
  }

  const refundBaseline = refundRates.map((r) => r.rate);
  if (refundBaseline.length >= 4) {
    for (const item of refundRates) {
      const z = robustZScore(item.rate, refundBaseline);
      if (item.rate >= 0.6 && z >= 2.5) {
        findings.push({
          id: `refund-freq:${item.wallet}`,
          riskCategory: "refund_frequency_anomaly",
          subjectType: "wallet",
          subjectId: item.wallet,
          severity: "low",
          advisoryScore: Math.round(item.rate * 65),
          sampleSize: item.count,
          observations: [
            `Refund ratio ${(item.rate * 100).toFixed(0)}% across ${item.count} funded bounties (robust z-score ${z.toFixed(2)}).`,
          ],
          evidenceRefs: [item.wallet],
          scoringExplanation: "Creator refund ratio >= 60% with robust z-score >= 2.5.",
          limitations: "Strict criteria or test cancellations can raise refund rates without bad faith.",
        });
      }
    }
  }

  const disputeBaseline = disputeRates.map((r) => r.rate);
  if (disputeBaseline.length >= 4) {
    for (const item of disputeRates) {
      const z = robustZScore(item.rate, disputeBaseline);
      if (item.rate >= 0.5 && z >= 2.5) {
        findings.push({
          id: `dispute-conc:${item.wallet}`,
          riskCategory: "dispute_concentration",
          subjectType: "wallet",
          subjectId: item.wallet,
          severity: "low",
          advisoryScore: Math.round(item.rate * 65),
          sampleSize: item.count,
          observations: [
            `Dispute ratio ${(item.rate * 100).toFixed(0)}% across ${item.count} bounties (robust z-score ${z.toFixed(2)}).`,
          ],
          evidenceRefs: [item.wallet],
          scoringExplanation: "Dispute frequency >= 50% with robust z-score >= 2.5.",
          limitations: "Challenging ambiguous rubrics is an intentional safeguard of the protocol.",
        });
      }
    }
  }

  // Timing anomaly: submit -> settle duration compared against historical MAD baseline
  const submitMap = new Map<string, number>();
  const settleMap = new Map<string, number>();
  for (const r of receipts) {
    if (r.method === "SubmitWork") submitMap.set(r.task, Number(r.time));
    if (r.method === "RecordVerdict") settleMap.set(r.task, Number(r.time));
  }
  const durations: { task: string; ms: number }[] = [];
  for (const t of tasks) {
    const s = submitMap.get(t.id);
    const e = settleMap.get(t.id);
    if (s && e && e >= s) durations.push({ task: t.id, ms: e - s });
  }
  const msValues = durations.map((d) => d.ms);
  if (msValues.length >= 5) {
    for (const item of durations) {
      const z = robustZScore(item.ms, msValues);
      if (Math.abs(z) >= 3.5) {
        findings.push({
          id: `timing:${item.task}`,
          riskCategory: "timing_anomaly",
          subjectType: "bounty",
          subjectId: item.task,
          severity: "info",
          advisoryScore: Math.min(60, Math.round(20 + Math.abs(z) * 7)),
          sampleSize: msValues.length,
          observations: [
            `Submit-to-verdict latency ${Math.round(item.ms / 1000)}s deviates from baseline median ${Math.round(median(msValues) / 1000)}s (robust z=${z.toFixed(2)}).`,
          ],
          evidenceRefs: [item.task],
          scoringExplanation: "Absolute robust z-score >= 3.5 over indexed submit-to-verdict intervals.",
          limitations: "Deterministic auto-settlement vs slow manual review naturally spans milliseconds to days.",
        });
      }
    }
  }

  return findings;
}
