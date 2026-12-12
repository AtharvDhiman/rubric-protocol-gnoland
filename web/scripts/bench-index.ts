import { performance } from "node:perf_hooks";
import { indexTask, taskPage } from "../lib/server/storage";
import type { Task } from "../lib/circuit";

async function main() {
  // A synthetic memory database stays isolated from the real evidence store.
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  process.env.RUBRIC_DB_PATH = ":memory:";
  const actor = "g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm";
  const base: Task = {
    id: "",
    poster: actor,
    worker: "",
    signer: "",
    rubricHash: "a".repeat(64),
    submissionHash: "",
    holdHash: "",
    verdictHash: "",
    amount: 1000000,
    deadline: 2000000000,
    decidedAt: 0,
    confidence: 0,
    status: "OPEN",
    method: "",
  };
  for (const size of [10, 100, 1000, 10000]) {
    const scope = "synthetic-" + size;
    for (let i = 0; i < size; i++)
      await indexTask(scope, { ...base, id: i.toString(16).padStart(32, "0") }, i % 2 ? "Code" : "Content");
    const samples: number[] = [];
    for (let i = 0; i < 75; i++) {
      const started = performance.now();
      const result = await taskPage(scope, { status: "OPEN", category: "Code", limit: 12 });
      if (result.total !== size / 2) throw new Error("Indexed count differs from fixture.");
      samples.push(performance.now() - started);
    }
    samples.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        tasks: size,
        matching: size / 2,
        samples: samples.length,
        p50Ms: Number(samples[37].toFixed(3)),
        p95Ms: Number(samples[71].toFixed(3)),
      }),
    );
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
