import { normalizeText } from "./hash";
import { criterionKind } from "./v2-evidence";

export type Requirement = { index: number; adapter: ReturnType<typeof criterionKind>; mandatory: true; issues: string[] };

// The semantic verifier sees text only. A quoted statement about an image
// cannot establish what is visible in the image. Written reports about the
// process and machine-readable criteria remain independently assessable.
export function needsVisualInspection(clause: string) {
  if (criterionKind(clause) !== "semantic") return false;
  const text = normalizeText(clause).toLowerCase();
  const visual = /\b(?:images?|photos?|photographs?|screenshots?|barcodes?|scans?|pictures?)\b/u;
  if (!visual.test(text)) return false;
  const attachment = /\b(?:attach|upload|supply|provide|deliver|include|submit|inspect|examine) (?:(?:an?|the|each|every|all|at least|one|two|three|four|five|\d+|clear|legible|original|actual|attached|submitted|high-resolution) ){0,4}(?:images?|photos?|photographs?|screenshots?|scans?|pictures?)\b/u;
  if (/^(?:explain|describe|document|outline) how (?:to |you )/u.test(text) && !/\band (?:attach|upload|submit)\b/u.test(text)) return false;
  if (attachment.test(text)) return true;
  if (/^(?:state|explain|describe|document|summarize|report|write|list|outline)\b/u.test(text)) return false;
  return /\b(?:legible|readable|in focus|sharp|blurry|blurred|uncropped|visible|shows?|depicts?|resolution|pixels?)\b/u.test(text);
}

export function analyzeRequirements(clauses: string[]): Requirement[] {
  const entries: Requirement[] = [];
  const seen = new Map<string, Requirement>();
  const exact = new Map<string, { value: unknown; row: Requirement }>();
  for (const [index, clause] of clauses.entries()) {
    const normalized = normalizeText(clause);
    const key = normalized.toLowerCase();
    const adapter = criterionKind(clause);
    const row: Requirement = { index, adapter, mandatory: true, issues: [] };
    if (needsVisualInspection(clause)) row.issues.push("A reviewer must inspect the visual evidence.");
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
