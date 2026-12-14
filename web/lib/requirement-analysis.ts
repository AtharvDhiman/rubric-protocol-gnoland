import { normalizeText } from "./hash";
import { criterionKind } from "./v2-evidence";

export type Requirement = { index: number; adapter: ReturnType<typeof criterionKind>; mandatory: true; issues: string[] };

export function analyzeRequirements(clauses: string[]): Requirement[] {
  const entries: Requirement[] = [];
  const seen = new Map<string, Requirement>();
  const exact = new Map<string, { value: unknown; row: Requirement }>();
  for (const [index, clause] of clauses.entries()) {
    const normalized = normalizeText(clause);
    const key = normalized.toLowerCase();
    const adapter = criterionKind(clause);
    const row: Requirement = { index, adapter, mandatory: true, issues: [] };
    if (seen.has(key)) row.issues.push("Duplicates an earlier criterion.");
    seen.set(key, row);
    if (/\b(?:good|nice|robust|seamless|high[- ]quality|production[- ]ready|as needed)\b/u.test(key))
      row.issues.push("Replace subjective wording with a measurable condition.");
    if (adapter === "semantic" && !/\b(?:include|report|show|provide|state|describe|demonstrate|explain)\b/u.test(key))
      row.issues.push("Name the evidence a reviewer should inspect.");
    const match = /^JSON field: (\w+) = (.+)$/.exec(normalized);
    if (match) {
      try {
        const value: unknown = JSON.parse(match[2]);
        if (value !== null && !["string", "number", "boolean"].includes(typeof value)) throw new Error("scalar required");
        const previous = exact.get(match[1]);
        if (previous && previous.value !== value) {
          previous.row.issues.push("Conflicts with another value required for the same JSON field.");
          row.issues.push("Conflicts with another value required for the same JSON field.");
        }
        exact.set(match[1], { row, value });
      } catch {
        row.issues.push("This JSON check needs a valid scalar.");
      }
    }
    entries.push(row);
  }
  return entries;
}
