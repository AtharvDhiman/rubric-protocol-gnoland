import { matchesRubric, type Stats, type Task, type TaskView } from "../circuit";
import { getStats, getTasks, scope } from "./chain";
import { indexTask, readEvidence, saveSnapshotProgress, snapshotProgress } from "./storage";

export function chainTaskCount(stats: Stats) {
  return stats.open + stats.submitted + stats.held + (stats.proposed ?? 0) + (stats.disputed ?? 0) + stats.settled + stats.refunded;
}

export async function projectTask(task: Task, key = scope()) {
  const rubric = await readEvidence<TaskView["rubric"]>(key, task.id, "rubric", task.rubricHash);
  await indexTask(key, task, matchesRubric(task, rubric) ? (rubric?.category ?? null) : null);
}

const warmByScope = new Map<string, { until: number; task: Promise<void> }>();
export async function warmTaskIndex() {
  const key = scope();
  const warm = warmByScope.get(key);
  if (!warm || warm.until < Date.now()) {
    const task = getTasks(0)
      .then((tasks) => Promise.all(tasks.map((task) => projectTask(task, key))))
      .then(() => undefined);
    warmByScope.set(key, { until: Date.now() + 18_000, task });
    try {
      await task;
    } catch (error) {
      if (warmByScope.get(key)?.task === task) warmByScope.delete(key);
      throw error;
    }
    return;
  }
  await warm.task;
}

// Walk oldest to newest in bounded pages. If the count changes during a page
// read, retry the same absolute position rather than skipping a shifted row.
export async function backfillTasks(maxPages = 4) {
  const key = scope();
  let done = await snapshotProgress(key);
  for (let page = 0; page < maxPages; page++) {
    const count = chainTaskCount(await getStats());
    if (done >= count) break;
    const take = Math.min(12, count - done);
    const entries = await getTasks(count - done - take);
    if (chainTaskCount(await getStats()) !== count) break;
    if (entries.length < take) throw new Error("Incomplete realm page.");
    await Promise.all(entries.slice(0, take).map((task) => projectTask(task, key)));
    done += take;
    await saveSnapshotProgress(key, done);
  }
  return done;
}
