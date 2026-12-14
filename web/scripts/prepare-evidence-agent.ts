import { open } from "node:fs/promises";
import { RubricClient } from "../lib/agent-sdk";
import { cliDeployment } from "./cli-deployment";

async function main() {
  const { version, args } = cliDeployment(process.argv.slice(2));
  const [mode, origin, id, filename] = args;
  if (args.length !== 4 || !["csv", "documentation", "json"].includes(mode) || !origin || !id || !filename)
    throw new Error("Usage: tsx scripts/prepare-evidence-agent.ts [--v24] <json|csv|documentation> <app-origin> <bounty-id> <evidence-file>");
  const file = await open(filename, "r");
  try {
    const { size } = await file.stat();
    if (!size || size > 64000) throw new Error("Evidence file exceeds the single-draft limit.");
    const data = Buffer.alloc(64001);
    const { bytesRead } = await file.read(data, 0, data.length);
    if (bytesRead > 64000) throw new Error("Evidence file changed while reading.");
    const source = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, bytesRead));
    const client = new RubricClient(origin, fetch, { version });
    const prepared = mode === "json" ? await client.prepareJsonTask(id, source)
      : mode === "csv" ? await client.prepareCsvTask(id, source)
        : await client.prepareDocumentationTask(id, source);
    process.stdout.write(JSON.stringify({ method: "SubmitWork", args: prepared.args, checks: prepared.checks, amount: 0 }, null, 2) + "\n");
  } finally {
    await file.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
