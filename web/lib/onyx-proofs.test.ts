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
    expect(new Set(onyxProofs.map(p => p.id)).size).toBe(4);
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
    expect(amounts.filter(a => a.payout)).toEqual(Array(3).fill({ payout: 98000, refund: 0, fee: 2000 }));
    expect(amounts.filter(a => a.refund)).toEqual([{ payout: 0, refund: 100000, fee: 0 }]);
    const approval = onyxProofs.find(p => p.method === "human")!.receipts.at(-1)!;
    expect(onyxOperations.find(r => r.method === "Reviewer access granted")!.height).toBeLessThan(approval.height);
    expect(onyxOperations.find(r => r.method === "Reviewer access revoked")!.height).toBeGreaterThan(approval.height);
  });

  it("links all receipts to Onyx and finds each in hex, prefixed hex or base64", () => {
    const receipts = onyxProofs.flatMap(p => p.receipts);
    expect(receipts).toHaveLength(13);
    expect(onyxOperations).toHaveLength(9);
    const all = [...receipts, ...onyxOperations];
    expect(new Set(all.map(r => r.hash)).size).toBe(22);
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
