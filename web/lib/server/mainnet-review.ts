import type { Task } from "../circuit";
import { standardBounty } from "../mainnet-review";
import { mainnetNetwork } from "../realm-paths";
import { enablement } from "../mainnet-deployment.mjs";
import { chainHead, getBountyView } from "./chain";
import { isMainnetScope } from "./realm-context";

// Milestones have no parent identifier in the deployed JSON task shape.
// Read the realm's canonical detail page and bind it to this exact snapshot.
export async function standardMainnetTask(task: Task) {
  if (!isMainnetScope() || !standardBounty(task)) return false;
  const page = await getBountyView(task.id);
  if (!page.includes("# Bounty `" + task.id + "`") ||
      !page.includes("| State | " + task.status + " |") ||
      !page.includes("| Criteria commitment | `" + task.rubricHash + "` |") ||
      (task.submissionHash && !page.includes("| Submission commitment | `" + task.submissionHash + "` |")) ||
      (task.holdHash && !page.includes("| Hold commitment | `" + task.holdHash + "` |")))
    throw new Error("Refresh the mainnet bounty before continuing.");
  return !page.includes("| Project |");
}

export async function needsVerification(task: Task) {
  return task.status === "SUBMITTED" && !task.quorumThreshold &&
    (!isMainnetScope() || await standardMainnetTask(task));
}

export async function freshMainnetReview(task: Task) {
  const [standard, head] = await Promise.all([standardMainnetTask(task), chainHead()]);
  return standard && head.rpc === mainnetNetwork.rpc && head.height >= enablement.height &&
    Math.abs(Date.now() / 1000 - head.time) <= 120;
}
