import { readFileSync } from "node:fs";
import { hashVerdictHex } from "./hash";
import { parseBundle } from "./proof";

export const wallets = ["a", "c", "d"].map(letter => "g1" + letter.repeat(38));
export function disputed() {
  const bundle = parseBundle(JSON.parse(readFileSync(new URL("../../docs/local-challenge-proof.json", import.meta.url), "utf8")))!;
  const { task, receipts } = bundle;
  receipts.pop();
  const dispute = receipts.at(-1)!;
  const commitUntil = Math.floor(dispute.time / 1000) + 43200;
  Object.assign(task, { status: "DISPUTED", method: "", decidedAt: 0, verdictHash: "", signer: "", confidence: 0, panelSize: 3 });
  bundle.evidence.verdict = null;
  bundle.observedAt = commitUntil - 500.25;
  bundle.panel = { status: task.status, quorum: 2, commitUntil, revealUntil: task.deadline + 604800,
    members: wallets.map((wallet, i) => ({ wallet, committed: i < 2, revealed: false })) };
  for (const [i, signer] of wallets.slice(0, 2).entries()) {
    receipts.push({ ...dispute, signer, method: "CommitPanelVote", hash: String(i).repeat(64),
      height: 59 + i, time: dispute.time + 3000 + i, commitment: String(i + 2).repeat(64) });
  }
  return bundle;
}

export function settled(approved = true) {
  const bundle = disputed();
  const { task, receipts } = bundle;
  const panel = bundle.panel!;
  panel.status = task.status = approved ? "SETTLED" : "REFUNDED";
  task.method = "panel";
  task.signer = wallets[1];
  task.decidedAt = bundle.observedAt = panel.commitUntil + 10;
  const votes = wallets.slice(0, 2).map((reviewer, i) => {
    const evidence = String(i + 4).repeat(64);
    panel.members[i].revealed = true;
    receipts.push({ task: task.id, signer: reviewer, method: "RevealPanelVote", hash: String(i + 6).repeat(64),
      height: 1000 + i, time: (panel.commitUntil + 10 * i) * 1000, commitment: evidence });
    return { reviewer, approved, evidence };
  });
  bundle.evidence.verdict = { approved, votes, quorum: 2, policy: "rubric-panel-v1",
    proposal: task.proposedHash, dispute: task.disputeHash };
  task.verdictHash = hashVerdictHex(bundle.evidence.verdict);
  receipts.push({ ...receipts.at(-1)!, signer: "", method: "RecordVerdict", commitment: task.verdictHash });
  return bundle;
}
