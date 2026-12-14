import { describe, expect, it } from "vitest";
import { hasOnyxArchive, matchOnyxRecords, onyxOperations, onyxProofs, onyxTxURL, proofPath } from "./onyx-proofs";
import { onyxV24FirstBlock, onyxV24Realm } from "./onyx-v24";
import { transfers } from "./proof";
import { onyxPayoutPath } from "./public-demo";

describe("public Onyx proof archive", () => {
  it("is confined to the deployment that serves both certificate routes", () => {
    const realm = onyxV24Realm.replace(/\/v24$/, "");
    expect(hasOnyxArchive({ chainId: "onyx-1", realm })).toBe(true);
    for (const chainId of ["dev", "gnoland-1"]) expect(hasOnyxArchive({ chainId, realm })).toBe(false);
    expect(hasOnyxArchive({ chainId: "onyx-1", realm: "gno.land/r/another" })).toBe(false);
  });

  it("preserves the original certificate and routes new settlements to V24", () => {
    expect(new Set(onyxProofs.map(p => p.id)).size).toBe(5);
    expect(onyxProofs.filter(p => p.version === "V1").map(proofPath)).toEqual([onyxPayoutPath]);
    expect(onyxOperations.find(r => r.method === "V24 realm upload")?.height).toBe(onyxV24FirstBlock);
    for (const p of onyxProofs) {
      expect(p.id).toMatch(/^[a-f0-9]{32}$/);
      if (p.version === "V24") expect(proofPath(p)).toBe("/v24/proof/" + p.id);
      expect(p.receipts.map(r => r.method)).toEqual([
        "Seal", "SubmitWork", ...(p.method === "human" ? ["RecordHold"] : []), "RecordVerdict",
      ]);
      let last = p.version === "V24" ? onyxV24FirstBlock : 0;
      for (const r of p.receipts) {
        expect(r.height).toBeGreaterThan(last);
        last = r.height;
      }
    }
  });

  it("keeps wallet funding separate from escrow and charges no fee on refunds", () => {
    const amounts = onyxProofs.map(task => transfers({ task, feeBps: task.feeBps }));
    expect(amounts.filter(a => a.payout)).toEqual(Array(4).fill({ payout: 98000, refund: 0, fee: 2000 }));
    expect(amounts.filter(a => a.refund)).toEqual([{ payout: 0, refund: 100000, fee: 0 }]);
  });

  it("pairs each held payout with its own temporary reviewer access", () => {
    const reviews = onyxProofs.filter(p => p.method === "human");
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
    expect(receipts).toHaveLength(17);
    expect(onyxOperations).toHaveLength(14);
    const all = [...receipts, ...onyxOperations];
    expect(new Set(all.map(r => r.hash)).size).toBe(all.length);
    for (const r of all) {
      expect(r.hash).toMatch(/^[a-f0-9]{64}$/);
      expect(onyxTxURL(r)).toBe("https://rpc.onyx.testnets.gno.land/tx?hash=0x" + r.hash);
      for (const query of [r.hash, "0x" + r.hash.toUpperCase(), Buffer.from(r.hash, "hex").toString("base64")]) {
        const result = matchOnyxRecords(query);
        expect(result.hash).toBe(r.hash);
        expect(result.proofs).toEqual(onyxProofs.filter(p => p.receipts.includes(r)));
        expect(result.operations).toEqual(onyxOperations.includes(r) ? [r] : []);
      }
    }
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
