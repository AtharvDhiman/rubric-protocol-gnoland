import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBundle, verifyChainReference, type ProofBundle } from "./proof";

const examples = [
  "../../docs/local-proof-example.json",
  "../../docs/local-challenge-proof.json",
  "../public/examples/local-review-proof.json",
  "../public/examples/local-quorum-proof.json",
];

function exportedProof(path: string) {
  const bundle = parseBundle(JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")));
  if (!bundle) throw new Error("Invalid public fixture " + path);
  return bundle;
}

// Use an independent copy of the original events as the trusted RPC fixture.
function reference(bundle: ProofBundle) {
  return structuredClone({ ...bundle.network, task: bundle.task, feeBps: bundle.feeBps,
    receipts: bundle.receipts, block: Math.max(...bundle.receipts.map(row => row.height)),
    workflow: bundle.workflow, quorum: bundle.quorum });
}

describe("proof receipt coverage", () => {
  it.each(examples)("keeps %s verifiable while detecting removed or repeated events", path => {
    const bundle = exportedProof(path);
    const chain = reference(bundle);
    expect(verifyChainReference({ ...bundle, receipts: [...bundle.receipts].reverse() }, chain).verified).toBe(true);
    expect(verifyChainReference({ ...bundle, receipts: [] }, chain).verified).toBe(false);
    for (const [index, event] of bundle.receipts.entries()) {
      const removed = bundle.receipts.filter((_, i) => i !== index);
      expect(verifyChainReference({ ...bundle, receipts: removed }, chain)).toMatchObject({
        verified: false, missingReceipts: [event.method],
      });
      const duplicated = [...bundle.receipts, { ...event }];
      expect(verifyChainReference({ ...bundle, receipts: duplicated }, chain)).toMatchObject({
        verified: false, receiptsMatch: false,
      });
    }
  });

  it("permits additional recovered reference events without requiring identical arrays", () => {
    const bundle = exportedProof(examples[0]);
    const chain = reference(bundle);
    chain.receipts.push({ ...chain.receipts[0], method: "SealWorkflow" });
    expect(verifyChainReference(bundle, chain).verified).toBe(true);
  });

  it("does not substitute a different task or commitment when a reference includes other events", () => {
    const bundle = exportedProof(examples[0]);
    const seal = bundle.receipts.find(row => row.method === "Seal")!;
    for (const replacement of [{ task: "0".repeat(32) }, { commitment: "0".repeat(64) }]) {
      const other = { ...seal, ...replacement, hash: "f".repeat(64) };
      const chain = reference(bundle);
      chain.receipts.push(other);
      const receipts = bundle.receipts.map(row => row === seal ? other : row);
      expect(verifyChainReference({ ...bundle, receipts }, chain)).toMatchObject({
        verified: false, missingReceipts: ["Seal"],
      });
    }
  });

  it("requires a distinct original submission and each revision even with repeated reviewer reasons", () => {
    const bundle = exportedProof(examples[2]);
    const first = "a".repeat(64), second = "b".repeat(64), detail = "c".repeat(64);
    const reviewer = bundle.task.signer;
    const original = bundle.receipts.find(r => r.method === "SubmitWork")!;
    original.commitment = first;
    bundle.workflow = {
      mode: "open", accepted: false, selected: "", reservedUntil: 0, revisionUntil: 0,
      reviewUntil: bundle.task.deadline, maxRevisions: 2, revisionReasons: "evidence",
      applications: [], shares: [], teamAccepted: [], revisions: [
        { before: first, after: second, detail, reviewer, reason: "evidence" },
        { before: second, after: bundle.task.submissionHash, detail, reviewer, reason: "evidence" },
      ],
    };
    for (const [i, revision] of bundle.workflow.revisions.entries()) {
      bundle.receipts.push({ ...original, method: "RequestRevision", hash: String(2 * i + 1).repeat(64),
        signer: reviewer, commitment: detail }, { ...original, method: "SubmitRevision", hash: String(2 * i + 2).repeat(64),
        signer: bundle.task.worker, commitment: revision.after });
    }
    const chain = reference(bundle);
    expect(verifyChainReference(bundle, chain).verified).toBe(true);
    for (const event of bundle.receipts.slice(-4)) {
      const receipts = bundle.receipts.filter(r => r !== event);
      expect(verifyChainReference({ ...bundle, receipts }, chain)).toMatchObject({
        verified: false, missingReceipts: [event.method],
      });
    }
  });
});
