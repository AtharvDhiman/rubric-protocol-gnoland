import { testPanelCommitSeconds } from "./circuit";
import { verifyPanelEvidence } from "./panel-proof";
import { onyxV25Realm, parseBundle, verifyBundle } from "./proof";

export const onyxV25PanelId = "b72bec1d95ccd352981d48041568cbb5";

export function panelArchive(value: unknown) {
  const bundle = parseBundle(value);
  if (!bundle || bundle.network.chainId !== "onyx-1" || bundle.network.realm !== onyxV25Realm ||
      bundle.task.id !== onyxV25PanelId ||
      bundle.task.status !== "SETTLED" || bundle.task.method !== "panel" ||
      bundle.panel?.commitSeconds !== testPanelCommitSeconds || !verifyPanelEvidence(bundle) ||
      verifyBundle(bundle).some(row => row.status === "missing" || row.status === "mismatch")) return null;
  const { receipts, task } = bundle;
  const dispute = receipts.find(row => row.method === "OpenDispute");
  const payout = bundle.receipts.find(row => row.method === "RecordVerdict");
  if (!dispute || !payout || payout.time < bundle.panel.commitUntil * 1000 ||
      receipts.some(row => row.task !== task.id || !Number.isFinite(new Date(row.time).getTime())) ||
      !receipts.some(row => row.method === "Seal" && row.commitment === task.rubricHash) ||
      !receipts.some(row => row.method === "SubmitWork" && row.commitment === task.submissionHash) ||
      !receipts.some(row => row.method === "ProposeVerdict" && row.commitment === task.proposedHash)) return null;
  return { bundle, dispute, payout, opensAt: bundle.panel.commitUntil * 1000 };
}
