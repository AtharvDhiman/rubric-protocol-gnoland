import * as z from "zod";
import { addressPattern, hashPattern, idPattern, parseSubmission } from "@/lib/circuit";
import { hashSubmissionHex } from "@/lib/hash";
import { readBoundedJson } from "@/lib/server/bounded-json";
import {
  chainTime, getMilestones, getPanel, getSettings, getTask, getWorkflow, isReviewer, network, scope, workflowVersion,
  getVerifierQuorum, quorumVersion,
} from "@/lib/server/chain";
import { mutationError, throttle } from "@/lib/server/request-policy";
import { readEvidence, saveEvidence } from "@/lib/server/storage";
import { capture } from "@/lib/server/receipts";
import { fundingError } from "@/lib/server/dashboard";
import { isMainnetScope } from "@/lib/server/realm-context";
import { mainnetWorkflowDetails } from "@/lib/server/mainnet-workflow";
import { manualFundingError } from "@/lib/mainnet-workflow";
import type { Workflow } from "@/lib/workflow";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

function evidenceReferences(workflow: Workflow) {
  return [
    ...workflow.applications.map(item => ({ hash: item.proposal, kind: "workflow" as const })),
    ...workflow.revisions.flatMap(item => [
      { hash: item.detail, kind: "workflow" as const },
      { hash: item.before, kind: "submission" as const },
      ...(item.after ? [{ hash: item.after, kind: "submission" as const }] : []),
    ]),
  ];
}

export async function GET(request: Request) {
  if (throttle(request, "workflow-query", 35)) return reply({ error: "Workflow queries are rate limited." }, 429);
  const query = new URL(request.url).searchParams;
  const id = query.get("id");
  const project = query.get("project");
  const viewer = query.get("viewer");
  const hash = query.get("evidence");
  if ((id && !idPattern.test(id)) || (project && !idPattern.test(project)) || (viewer && !addressPattern.test(viewer)) ||
    (hash && (!id || !hashPattern.test(hash))) || (id && project))
    return reply({ error: "Invalid workflow reference." }, 400);
  try {
    const version = await workflowVersion();
    const net = network();
    if (!version) return reply({ version, network: net });
    if (project) {
      const [milestones, config, now] = await Promise.all([getMilestones(project), getSettings(), chainTime()]);
      return milestones ? reply({ version, network: net, config,
        fundingError: isMainnetScope() ? manualFundingError(config) : await fundingError(config), now, project: milestones })
        : reply({ error: "Project not found." }, 404);
    }
    const [workflow, task, config, now, reviewer, quorumCapability] = await Promise.all([
      id ? getWorkflow(id) : null,
      id ? getTask(id) : null,
      getSettings(), chainTime(), viewer ? isReviewer(viewer) : false, quorumVersion(),
    ]);
    if (id && !task) return reply({ error: "Bounty not found." }, 404);
    if (id && hash) {
      const ref = workflow && evidenceReferences(workflow).find(item => item.hash === hash);
      if (!ref) return reply({ error: "Evidence is not committed by this workflow." }, 404);
      return reply({ content: await readEvidence(scope(), id, ref.kind, hash) });
    }
    const [panel, quorum, details, blocked] = await Promise.all([
      task?.panelSize && id ? getPanel(id) : null,
      task?.quorumThreshold && id ? getVerifierQuorum(id) : null,
      isMainnetScope() && task ? mainnetWorkflowDetails(task) : undefined,
      isMainnetScope() ? manualFundingError(config) : fundingError(config),
    ]);
    return reply({ version, network: net, workflow, task, config, fundingError: blocked,
      now, reviewer, panel, quorum, quorumCapability, ...(isMainnetScope() && { viewer, details }) });
  } catch {
    return reply({ error: "The workflow could not be read from the configured realm." }, 503);
  }
}

export async function POST(request: Request) {
  const invalid = mutationError(request);
  if (invalid) return reply({ error: "Use a same-site JSON request." }, invalid);
  if (throttle(request, "workflow-evidence", 12)) return reply({ error: "Evidence publishing is rate limited." }, 429);
  const body = await readBoundedJson(request, 60_000);
  if (!body.ok) return reply({ error: "Invalid evidence request." }, body.status);
  const input = z.strictObject({ id: z.string().regex(idPattern), content: z.string().max(16000),
    tx: z.string().regex(hashPattern).optional() }).safeParse(body.value);
  if (!input.success) return reply({ error: "Invalid evidence request." }, 400);
  if (network().chainId === "gnoland-1" && !isMainnetScope())
    return reply({ error: "Use the dedicated mainnet workflow route." }, 403);
  const { id } = input.data;
  const content = parseSubmission(input.data.content);
  if (!content) return reply({ error: "Provide evidence text." }, 400);
  const digest = hashSubmissionHex(content);
  try {
    if (!await workflowVersion()) return reply({ error: "Workflow capability is unavailable." }, 404);
    const workflow = await getWorkflow(id);
    const ref = workflow && evidenceReferences(workflow).find(item => item.hash === digest);
    if (!ref) return reply({ error: "Text does not match a committed workflow reference." }, 409);
    await saveEvidence(scope(), id, ref.kind, digest, content);
    if (workflow && input.data.tx) {
      const task = await getTask(id);
      if (task) await capture(task, input.data.tx, workflow);
    }
    return reply({ digest });
  } catch {
    return reply({ error: "Workflow evidence could not be saved." }, 503);
  }
}
