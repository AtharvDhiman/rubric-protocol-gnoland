import { addressPattern, type Receipt, type Task } from "../circuit";
import { getQuorumVerifier, getTask, getVerifierQuorum, network, quorumVersion, scope } from "./chain";
import type { VerifierQuorum } from "../quorum";
import { dbRows, taskPage } from "./storage";
import {
  listVerifierJobs,
  listVerifierProfiles,
  recoverStaleVerifierJobs,
  type VerifierProfileRecord,
} from "./storage-ops";
import { warmTaskIndex } from "./task-index";

export type VerifierMetricsEntry = {
  wallet: string;
  profile: VerifierProfileRecord | null;
  onChain: {
    active: boolean;
    votes: number;
    approvals: number;
    decisive: number;
    lastVote: number;
  } | null;
  workloads: {
    pendingJobs: number;
    claimedJobs: number;
    completedAssessments: number;
  };
  reliability: {
    agreementRate: number | null;
    disagreementCount: number;
    meanResponseMs: number | null;
    responseSamples: number;
    challengesTotal: number;
    overturnedCount: number;
  };
  evidenceRefs: {
    bountyId: string;
    txHash: string;
    reportDigest: string;
    approved: boolean | null;
    confidence: number | null;
    time: number;
    taskStatus: string;
  }[];
};

export async function buildVerifierNetworkOverview(targetWallet?: string) {
  const key = scope();
  const net = network();
  const [version, profiles, jobs] = await Promise.all([
    quorumVersion(),
    listVerifierProfiles(key),
    recoverStaleVerifierJobs(key).then(() => listVerifierJobs(key, targetWallet)),
  ]);

  await warmTaskIndex().catch(() => undefined);
  const [quorumTasksPage, voteReceipts, submitReceipts] = await Promise.all([
    taskPage(key, { quorumOnly: true, limit: 60 }).catch(() => ({ tasks: [] as Task[] })),
    dbRows<Receipt & { report: string | null }>(
      `SELECT r.task, r.method, r.hash, r.height, r.time, r.signer, r.commitment, e.body AS report
       FROM revision_receipts r LEFT JOIN evidence e
       ON e.scope=r.scope AND e.task=r.task AND e.kind='verdict' AND e.hash=r.commitment
       WHERE r.scope=? AND r.method='CastVerifierVote' ORDER BY r.time DESC LIMIT 200`,
      key,
    ),
    dbRows<Receipt>(
      "SELECT task, method, hash, height, time, signer, commitment FROM receipts WHERE scope=? AND method='SubmitWork' ORDER BY height DESC LIMIT 200",
      key,
    ),
  ]);

  const tasksById = new Map(quorumTasksPage.tasks.map((t) => [t.id, t]));
  const submitTimeByTask = new Map(submitReceipts.map((r) => [r.task, Number(r.time)]));
  const profilesByWallet = new Map(profiles.map((p) => [p.wallet, p]));

  // Discover all verifier addresses from profiles, vote receipts, jobs, and active submitted quorums
  const wallets = new Set<string>(profiles.map((p) => p.wallet));
  for (const r of voteReceipts) if (addressPattern.test(r.signer)) wallets.add(r.signer);
  for (const j of jobs) if (addressPattern.test(j.verifier)) wallets.add(j.verifier);
  if (targetWallet && addressPattern.test(targetWallet)) wallets.add(targetWallet);

  const pendingAssignments: {
    taskId: string;
    submissionHash: string;
    rubricHash: string;
    members: string[];
    threshold: number;
    voteUntil: number;
    referable: boolean;
    votesCast: number;
    votes: VerifierQuorum["votes"];
  }[] = [];

  if (version) {
    const activeSubmitted = quorumTasksPage.tasks
      .filter((t) => t.status === "SUBMITTED" || t.status === "PROPOSED" || t.status === "DISPUTED")
      .slice(0, 20);
    const liveDetails = await Promise.all(
      activeSubmitted.map(async (t) => ({
        task: await getTask(t.id).catch(() => t),
        quorum: await getVerifierQuorum(t.id).catch(() => null),
      })),
    );
    for (const { task, quorum } of liveDetails) {
      if (!task || !quorum) continue;
      tasksById.set(task.id, task);
      for (const member of quorum.members) wallets.add(member);
      if (task.status === "SUBMITTED") {
        pendingAssignments.push({
          taskId: task.id,
          submissionHash: task.submissionHash,
          rubricHash: task.rubricHash,
          members: quorum.members,
          threshold: quorum.threshold,
          voteUntil: quorum.voteUntil,
          referable: quorum.referable,
          votesCast: quorum.votes.length,
          votes: quorum.votes,
        });
      }
    }
  }

  const targetList = targetWallet ? [targetWallet] : Array.from(wallets).slice(0, 30);
  const entries: VerifierMetricsEntry[] = await Promise.all(
    targetList.map(async (wallet) => {
      const onChain = version ? await getQuorumVerifier(wallet).catch(() => null) : null;
      const myVotes = voteReceipts.filter((r) => r.signer === wallet);
      const myJobs = jobs.filter((j) => j.verifier === wallet);

      let agreed = 0;
      let compared = 0;
      let disagreementCount = 0;
      let challengesTotal = 0;
      let overturnedCount = 0;
      const responseDurations: number[] = [];
      const evidenceRefs: VerifierMetricsEntry["evidenceRefs"] = [];

      for (const vote of myVotes.slice(0, 25)) {
        const task = tasksById.get(vote.task);
        const assessment = vote.report ? JSON.parse(vote.report) : null;
        const approved = typeof assessment?.approved === "boolean" ? assessment.approved : null;
        const confidence = typeof assessment?.confidence === "number" ? assessment.confidence : null;
        const submittedAt = submitTimeByTask.get(vote.task);
        if (submittedAt && Number(vote.time) >= submittedAt) {
          responseDurations.push(Number(vote.time) - submittedAt);
        }
        if (task && task.proposedHash && approved !== null) {
          compared++;
          if (approved === Boolean(task.proposedApproved)) agreed++;
          else disagreementCount++;
          if (task.disputeHash) {
            challengesTotal++;
            if (task.status === "SETTLED" || task.status === "REFUNDED") {
              const finalApproved = task.status === "SETTLED";
              if (finalApproved !== approved) overturnedCount++;
            }
          }
        }
        evidenceRefs.push({
          bountyId: vote.task,
          txHash: vote.hash,
          reportDigest: vote.commitment,
          approved,
          confidence,
          time: Number(vote.time),
          taskStatus: task?.status ?? "UNKNOWN",
        });
      }

      const pendingJobs = pendingAssignments.filter(
        (a) => a.members.includes(wallet) && !a.referable && !a.votes.some((v) => v.verifier === wallet),
      ).length;
      const claimedJobs = myJobs.filter((j) => j.status === "claimed").length;

      return {
        wallet,
        profile: profilesByWallet.get(wallet) ?? null,
        onChain,
        workloads: {
          pendingJobs,
          claimedJobs,
          completedAssessments: myVotes.length,
        },
        reliability: {
          agreementRate: compared > 0 ? Math.round((agreed * 100) / compared) : null,
          disagreementCount,
          meanResponseMs: responseDurations.length
            ? Math.round(responseDurations.reduce((a, b) => a + b, 0) / responseDurations.length)
            : null,
          responseSamples: responseDurations.length,
          challengesTotal,
          overturnedCount,
        },
        evidenceRefs: evidenceRefs.slice(0, 12),
      };
    }),
  );

  return {
    version,
    network: net,
    verifiers: entries,
    pendingAssignments,
    jobs,
  };
}
