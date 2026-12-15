import { describe, expect, it } from "vitest";
import { archiveTransactions, hasOnyxArchive, matchOnyxRecords, onyxOperations, onyxProofs, onyxTxURL, proofPath } from "./onyx-proofs";
import { onyxV24FirstBlock, onyxV24Realm } from "./onyx-v24";
import { transfers } from "./proof";
import { onyxPayoutPath } from "./public-demo";

describe("public Onyx proof archive", () => {
  const originals = onyxProofs.filter(p => !p.workflow);
  it("is confined to the deployment that serves both certificate routes", () => {
    const realm = onyxV24Realm.replace(/\/v24$/, "");
    expect(hasOnyxArchive({ chainId: "onyx-1", realm })).toBe(true);
    for (const chainId of ["dev", "gnoland-1"]) expect(hasOnyxArchive({ chainId, realm })).toBe(false);
    expect(hasOnyxArchive({ chainId: "onyx-1", realm: "gno.land/r/another" })).toBe(false);
  });

  it("preserves the original certificate and routes new settlements to V24", () => {
    expect(new Set(onyxProofs.map(p => p.id)).size).toBe(onyxProofs.length);
    expect(onyxProofs.slice(0, 5)).toEqual(originals);
    expect(onyxProofs[0].id).toBe("c71da121c4964185aec5e8afa42cea84");
    expect(onyxProofs.filter(p => p.version === "V1").map(proofPath)).toEqual([onyxPayoutPath]);
    expect(onyxOperations.find(r => r.method === "V24 realm upload")?.height).toBe(onyxV24FirstBlock);
    for (const p of onyxProofs) {
      expect(p.id).toMatch(/^[a-f0-9]{32}$/);
      if (p.version === "V24") expect(proofPath(p)).toBe("/v24/proof/" + p.id);
      if (!p.workflow) expect(p.receipts.map(r => r.method)).toEqual([
        "Seal", "SubmitWork", ...(p.method === "human" ? ["RecordHold"] : []), "RecordVerdict",
      ]);
      expect(p.receipts[0].method).toBe("Seal");
      expect(p.receipts.at(-1)?.method).toBe(p.method === "cancel" ? "CancelBounty" : "RecordVerdict");
      expect(new Set(p.receipts.map(r => r.method + r.hash)).size).toBe(p.receipts.length);
      let last = p.version === "V24" ? onyxV24FirstBlock : 0;
      for (const r of archiveTransactions(p)) {
        expect(r.height).toBeGreaterThan(last);
        last = r.height;
      }
    }
  });

  it("keeps wallet funding separate from escrow and charges no fee on refunds", () => {
    const amounts = originals.map(task => transfers({ task, feeBps: task.feeBps }));
    expect(amounts.filter(a => a.payout)).toEqual(Array(4).fill({ payout: 98000, refund: 0, fee: 2000 }));
    expect(amounts.filter(a => a.refund)).toEqual([{ payout: 0, refund: 100000, fee: 0 }]);
  });

  it("pairs each held payout with its own temporary reviewer access", () => {
    const reviews = originals.filter(p => p.method === "human");
    expect(reviews).toHaveLength(2);
    const changes = onyxOperations.filter(r => r.method.startsWith("Reviewer access "));
    expect(changes).toHaveLength(reviews.length * 2);
    for (const review of reviews) {
      expect(review.reviewNote).toBeTruthy();
      const hold = review.receipts[2].height;
      const approval = review.receipts[3].height;
      const grant = changes.findLast(r => r.height < approval);
      const revoke = changes.find(r => r.height > approval);
      expect(grant?.method).toBe("Reviewer access granted");
      expect(grant?.height).toBeGreaterThan(hold);
      expect(revoke?.method).toBe("Reviewer access revoked");
    }
  });

  it("finds both milestones through one funding transaction or project, with distinct payouts", () => {
    const { proofs } = matchOnyxRecords("868dc0a4d0c83f84a9825e7563295427");
    expect(proofs.map(p => p.id)).toEqual(["711488dde877f374c25153cfd8847fed", "890410673833c35ecf8c85d3b2ac458c"]);
    expect(matchOnyxRecords(proofs[0].receipts[0].hash).proofs).toEqual(proofs);
    expect(proofs[0].receipts[0]).toEqual(proofs[1].receipts[0]);
    expect(proofs[0].receipts.at(-1)?.hash).not.toBe(proofs[1].receipts.at(-1)?.hash);
    for (const task of proofs) {
      expect(task.workflow?.route).toContain("Rule checks");
      expect(transfers({ task, feeBps: task.feeBps })).toEqual({ payout: 49000, refund: 0, fee: 1000 });
    }
  });

  it("includes both team acceptances and preserves the exact fee and recipients", () => {
    const [task] = matchOnyxRecords("a17bb7a16eea6dea8870aadbb9c7f2b6").proofs;
    expect(task.receipts.map(r => r.method)).toEqual(["Seal", "SetTeamAcceptance", "SetTeamAcceptance", "SubmitWork", "RecordVerdict"]);
    expect(task.workflow?.shares?.map(s => s.amount)).toEqual([58800, 39200]);
    expect(new Set(task.workflow?.shares?.map(s => s.wallet)).size).toBe(2);
    expect(transfers({ task, feeBps: task.feeBps })).toEqual({ payout: 98000, refund: 0, fee: 2000 });
  });

  it("keeps the initial assignment and pre-revision hold searchable after resubmission", () => {
    const [task] = matchOnyxRecords("ba0841a1d2fd5ed701a53226120c3a32d663b3886f3c19e3cfc6db108e9499e1").proofs;
    expect(task.id).toBe("11726d524ac1e87ee4584a82267c95e6");
    expect(task.receipts.map(r => r.method)).toEqual(["Seal", "ApplyForBounty", "AssignWorker", "AcceptAssignment",
      "SubmitWork", "RecordHold", "RequestRevision", "SubmitRevision", "RecordVerdict"]);
  });

  it("groups the decisive vote and proposal while preserving both events and the dispute", () => {
    const [task] = matchOnyxRecords("dce2aa4efa833602cbd9cdb59cca2d235ecfbd9a27d9f3a3e6cb63525e958ce1").proofs;
    expect(task.id).toBe("df41c76106b4f4d2e5a696b36e192240");
    expect(task.method).toBe("human");
    expect(archiveTransactions(task).map(r => r.method)).toEqual(["Seal", "SubmitWork", "CastVerifierVote",
      "CastVerifierVote + ProposeVerdict", "OpenDispute", "RecordVerdict"]);
    expect(task.receipts.map(r => r.method).slice(3, 5)).toEqual(["CastVerifierVote", "ProposeVerdict"]);
  });

  it("shows Gemini on the invitation after assignment and acceptance", () => {
    const [task] = matchOnyxRecords("d553e95870981208e5684278b81b21a1").proofs;
    expect(task.workflow?.route).toBe("Invitation · Gemini");
    expect(task.receipts.map(r => r.method)).toEqual(["Seal", "AssignWorker", "AcceptAssignment", "SubmitWork", "RecordVerdict"]);
  });

  it("labels panel cancellation as a full refund before submission, without any vote or verdict", () => {
    const [task] = matchOnyxRecords("440e6238deae3b9f48f7efb539bdd6da556ae7b228ec0a16a7cbcf61177f2bda").proofs;
    expect(task).toMatchObject({
      id: "413fe9e31c5d86d48aa48dce3219bf57", method: "cancel", status: "REFUNDED",
      workflow: { route: "Cancelled before submission" },
    });
    expect(task.receipts.map(r => r.method)).toEqual(["Seal", "CancelBounty"]);
    expect(task.reviewNote).toContain("No panel member voted");
    expect(transfers({ task, feeBps: task.feeBps })).toEqual({ payout: 0, refund: 50000, fee: 0 });
  });

  it("finds the screenshot hold and its settlement by either transaction", () => {
    for (const hash of [
      "391df4b642b4c6fc9a9894cbe39eab3b36e9def143fa567e0606e4be31aa89c5",
      "358abfaa08ea5fb7f174ac5ac1a35bdf5605ea3d5feabdcd2cdfbf1cbf95f3bf",
    ]) {
      const { proofs, operations } = matchOnyxRecords(hash);
      expect(proofs.map(proofPath)).toEqual(["/v24/proof/c71da121c4964185aec5e8afa42cea84"]);
      expect(proofs[0].reviewNote).toContain("SHA-256");
      expect(operations).toEqual([]);
    }
  });

  it("links all receipts to Onyx and finds each in hex, prefixed hex or base64", () => {
    const receipts = onyxProofs.flatMap(p => p.receipts);
    expect(originals.flatMap(p => p.receipts)).toHaveLength(17);
    expect(onyxOperations).toHaveLength(16);
    const all = [...receipts, ...onyxOperations];
    const transactions = [...onyxProofs.flatMap(archiveTransactions), ...onyxOperations];
    expect(new Set(transactions.map(r => r.hash)).size).toBe(transactions.length - 1);
    for (const r of all) {
      expect(r.hash).toMatch(/^[a-f0-9]{64}$/);
      expect(onyxTxURL(r)).toBe("https://rpc.onyx.testnets.gno.land/tx?hash=0x" + r.hash);
      for (const query of [r.hash, "0x" + r.hash.toUpperCase(), Buffer.from(r.hash, "hex").toString("base64")]) {
        const result = matchOnyxRecords(query);
        expect(result.hash).toBe(r.hash);
        expect(result.proofs).toEqual(onyxProofs.filter(p => p.receipts.some(row => row.hash === r.hash)));
        expect(result.operations).toEqual(onyxOperations.includes(r) ? [r] : []);
      }
    }
  });

  it("finds the new two-wallet payout separately from the creator's fee reserve", () => {
    const [paid] = matchOnyxRecords("2eae606376365dfd2aab14fb5716431b21aea9b58ac8bede98d4cf204b33dc2c").proofs;
    expect(proofPath(paid)).toBe("/v24/proof/a42395a0b7c94dcd8500fcd9613397c6");
    expect(paid.workflow?.route).toBe("Gemini");
    expect(paid.receipts.map(r => r.height)).toEqual([1869818, 1869832, 1869834]);
    expect(transfers({ task: paid, feeBps: paid.feeBps })).toEqual({ payout: 98000, fee: 2000, refund: 0 });
    expect(matchOnyxRecords("7da8dc93ac76831a41099a0ab965f224e70d3d2bf80cb9324a69708ddb49cd0a").proofs).toEqual([]);
  });

  it("does not mix featured records into unrelated wallet or hash searches", () => {
    expect(matchOnyxRecords("  ").proofs).toEqual(onyxProofs);
    for (const p of onyxProofs) {
      expect(matchOnyxRecords(p.id.toUpperCase()).proofs).toEqual([p]);
      expect(matchOnyxRecords(p.id).operations).toEqual([]);
    }
    for (const query of ["g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda", "a".repeat(64), "0x", "bad hash"]) {
      expect(matchOnyxRecords(query)).toMatchObject({ proofs: [], operations: [] });
    }
  });
});
