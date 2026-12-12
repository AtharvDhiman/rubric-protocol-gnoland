import { awaitingRealmApproval, getSettings, network, scope } from "./chain";
import { indexBlocks } from "./receipts";
import { dueSubmissions, heartbeat } from "./storage";
import { verify } from "./verify";

export async function runMonitor() {
  if (network().chainId === "onyx-1" && (await awaitingRealmApproval().catch(() => false))) {
    return { results: [], indexed: false, awaitingApproval: true };
  }

  await getSettings();
  const results = [];
  for (const { task } of await dueSubmissions(scope(), 1)) {
    results.push({ id: task, result: await verify(task) });
  }
  const indexed = await indexBlocks().then(
    () => true,
    () => false,
  );
  await heartbeat(scope(), indexed, results[0]?.result);
  return { results, indexed };
}
