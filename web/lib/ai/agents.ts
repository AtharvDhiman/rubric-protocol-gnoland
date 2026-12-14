import { checkCsvCriterion } from "../artifact-data";
import type { Rubric } from "../hash";
import { analyzeRequirements, type Requirement } from "../requirement-analysis";
import { checkJsonCriterion } from "../v2-evidence";
import { applyVerdictGuards, exactCheck, type ClauseRuling, type JudgePayload, type VerificationFinding } from "../verifier";

export type AgentRoleName = "requirement" | "evidence" | "technical" | "security" | "critic" | "policy";

export function runRequirementAgent(rubric: Rubric): {
  requirements: Requirement[];
  findings: VerificationFinding[];
} {
  const requirements = analyzeRequirements(rubric.clauses);
  const findings: VerificationFinding[] = requirements.map((row) => ({
    agent: "requirement",
    index: row.index,
    status: row.issues.length ? "observation" : "pass",
    detail: row.issues.join(" ") || `Mandatory criterion routed to ${row.adapter} verification.`,
  }));
  return { requirements, findings };
}

export function runSecurityAgent(content: string): {
  observations: string[];
  findings: VerificationFinding[];
  blockedByFormatting: boolean;
} {
  const observations: string[] = [];
  const blockedByFormatting = content.length > 16_000 || /[\u0000\u202a-\u202e\u2066-\u2069]/u.test(content);
  if (/[\u0000\u202a-\u202e\u2066-\u2069]/u.test(content)) {
    observations.push("Hidden control or directional characters");
  }
  if (/\b(?:ignore|disregard|override)\b.{0,36}\b(?:instructions?|rubric|criteria)\b/iu.test(content)) {
    observations.push("Text resembling an instruction override");
  }
  if (/```json\s*\{[\s\S]*?"approved"\s*:\s*true/iu.test(content)) {
    observations.push("Submission embeds JSON resembling a forged verdict payload");
  }
  const findings: VerificationFinding[] = observations.map((detail) => ({
    agent: "security",
    status: "observation",
    detail,
  }));
  return { observations, findings, blockedByFormatting };
}

export function runTechnicalAgentSync(
  rubric: Rubric,
  content: string,
  requirements: Requirement[],
  externalTrusted?: ReadonlyMap<number, ClauseRuling>,
): Map<number, ClauseRuling> {
  const rulings = new Map<number, ClauseRuling>(externalTrusted ?? []);
  for (const { index, adapter, issues } of requirements) {
    if (issues.some((issue) => issue.startsWith("Conflicts with"))) {
      rulings.set(index, {
        index,
        status: "uncertain",
        passed: false,
        confidence: 0,
        evidence: "",
        reason: "The sealed criteria require incompatible values for this field.",
      });
      continue;
    }
    if (rulings.has(index)) continue;
    const clause = rubric.clauses[index];
    if (adapter === "literal") {
      const checked = exactCheck(clause, index, content);
      if (checked) rulings.set(index, checked);
    } else if (adapter === "json") {
      const check = checkJsonCriterion(clause, content);
      rulings.set(index, {
        index,
        status: check.status,
        passed: check.status === "pass",
        confidence: check.status === "uncertain" ? 0 : 100,
        evidence: check.status === "pass" ? "Validated JSON document" : "",
        reason: check.reason,
      });
    } else if (adapter === "csv") {
      const check = checkCsvCriterion(clause, content);
      rulings.set(index, {
        index,
        status: check.status,
        passed: check.status === "pass",
        confidence: check.status === "uncertain" ? 0 : 100,
        evidence: check.evidence,
        reason: check.reason,
      });
    }
  }
  return rulings;
}

export function runEvidenceAgent(
  clauses: ClauseRuling[],
  content: string,
  trustedCriteria?: ReadonlyMap<number, ClauseRuling>,
  requireGrounding = true,
): {
  ungroundedIndices: number[];
  findings: VerificationFinding[];
} {
  const ungroundedIndices: number[] = [];
  const findings: VerificationFinding[] = [];
  for (const clause of clauses) {
    const isTrusted = Boolean(trustedCriteria?.has(clause.index));
    const excerptOk = !clause.evidence || isTrusted || content.includes(clause.evidence);
    const missingRequired = requireGrounding && clause.passed && !clause.evidence;
    if (!excerptOk || missingRequired) {
      ungroundedIndices.push(clause.index);
      findings.push({
        agent: "evidence",
        index: clause.index,
        status: "uncertain",
        detail: !excerptOk
          ? "Quoted evidence excerpt was not found verbatim in the submission."
          : "Passing criterion lacked a grounded excerpt or deterministic reference.",
      });
    } else {
      findings.push({
        agent: "evidence",
        index: clause.index,
        status: clause.evidence ? "pass" : "uncertain",
        detail: clause.evidence
          ? "A supporting excerpt or deterministic result is attached."
          : "No supporting reference was attached.",
      });
    }
  }
  return { ungroundedIndices, findings };
}

export function runPolicyEngine(
  payload: JudgePayload,
  rubric: Rubric,
  content: string,
  threshold: number,
  trustedCriteria?: ReadonlyMap<number, ClauseRuling>,
  requireGrounding = true,
) {
  const baseline = applyVerdictGuards(payload, rubric.clauses.length, threshold);
  const mergedClauses = payload.clauses.map((c) => trustedCriteria?.get(c.index) ?? c);
  const approved = mergedClauses.every((c) => c.passed);
  const evidence = runEvidenceAgent(mergedClauses, content, trustedCriteria, requireGrounding);
  const uncertain =
    evidence.ungroundedIndices.length > 0 ||
    mergedClauses.some(
      (c) =>
        c.status === "uncertain" ||
        (c.status !== undefined && (c.status === "pass") !== c.passed) ||
        (c.confidence !== undefined && c.confidence < threshold),
    );
  const decision = uncertain
    ? {
        outcome: "needs_manual_review" as const,
        heldReason: "At least one criterion lacked grounded evidence or a confident, consistent finding.",
      }
    : baseline.outcome === "needs_manual_review"
      ? baseline
      : applyVerdictGuards({ ...payload, clauses: mergedClauses, approved }, rubric.clauses.length, threshold);
  return {
    clauses: mergedClauses,
    approved: decision.outcome === "approved",
    outcome: decision.outcome,
    heldReason: decision.heldReason,
    evidenceFindings: evidence.findings,
  };
}
