import { readFile, stat } from "node:fs/promises";
import { AGENT_CAPABILITIES, type AgentCapability, runBoundedAgentPipeline } from "../lib/agents/pipeline";
import { RubricClient } from "../lib/agent-sdk";

function flag(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function main() {
  const mode = (flag("mode") ?? "json-schema") as AgentCapability;
  const origin = flag("origin");
  const bounty = flag("bounty");
  const filePath = flag("file");
  const wallet = flag("wallet") ?? "g1agentlocalpreview0000000000000000000000";

  if (!AGENT_CAPABILITIES.includes(mode) || !origin || !bounty || !filePath) {
    throw new Error(
      `Usage: tsx scripts/run-agent-pipeline.ts --mode=<${AGENT_CAPABILITIES.join("|")}> --origin=<url> --bounty=<task-id> --file=<path> [--wallet=<g1...>]`,
    );
  }

  const meta = await stat(filePath);
  if (!meta.isFile() || meta.size === 0 || meta.size > 64_000) {
    throw new Error("Supply a local evidence file between 1 byte and 64,000 bytes.");
  }
  const evidenceText = await readFile(filePath, "utf8");
  const client = new RubricClient(origin);
  const { task } = await client.status(bounty);
  if (!task?.rubric) throw new Error("Bounty rubric could not be fetched from origin.");

  const result = await runBoundedAgentPipeline("cli-preview", {
    taskId: bounty,
    rubric: task.rubric,
    evidenceText,
    agentWallet: wallet,
    capability: mode,
    persistExecutions: false,
  });

  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Agent pipeline CLI failed.");
  process.exitCode = 1;
});
