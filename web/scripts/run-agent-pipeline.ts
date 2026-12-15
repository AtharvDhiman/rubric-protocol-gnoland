import { readFile, stat } from "node:fs/promises";
import { AGENT_CAPABILITIES, type AgentCapability, runBoundedAgentPipeline } from "../lib/agents/pipeline";
import { matchesRubric, parseRubric } from "../lib/circuit";
import { RubricClient } from "../lib/agent-sdk";
import { cliDeployment } from "./cli-deployment";

function flag(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function main() {
  const { version } = cliDeployment(process.argv.slice(2));
  const mode = (flag("mode") ?? "json-schema") as AgentCapability;
  const origin = flag("origin");
  const bounty = flag("bounty");
  const filePath = flag("file");
  const wallet = flag("wallet") ?? "";

  if (!AGENT_CAPABILITIES.includes(mode) || !origin || !bounty || !filePath) {
    throw new Error(
      `Usage: tsx scripts/run-agent-pipeline.ts [--v24|--v25] --mode=<${AGENT_CAPABILITIES.join("|")}> --origin=<url> --bounty=<task-id> --file=<path> [--wallet=<g1...>]`,
    );
  }

  const meta = await stat(filePath);
  if (!meta.isFile() || meta.size === 0 || meta.size > 64_000) {
    throw new Error("Supply a local evidence file between 1 byte and 64,000 bytes.");
  }
  const evidenceText = await readFile(filePath, "utf8");
  const client = new RubricClient(origin, fetch, { version });
  const { task, ready } = await client.status(bounty);
  const rubric = parseRubric(task?.rubric);
  if (!ready || task?.id !== bounty || task.status !== "OPEN" || !rubric || !matchesRubric(task, rubric))
    throw new Error("The requested open bounty and matching rubric are unavailable.");

  const result = await runBoundedAgentPipeline("cli-preview", {
    taskId: bounty,
    rubric,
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
