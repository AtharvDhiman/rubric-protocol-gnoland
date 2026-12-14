import { computeReputationV2 } from "../reputation";
import { chainHead, network, realmStatus, scope } from "./chain";
import { monitorState, reputation, taskPage, teamContributions } from "./storage";
import { listVerifierJobs } from "./storage-ops";

export async function getPassport(wallet: string) {
  if (await realmStatus() !== "active") return null;
  const namespace = scope();
  const [activity, records, team, verifierJobs, monitor, head] = await Promise.all([
    reputation(namespace, wallet),
    taskPage(namespace, { search: wallet, limit: 40 }),
    teamContributions(namespace, wallet),
    listVerifierJobs(namespace, wallet).catch(() => []),
    monitorState(namespace).catch(() => null),
    chainHead().catch(() => null),
  ]);

  const v2 = computeReputationV2({
    wallet,
    paid: activity.paid,
    counterparties: activity.counterparties,
    posted: activity.posted,
    expired: activity.expired,
    reviews: activity.reviews,
    skills: activity.skills,
    tasks: records.tasks.map((t) => ({
      id: t.id,
      status: t.status,
      amount: t.amount,
      poster: t.poster,
      worker: t.worker,
      signer: t.signer,
      disputed: Boolean(t.disputeHash),
      decidedAt: t.decidedAt,
    })),
    verifierJobs: verifierJobs.map((j) => ({
      task: j.task,
      status: j.status,
      responseTimeMs: j.claimed_at && j.updated_at >= j.claimed_at ? j.updated_at - j.claimed_at : null,
    })),
  });

  const indexedHeight = monitor?.height ?? null;
  const headHeight = head?.height ?? null;
  const lagBlocks = indexedHeight !== null && headHeight !== null ? Math.max(0, headHeight - indexedHeight) : null;

  const { chainId, realm } = network();
  return {
    version: 2 as const,
    wallet,
    chainId,
    realm,
    activity,
    team,
    reputationV2: v2,
    coverage: {
      indexedHeight,
      headHeight,
      lagBlocks,
      isComplete: lagBlocks !== null && lagBlocks <= 20,
    },
    recent: records.tasks.slice(0, 12).map((task) => ({
      id: task.id,
      status: task.status,
      amount: task.amount,
      role: task.poster === wallet ? "creator" : task.worker === wallet ? "worker" : "reviewer",
    })),
  };
}
