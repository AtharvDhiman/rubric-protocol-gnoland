import {
  addressPattern, hashPattern, idPattern, mainnetBountyCap, matchesRubric, matchesSubmission,
  type RealmConfig, type Receipt, type Task, type TaskView,
} from "./circuit";
import { creator } from "./mainnet-deployment.mjs";
import { reviewHoldHash, REVIEW_CONFIDENCE } from "./review";

export function standardBounty(task: Task) {
  return !task.challenge && !task.quorumThreshold && !task.panelSize && !task.participation &&
    task.revisionLimit === undefined && !task.teamShares;
}

export function validReviewArgs(args: readonly string[]) {
  return args.length === 5 && idPattern.test(args[0]) && hashPattern.test(args[1]) &&
    hashPattern.test(args[2]) && ["true", "false"].includes(args[3]) && args[4] === String(REVIEW_CONFIDENCE);
}

export function reviewAction(method: string, args: readonly string[]) {
  return { method, id: args[0], ...(method === "RecordVerdict" ? { submission: args[1] } : {}) };
}

type ReviewContext = {
  config: RealmConfig | null;
  serverTime: number;
  reviewer?: boolean;
  receipts?: Receipt[];
};

// The realm omits the auto-holder from task JSON. Check the matching indexed
// hold as well as today's verifier, so rotating the verifier cannot let the
// wallet that referred the work resolve its own referral.
export function mainnetReviewError(task: TaskView, signer: string, state: ReviewContext) {
  const { config, serverTime } = state;
  if (!config || config.admin !== creator || config.feeRecipient !== creator || config.feeBps !== 200 ||
      config.grace !== 604800 || config.maxBounty > mainnetBountyCap ||
      !Number.isFinite(serverTime)) return "Refresh and check the mainnet settlement terms.";
  if (!standardBounty(task) || task.status !== "HELD" || !task.worker || task.poster === task.worker ||
      task.amount > mainnetBountyCap || task.verdictHash || task.signer || task.method || task.decidedAt ||
      task.confidence || task.proposedHash || task.proposedSigner || task.disputeHash || task.challenger)
    return "Only held standard bounties can be resolved here.";
  if (serverTime >= task.deadline + config.grace) return "The independent review window has closed.";
  if (!signer) return "Connect an independent mainnet reviewer in Adena to review this work.";
  if (!state.reviewer || !addressPattern.test(signer))
    return "Switch to a wallet with on-chain reviewer permission in Adena.";
  const hold = state.receipts?.find(row => row.task === task.id && row.method === "RecordHold" &&
    row.commitment === task.holdHash && addressPattern.test(row.signer));
  if (!hold) return "Waiting for the matching hold receipt to verify the referring wallet.";
  if ([config.admin, config.verifier, config.feeRecipient, task.poster, task.worker, hold.signer].includes(signer))
    return "This wallet has a conflict of interest. Use an independent reviewer.";
  if (!task.rubric || !task.submission || !task.hold || !matchesRubric(task, task.rubric) ||
      !matchesSubmission(task, task.submission) || reviewHoldHash(task.hold) !== task.holdHash)
    return "Restore the matching criteria, submission and hold reason before signing.";
}
