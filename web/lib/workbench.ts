import { normalizeText, validateRubric, type Rubric } from "./hash";
import { checkJsonCriterion, criterionKind } from "./v2-evidence";

export const workbenchDraftKey = "rubric.circuit-builder.draft";

export function rubricQuality(rubric: Rubric) {
  const errors = validateRubric(rubric);
  const previous = new Set<string>();
  const requirements = rubric.clauses.filter(clause => clause.trim()).map((clause, index) => {
    const normalized = normalizeText(clause).toLowerCase();
    const adapter = criterionKind(clause);
    const issues: string[] = [];
    if (previous.has(normalized)) issues.push("Duplicates an earlier criterion.");
    previous.add(normalized);
    if (/\b(?:good|nice|robust|seamless|high[- ]quality|production[- ]ready|as needed)\b/u.test(normalized))
      issues.push("Replace the subjective description with a checkable condition.");
    if (adapter === "semantic" && !/\b(?:include|report|show|provide|state|describe|demonstrate|explain)\b/u.test(normalized))
      issues.push("Name the evidence a reviewer should inspect.");
    return { index, adapter, issues };
  });
  const flagged = requirements.filter(requirement => requirement.issues.length).length;
  return { errors, requirements, score: errors.length || !requirements.length ? null
    : Math.round((requirements.length - flagged) * 100 / requirements.length) };
}

export function suggestCriteria(deliverables: string) {
  return Array.from(new Set(deliverables.split(/\r?\n/).map(normalizeText).filter(Boolean))).slice(0, 6).map(deliverable =>
    "Provide " + deliverable.slice(0, 240) + " and show how it was checked.");
}

export function auditDraft(rubric: Rubric, content: string) {
  return rubric.clauses.map((clause, index) => {
    const adapter = criterionKind(clause);
    if (adapter === "json") return { index, adapter, ...checkJsonCriterion(clause, content) };
    if (adapter === "literal") {
      const text = clause.slice("Contains exact text: ".length).trim();
      const found = text && content.normalize("NFC").includes(text.normalize("NFC"));
      return { index, adapter, status: found ? "pass" : "fail",
        reason: found ? "The sealed literal is present." : "Include the exact required text." };
    }
    if (adapter === "github" || adapter === "gno") {
      const present = adapter === "github"
        ? /^GitHub (?:repository|pull request): https:\/\/github\.com\/[^\s]+$/m.test(content)
        : /^Gno (?:package|transaction): [^\s]+$/m.test(content);
      return { index, adapter, status: "uncertain", reason: present
        ? "Reference found. Provenance will require a live verification." : "Add the matching evidence reference." };
    }
    return { index, adapter, status: "uncertain", reason: "Supply evidence for the live verifier or independent reviewer." };
  });
}
