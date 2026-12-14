import { network, realmStatus, scope } from "./chain";
import { reputation, taskPage, teamContributions } from "./storage";

export async function getPassport(wallet: string) {
  if (await realmStatus() !== "active") return null;
  const namespace = scope();
  const [activity, records, team] = await Promise.all([
    reputation(namespace, wallet),
    taskPage(namespace, { search: wallet, limit: 12 }),
    teamContributions(namespace, wallet),
  ]);
  const { chainId, realm } = network();
  return {
    version: 1 as const, wallet, chainId, realm, activity, team,
    recent: records.tasks.map(task => ({
      id: task.id, status: task.status, amount: task.amount,
      role: task.poster === wallet ? "creator" : task.worker === wallet ? "worker" : "reviewer",
    })),
  };
}
