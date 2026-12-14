import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Receipt, Task } from "../lib/circuit";

async function main() {
  const tmpDb = join(tmpdir(), `rubric-bench-${Date.now()}.sqlite`);
  process.env.RUBRIC_DB_PATH = tmpDb;
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  process.env.VERCEL = "0";

  const { indexTask } = await import("../lib/server/storage");
  const { advancedAnalyticsSummary, graphSourceData } = await import("../lib/server/storage-ops");
  const { buildWalletGraph } = await import("../lib/fraud/graph");
  const { analyzeBehavioralAnomalies } = await import("../lib/fraud/anomalies");
  const { artifactManifest } = await import("../lib/artifact-data");

  try {
    const scope = `bench:${Date.now()}`;
    const wallets = Array.from({ length: 25 }, (_, i) => `g1benchwallet0000000000000000000000000${String(i).padStart(2, "0")}`);
    const syntheticTasks: Task[] = [];
    const syntheticReceipts: Receipt[] = [];

    const tInsert = performance.now();
    for (let i = 0; i < 120; i++) {
      const id = i.toString(16).padStart(32, "0");
      const poster = wallets[i % wallets.length];
      const worker = wallets[(i + 7) % wallets.length];
      const task: Task = {
        id,
        poster,
        worker,
        amount: 500_000 + (i % 5) * 100_000,
        deadline: 2_000_000,
        rubricHash: "1".repeat(64),
        submissionHash: "2".repeat(64),
        verdictHash: "3".repeat(64),
        status: i % 8 === 0 ? "REFUNDED" : "SETTLED",
        decidedAt: 1_750_000_000 + i * 60,
        signer: wallets[(i + 13) % wallets.length],
        method: "ai",
        confidence: 92,
      } as Task;
      syntheticTasks.push(task);
      await indexTask(scope, task, "Code");
      syntheticReceipts.push({
        task: id,
        method: "RecordVerdict",
        hash: "4".repeat(61) + String(i).padStart(3, "0"),
        height: 1000 + i,
        time: 1_750_000_000_000 + i * 1000,
        signer: task.signer,
        commitment: task.verdictHash,
      });
    }
    const insertMs = Math.round((performance.now() - tInsert) * 100) / 100;

    const tQuery = performance.now();
    await advancedAnalyticsSummary(scope, 0);
    await graphSourceData(scope, 240);
    const queryMs = Math.round((performance.now() - tQuery) * 100) / 100;

    const tGraph = performance.now();
    const graph = buildWalletGraph(syntheticTasks, syntheticReceipts, []);
    const anomalies = analyzeBehavioralAnomalies(syntheticTasks, syntheticReceipts, graph);
    const graphMs = Math.round((performance.now() - tGraph) * 100) / 100;

    // CSV & JSON parsing benchmark (2,000 rows max bound)
    const rows = Array.from({ length: 1500 }, (_, i) => `${i},${(i % 100) + 1},ok`).join("\n");
    const csvPayload = new TextEncoder().encode(`id,score,label\n${rows}`);
    const tCsv = performance.now();
    artifactManifest("bench.csv", csvPayload, "CSV aggregate: score mean >= 40");
    const csvMs = Math.round((performance.now() - tCsv) * 100) / 100;

    const mem = process.memoryUsage();
    console.log(
      JSON.stringify(
        {
          benchmarkEnvironment: "local-synthetic-sqlite-120-tasks",
          note: "Local benchmark using synthetic fixtures; not production telemetry.",
          timingsMs: {
            index120TasksMs: insertMs,
            analyticsAndGraphReadMs: queryMs,
            graphBuildAndAnomalyMs: graphMs,
            csv1500RowParseMs: csvMs,
          },
          counts: {
            nodes: graph.nodeCount,
            edges: graph.edgeCount,
            cycles: graph.cycles.length,
            observations: anomalies.length,
          },
          memoryMb: {
            rss: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
            heapUsed: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await rm(tmpDb, { force: true }).catch(() => undefined);
    await rm(tmpDb + "-wal", { force: true }).catch(() => undefined);
    await rm(tmpDb + "-shm", { force: true }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Benchmark failed.");
  process.exitCode = 1;
});
