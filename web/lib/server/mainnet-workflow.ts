import { matchesRubric, matchesSubmission, parseRubric, parseSubmission, type Task } from "../circuit";
import { challengeHash, reviewHoldHash } from "../review";
import { quorumHoldReason } from "../quorum";
import { getBountyView, getMilestones, network, scope } from "./chain";
import { isMainnetScope } from "./realm-context";
import { readEvidence, receipts } from "./storage";

// Project membership is exposed by the deployed bounty view, not by task JSON.
// Match both reads before relying on a milestone's sequential release condition.
export async function mainnetWorkflowDetails(task: Task) {
  if (!isMainnetScope()) throw new Error("Mainnet scope required.");
  const key = scope();
  const [view, criteria, work, reason, dispute, history] = await Promise.all([
    getBountyView(task.id),
    readEvidence(key, task.id, "rubric", task.rubricHash),
    readEvidence(key, task.id, "submission", task.submissionHash),
    readEvidence<string>(key, task.id, "hold", task.holdHash),
    readEvidence<string>(key, task.id, "hold", task.disputeHash || ""),
    task.panelSize || task.holdHash ? receipts(key, task.id) : [],
  ]);
  if (!view.includes("# Bounty `" + task.id + "`") || !view.includes("| State | " + task.status + " |") ||
      !view.includes("| Criteria commitment | `" + task.rubricHash + "` |") ||
      task.submissionHash && !view.includes("| Submission commitment | `" + task.submissionHash + "` |"))
    throw new Error("Bounty changed between reads.");
  const projectId = /\| Project \| \[([a-f0-9]{32})\]/.exec(view)?.[1];
  if (!projectId && view.includes("| Project |")) throw new Error("Unknown parent project.");
  let unlocked = true;
  if (projectId) {
    const project = await getMilestones(projectId);
    const index = project?.milestones.findIndex(row => row.id === task.id && row.rubricHash === task.rubricHash &&
      row.amount === task.amount && row.status === task.status && row.poster === task.poster) ?? -1;
    if (!project || index < 0) throw new Error("Milestone unavailable.");
    unlocked = !project.sequential || index === 0 || project.milestones[index - 1].status === "SETTLED";
  }
  const rubric = parseRubric(criteria);
  const submission = parseSubmission(work);
  const net = network();
  return {
    projectId, unlocked,
    rubric: matchesRubric(task, rubric) ? rubric : null,
    submission: matchesSubmission(task, submission) ? submission : null,
    hold: reason && reviewHoldHash(reason) === task.holdHash ? reason :
      task.quorumThreshold && reviewHoldHash(quorumHoldReason) === task.holdHash ? quorumHoldReason : null,
    dispute: dispute && task.proposedHash &&
      challengeHash(net.chainId, net.realm, task.id, task.proposedHash, dispute) === task.disputeHash ? dispute : null,
    commits: history.filter(row => row.method === "CommitPanelVote").map(row => ({
      wallet: row.signer, digest: row.commitment,
    })),
  };
}
