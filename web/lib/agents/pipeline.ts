import { idPattern, parseSubmission } from "../circuit";
import { randomUUID } from "node:crypto";
import type { Rubric } from "../hash";
import { hashSubmissionHex } from "../hash";
import { analyzeRequirements } from "../requirement-analysis";
import {
  buildArtifactManifest,
  checkCsvCriterion,
  csvStats,
  parseCsv,
  type Manifest,
} from "../artifact-data";
import { checkJsonCriterion } from "../v2-evidence";
import { githubCriteria } from "../server/github-evidence";
import { publicSourceDigest, publicStateValue, livePackage } from "../server/gno-evidence";
import { dbRun } from "../server/storage";
import { recordAgentExecution } from "../server/storage-ops";

export const AGENT_CAPABILITIES = [
  "data-analysis",
  "csv-validation",
  "json-schema",
  "documentation",
  "public-github",
  "gno-evidence",
] as const;

export type AgentCapability = (typeof AGENT_CAPABILITIES)[number];

export type AgentStepResult = {
  agent: string;
  step: "collect" | "analyze" | "validate" | "prepare";
  status: "success" | "failed" | "skipped";
  durationMs: number;
  detail: string;
  findings?: unknown;
};

export type PipelineOutput = {
  pipelineId: string;
  taskId: string;
  capability: AgentCapability;
  matchedCapabilities: AgentCapability[];
  manifest: Manifest;
  steps: AgentStepResult[];
  clauseChecks: { index: number; clause: string; status: "pass" | "fail" | "uncertain"; reason: string }[];
  readyToSubmit: boolean;
  unsignedTx: {
    method: "SubmitWork";
    args: [string, string];
    amount: 0;
    signed: false;
    walletApprovalRequired: true;
  };
};

/** Inspect sealed rubric clauses and bounty category to identify compatible reference agent capabilities. */
export function matchBountyToCapabilities(clauses: string[], category = ""): AgentCapability[] {
  const matched = new Set<AgentCapability>();
  const analyzed = analyzeRequirements(clauses);
  for (const row of analyzed) {
    if (row.adapter === "csv") {
      matched.add("csv-validation");
      matched.add("data-analysis");
    } else if (row.adapter === "json") {
      matched.add("json-schema");
      matched.add("data-analysis");
    } else if (row.adapter === "github") {
      matched.add("public-github");
    } else if (row.adapter === "gno") {
      matched.add("gno-evidence");
    } else if (row.adapter === "literal" || row.adapter === "semantic") {
      matched.add("documentation");
    }
  }
  const cat = category.toLowerCase();
  if (cat === "code") matched.add("public-github");
  if (cat === "content") matched.add("documentation");
  if (cat === "labeling") matched.add("csv-validation");
  if (cat === "verification") matched.add("gno-evidence");
  return Array.from(matched);
}

/** Run one bounded deterministic reference agent against approved evidence text without code execution. */
export async function runReferenceAgent(
  capability: AgentCapability,
  evidenceText: string,
  clauses: string[],
): Promise<{ status: "success" | "failed"; detail: string; findings: unknown }> {
  const trimmed = evidenceText.trim();
  if (!trimmed) return { status: "failed", detail: "Evidence payload is empty.", findings: null };

  if (capability === "csv-validation" || capability === "data-analysis") {
    try {
      const parsed = parseCsv(trimmed);
      const stats = csvStats(parsed);
      return {
        status: "success",
        detail: `${capability} parsed ${parsed.rows.length} rows across ${parsed.header.length} columns.`,
        findings: stats,
      };
    } catch {
      if (capability === "data-analysis") {
        // Fallback: inspect JSON numeric arrays/metrics safely without executing expressions
        try {
          const obj: unknown = JSON.parse(trimmed);
          const keys = obj && typeof obj === "object" && !Array.isArray(obj) ? Object.keys(obj) : [];
          return {
            status: "success",
            detail: `Data analysis inspected JSON payload (${keys.length} top-level fields).`,
            findings: { topKeys: keys.slice(0, 12) },
          };
        } catch {
          return { status: "failed", detail: "Input is neither valid CSV nor structured JSON.", findings: null };
        }
      }
      return { status: "failed", detail: "Evidence failed strict RFC-4180 CSV validation.", findings: null };
    }
  }

  if (capability === "json-schema") {
    try {
      const obj: unknown = JSON.parse(trimmed);
      const rootType = obj === null ? "null" : Array.isArray(obj) ? "array" : typeof obj;
      const keys = obj && typeof obj === "object" && !Array.isArray(obj) ? Object.keys(obj).slice(0, 20) : [];
      return {
        status: "success",
        detail: `Valid JSON (${rootType}) inspected (${keys.length} keys).`,
        findings: { rootType, keys },
      };
    } catch {
      return { status: "failed", detail: "Evidence is not well-formed JSON.", findings: null };
    }
  }

  if (capability === "documentation") {
    const lines = trimmed.split(/\r?\n/);
    const headings = lines.filter((l) => /^#{1,6}\s+\S/.test(l)).map((l) => l.trim().slice(0, 80));
    const words = trimmed.split(/\s+/).filter(Boolean).length;
    const codeBlocks = Math.floor((trimmed.match(/```/g) ?? []).length / 2);
    return {
      status: words >= 5 ? "success" : "failed",
      detail: `Documentation check: ${words} words, ${headings.length} headings, ${codeBlocks} fenced blocks.`,
      findings: { words, headingCount: headings.length, headings: headings.slice(0, 8), codeBlocks },
    };
  }

  if (capability === "public-github") {
    const rulings = await githubCriteria(clauses, trimmed);
    const items = Array.from(rulings.entries()).map(([index, r]) => ({ index, status: r.status, reason: r.reason }));
    return {
      status: items.length ? "success" : "failed",
      detail: items.length
        ? `Public GitHub agent inspected ${items.length} repository criteria.`
        : "No sealed public GitHub rules matched the evidence.",
      findings: items,
    };
  }

  // gno-evidence
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim());
  const pkgLine = lines.find((l) => l.startsWith("Gno package: "))?.slice(13)?.trim();
  if (!pkgLine) {
    return { status: "failed", detail: "No 'Gno package: ...' evidence line supplied.", findings: null };
  }
  try {
    const pkgInfo = await livePackage(pkgLine);
    const stateCheck = await publicStateValue(pkgLine, "config", "version").catch(() => undefined);
    const srcDigest = await publicSourceDigest(pkgLine, "gnomod.toml").catch(() => undefined);
    return {
      status: pkgInfo.status === "live" ? "success" : "failed",
      detail: `Gno package ${pkgLine} status: ${pkgInfo.status}.`,
      findings: { package: pkgLine, pkgInfo, stateVersion: stateCheck ?? null, gnomodSha256: srcDigest ?? null },
    };
  } catch {
    return { status: "failed", detail: "Gno RPC inspection failed.", findings: null };
  }
}

/**
 * Execute the 4-stage bounded multi-agent pipeline (collect -> analyze -> validate -> prepare unsigned tx).
 * Never executes arbitrary submitted code and never signs transactions autonomously.
 */
export async function runBoundedAgentPipeline(
  scope: string,
  params: {
    taskId: string;
    rubric: Rubric;
    evidenceText: string;
    agentWallet: string;
    capability: AgentCapability;
    jobId?: string | null;
    persistExecutions?: boolean;
  },
): Promise<PipelineOutput> {
  const pipelineId = randomUUID().replaceAll("-", "").slice(0, 16);
  const { taskId, rubric, agentWallet, capability, jobId, persistExecutions = true } = params;
  const evidenceText = parseSubmission(params.evidenceText);
  if (!idPattern.test(taskId) || !evidenceText) throw new Error("Use a valid bounty ID and 1–16,000 characters of work.");
  const matchedCapabilities = matchBountyToCapabilities(rubric.clauses, rubric.category);
  const steps: AgentStepResult[] = [];
  const submissionHash = hashSubmissionHex(evidenceText);

  // Stage 1: Evidence Collection & Hashing
  const t0 = Date.now();
  const bytes = new TextEncoder().encode(evidenceText);
  const extHint = capability === "csv-validation" ? "evidence.csv" : capability === "json-schema" ? "evidence.json" : "evidence.txt";
  const manifest = buildArtifactManifest(extHint, bytes);
  manifest.privacy = capability === "public-github" || capability === "gno-evidence" ? "public" : "private";
  manifest.limitations.push("Prepared by bounded multi-agent pipeline; requires explicit wallet approval to submit.");
  const collectStep: AgentStepResult = {
    agent: "evidence-collection-agent",
    step: "collect",
    status: "success",
    durationMs: Date.now() - t0,
    detail: `Normalized ${bytes.byteLength} UTF-8 bytes (${manifest.sha256.slice(0, 12)}...).`,
    findings: { sha256: manifest.sha256, bytes: bytes.byteLength },
  };
  steps.push(collectStep);

  // Stage 2: Specialist Analysis Agent
  const t1 = Date.now();
  const analysis = await runReferenceAgent(capability, evidenceText, rubric.clauses);
  const analyzeStep: AgentStepResult = {
    agent: `${capability}-agent`,
    step: "analyze",
    status: analysis.status,
    durationMs: Date.now() - t1,
    detail: analysis.detail,
    findings: analysis.findings,
  };
  steps.push(analyzeStep);

  // Stage 3: Independent Validation Agent against all sealed rubric clauses
  const t2 = Date.now();
  const githubMap = rubric.clauses.some((c) => c.startsWith("GitHub "))
    ? await githubCriteria(rubric.clauses, evidenceText)
    : new Map();
  const clauseChecks: PipelineOutput["clauseChecks"] = rubric.clauses.map((clause, index) => {
    if (clause.startsWith("Contains exact text: ")) {
      const needle = clause.slice("Contains exact text: ".length);
      const ok = evidenceText.includes(needle);
      return { index, clause, status: ok ? "pass" : "fail", reason: ok ? "Literal phrase present." : "Missing literal phrase." };
    }
    if (/^CSV /.test(clause)) {
      const res = checkCsvCriterion(clause, evidenceText);
      return { index, clause, status: res.status, reason: res.reason };
    }
    if (/^JSON /.test(clause)) {
      const res = checkJsonCriterion(clause, evidenceText);
      return { index, clause, status: res.status, reason: res.reason };
    }
    if (clause.startsWith("GitHub ")) {
      const res = githubMap.get(index);
      return {
        index,
        clause,
        status: res?.status ?? "uncertain",
        reason: res?.reason ?? "Public GitHub criterion not confirmed.",
      };
    }
    return {
      index,
      clause,
      status: "uncertain",
      reason: "Semantic or chain criterion will be assessed by Pit Wall / Quorum verifiers.",
    };
  });
  const anyFail = clauseChecks.some((c) => c.status === "fail");
  const validateStep: AgentStepResult = {
    agent: "rubric-validation-agent",
    step: "validate",
    status: anyFail ? "failed" : "success",
    durationMs: Date.now() - t2,
    detail: `${clauseChecks.filter((c) => c.status === "pass").length}/${clauseChecks.length} deterministic passes; ${clauseChecks.filter((c) => c.status === "fail").length} failures.`,
    findings: clauseChecks,
  };
  steps.push(validateStep);

  // Stage 4: Prepare Unsigned Transaction
  const t3 = Date.now();
  const readyToSubmit = analyzeStep.status === "success" && !anyFail;
  const unsignedTx: PipelineOutput["unsignedTx"] = {
    method: "SubmitWork",
    args: [taskId, submissionHash],
    amount: 0,
    signed: false,
    walletApprovalRequired: true,
  };
  const prepareStep: AgentStepResult = {
    agent: "submission-adapter",
    step: "prepare",
    status: readyToSubmit ? "success" : "skipped",
    durationMs: Date.now() - t3,
    detail: readyToSubmit
      ? "Unsigned SubmitWork transaction arguments prepared; explicit wallet signature required."
      : "Submission withheld because pre-submission validation detected failures.",
  };
  steps.push(prepareStep);

  const output = {
    pipelineId,
    taskId,
    capability,
    matchedCapabilities,
    manifest,
    steps,
    clauseChecks,
    readyToSubmit,
    unsignedTx,
  };
  if (persistExecutions) await logPipeline(scope, agentWallet, jobId ?? null, output);
  return output;
}

export async function logPipeline(
  scope: string, agentWallet: string, jobId: string | null, output: PipelineOutput, execute = dbRun,
) {
  for (const step of output.steps) {
    await recordAgentExecution(scope, {
      jobId, agentWallet, task: output.taskId, pipelineId: output.pipelineId,
      stepName: `${step.agent}:${step.step}`, status: step.status, durationMs: step.durationMs,
      submissionHash: output.readyToSubmit ? output.unsignedTx.args[1] : "",
      detail: step.detail,
    }, execute);
  }
}
