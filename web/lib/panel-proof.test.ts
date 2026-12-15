import { disputed, settled, wallets } from "./panel-proof.fixture";
import { describe, expect, it } from "vitest";
import { hashVerdictHex } from "./hash";
import { configSchema, legacyPanelCommitSeconds, testPanelCommitSeconds } from "./circuit";
import { verifyPanelEvidence } from "./panel-proof";
import { onyxV24Realm } from "./onyx-v24";
import { challengeHash } from "./review";
import { parseBundle, verifyChainReference, type ProofBundle } from "./proof";

function reference({ task, network, feeBps, panel, receipts }: ProofBundle) {
  return structuredClone({ ...network, task, feeBps, panel, block: 1200, receipts: receipts.map(r =>
    r.method === "RecordVerdict" ? { ...r, transfersMatch: true } : r) });
}

describe("reviewer panel certificates", () => {
  it("accepts five-minute test panels only with the same contract terms and cutoff", () => {
    const bundle = disputed();
    const panel = bundle.panel!;
    panel.commitSeconds = testPanelCommitSeconds;
    panel.commitUntil = Math.floor(bundle.receipts[3].time / 1000) + 300;
    bundle.observedAt = panel.commitUntil - 250;
    const chain = reference(bundle);
    expect(verifyChainReference(bundle, chain).verified).toBe(true);
    expect(verifyChainReference({ ...bundle, panel: { ...panel, commitSeconds: undefined } }, chain).verified).toBe(false);
    expect(verifyPanelEvidence({ ...bundle, panel: { ...panel, commitUntil: panel.commitUntil - 1 } })).toBe(false);
    expect(verifyPanelEvidence({ ...bundle, panel: { ...panel, commitUntil: panel.commitUntil + 1 } })).toBe(false);
    expect(verifyPanelEvidence({ ...bundle, panel: { ...panel, commitSeconds: undefined } })).toBe(false);
    for (const bad of [0, 299, 301, "300", null]) {
      expect(parseBundle({ ...bundle, panel: { ...panel, commitSeconds: bad } })).toBeNull();
      expect(configSchema.shape.panelCommitSeconds.safeParse(bad).success).toBe(false);
    }
    expect(configSchema.shape.panelCommitSeconds.parse(300)).toBe(testPanelCommitSeconds);
    expect(configSchema.shape.panelCommitSeconds.parse(43200)).toBe(legacyPanelCommitSeconds);
  });

  it("rejects a shortened cutoff on V1, V24 and real-value networks", () => {
    const bundle = disputed();
    bundle.panel!.commitSeconds = 300;
    bundle.panel!.commitUntil = Math.floor(bundle.receipts[3].time / 1000) + 300;
    bundle.network.chainId = "onyx-1";
    for (const path of [onyxV24Realm, onyxV24Realm.slice(0, -4)]) {
      bundle.network.realm = path;
      expect(verifyPanelEvidence(bundle)).toBe(false);
    }
    bundle.network.realm = onyxV24Realm.replace(/v24$/, "v25");
    expect(verifyPanelEvidence(bundle)).toBe(true);
    bundle.network.chainId = "gnoland-1";
    expect(verifyPanelEvidence(bundle)).toBe(false);
  });

  it("checks the real phase boundaries without trusting the export time or treating a commit as payment", () => {
    const bundle = disputed();
    const chain = reference(bundle);
    const parsed = parseBundle({ ...bundle, observedAt: bundle.observedAt! + 99999 })!;
    expect(parsed.panel).toEqual(bundle.panel);
    expect(verifyChainReference(parsed, chain)).toMatchObject({ verified: true, transfersMatch: undefined });
    expect(verifyChainReference({ ...bundle, panel: undefined }, chain).verified).toBe(false);
    expect(verifyChainReference(bundle, { ...chain, panel: undefined }).verified).toBe(false);
    bundle.panel!.members[1].revealed = true;
    expect(verifyChainReference(bundle, chain)).toMatchObject({ verified: false, invalidPanel: true });
  });

  it.each([true, false])("binds the decisive reveal and settlement to one transaction, approved=%s", approved => {
    const bundle = settled(approved);
    const chain = reference(bundle);
    expect(verifyChainReference({ ...bundle, receipts: [...bundle.receipts].reverse() }, chain))
      .toMatchObject({ verified: true, invalidPanel: false, transfersMatch: true });
    for (const event of bundle.receipts.slice(4)) {
      expect(verifyChainReference({ ...bundle, receipts: bundle.receipts.filter(r => r !== event) }, chain))
        .toMatchObject({ verified: false, missingReceipts: [event.method] });
      expect(verifyChainReference({ ...bundle, receipts: [...bundle.receipts, event] }, chain).verified).toBe(false);
    }
    bundle.receipts.at(-1)!.hash = "b".repeat(64);
    expect(verifyPanelEvidence(bundle)).toBe(false);
  });

  it.each(["v24", "v25"])("requires bank transfers in the deciding Onyx %s panel transaction", version => {
    const bundle = settled();
    bundle.network.chainId = "onyx-1";
    bundle.network.realm = onyxV24Realm.replace(/v24$/, version);
    const { task, receipts } = bundle;
    if (version === "v25") {
      bundle.panel!.commitSeconds = 300;
      bundle.panel!.commitUntil = Math.floor(receipts[3].time / 1000) + 300;
      task.decidedAt = bundle.observedAt = bundle.panel!.commitUntil + 10;
      receipts[6].time = bundle.panel!.commitUntil * 1000;
      receipts[7].time = receipts[8].time = task.decidedAt * 1000;
    }
    task.disputeHash = receipts[3].commitment = challengeHash("onyx-1", bundle.network.realm, task.id,
      task.proposedHash!, String(bundle.evidence.dispute));
    const verdict = bundle.evidence.verdict as { dispute: string };
    verdict.dispute = task.disputeHash;
    task.verdictHash = receipts.at(-1)!.commitment = hashVerdictHex(verdict);
    const chain = reference(bundle);
    expect(verifyChainReference(bundle, chain)).toMatchObject({ transfersMatch: true, verified: true });
    expect(verifyChainReference(bundle, { ...chain, receipts })).toMatchObject({ transfersMatch: false, verified: false });
    const unrelated = { ...receipts.at(-1)!, hash: "e".repeat(64), transfersMatch: true };
    expect(verifyChainReference(bundle, { ...chain, receipts: [...receipts, unrelated] }))
      .toMatchObject({ transfersMatch: false, verified: false });
  });

  it("rejects mislabeled events, invalid quorum, duplicate votes and receipts outside their window", () => {
    const bad: Array<(b: ProofBundle) => void> = [
      b => { b.panel!.quorum = 4; },
      b => { b.panel!.members[2].wallet = wallets[0]; },
      b => { b.panel!.commitUntil++; },
      b => { b.receipts[4].signer = wallets[1]; },
      b => { b.receipts[5].time = b.panel!.commitUntil * 1000; },
      b => { b.receipts[6].time--; },
      b => { b.receipts[6].time = b.panel!.revealUntil * 1000; },
      b => { b.receipts[6].commitment = "a".repeat(64); },
      b => { b.task.signer = wallets[0]; },
      b => { b.receipts[6].signer = wallets[2]; },
    ];
    for (const edit of bad) {
      const bundle = settled();
      edit(bundle);
      expect(verifyPanelEvidence(bundle)).toBe(false);
    }
  });

  it("does not count one reviewer twice even in a self-consistent transcript digest", () => {
    const bundle = settled();
    const verdict = bundle.evidence.verdict as { votes: unknown[] };
    verdict.votes[1] = verdict.votes[0];
    bundle.receipts.at(-1)!.commitment = bundle.task.verdictHash = hashVerdictHex(verdict);
    expect(verifyChainReference(bundle, reference(bundle))).toMatchObject({ invalidPanel: true, verified: false });
  });

  it("keeps a legacy undisputed cancellation verifiable against a fresh unvoted panel", () => {
    const bundle = disputed();
    Object.assign(bundle.task, { status: "REFUNDED", method: "cancel", submissionHash: "", proposedHash: "", disputeHash: "" });
    Object.assign(bundle.evidence, { submission: null, proposal: null, dispute: null });
    bundle.receipts = [bundle.receipts[0], { ...bundle.receipts[1], method: "CancelBounty", commitment: "" }];
    Object.assign(bundle.panel!, { status: "REFUNDED", commitUntil: 0 });
    bundle.panel!.members.forEach(m => { m.committed = false; });
    const chain = reference(bundle);
    expect(verifyChainReference({ ...bundle, panel: undefined }, chain).verified).toBe(true);
    chain.panel!.commitSeconds = 300;
    expect(verifyChainReference({ ...bundle, panel: undefined }, chain).verified).toBe(false);
  });
});
