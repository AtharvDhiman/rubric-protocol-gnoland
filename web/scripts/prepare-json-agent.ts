import { readFile, stat } from "node:fs/promises";
import { RubricClient } from "../lib/agent-sdk";
import { cliDeployment } from "./cli-deployment";

async function main() {
  const { version, args: positional } = cliDeployment(process.argv.slice(2));
  const [origin, bounty, file] = positional;
  if (positional.length !== 3 || !origin || !bounty || !file)
    throw new Error("Usage: tsx scripts/prepare-json-agent.ts [--v24] <app-origin> <bounty-id> <json-file>");
  const meta = await stat(file);
  if (!meta.isFile() || meta.size > 16000) throw new Error("Use a local JSON file of at most 16000 bytes.");
  const client = new RubricClient(origin, fetch, { version });
  const { args, checks } = await client.prepareJsonTask(bounty, await readFile(file, "utf8"));
  console.log(JSON.stringify({ method: "SubmitWork", args, amount: 0, checks, signed: false }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Agent preparation failed.");
  process.exitCode = 1;
});
