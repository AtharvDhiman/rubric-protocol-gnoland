import { normalizeText } from "./hash";
import { criterionKind } from "./v2-evidence";

export type Requirement = { index: number; adapter: ReturnType<typeof criterionKind>; mandatory: true; issues: string[] };

// A text model cannot inspect the bytes behind a filename, URL or digest.
// Keep explicit machine checks and requests for written instructions separate.
const image = /\b(?:images?|photos?|photographs?|screen[ -]?shots?|scans?|pictures?|pngs?|jpe?gs?)\b/u;
const file = /\b(?:pdfs?|spreadsheets?|videos?|screen[ -]?recordings?|audio (?:clips?|recordings?))\b/u;
const delivery = /\b(?:attach|upload|supply|provide|deliver|include|submit|inspect|examine|open|view|verify) (?:(?:an?|the|each|every|all|at least|one|two|three|four|five|\d+|clear|legible|original|actual|linked|attached|submitted|high-resolution|full[- ]page|mobile|desktop|final) ){0,5}$/u;
const written = /^(?:state|explain|describe|document|summarize|report|write|list|outline)\b/u;

export function inspectionKind(clause: string): "visual" | "external file" | "website" | undefined {
  if (criterionKind(clause) !== "semantic") return;
  const text = normalizeText(clause.normalize("NFKC").replace(/\p{Cf}/gu, "")).toLowerCase();
  const howTo = /^(?:explain|describe|document|outline) how (?:to |you )/u.test(text);
  for (const [pattern, kind] of [[image, "visual"], [file, "external file"]] as const) {
    for (const match of text.matchAll(new RegExp(pattern.source, "gu"))) {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      // "Explain how to upload a screenshot" asks for text. A separate
      // instruction to include a screenshot still needs the actual image.
      if (howTo && !/\b(?:and|then) (?:attach|upload|submit|provide|include|deliver)\b/u.test(before)) continue;
      if (delivery.test(before) && !/^ (?:urls?|links?|filenames?|names?|hash(?:es)?|digests?|count|descriptions?|captions?|alt text)\b/u.test(after))
        return kind;
      if (written.test(text)) continue;
      if (/^ (?:of [^.,;]{1,100} )?(?:must be |should be |is |are )?(?:attached|submitted|uploaded|provided|included|required)\b/u.test(after) ||
          /^ (?:must |should |clearly )?(?:displays?|shows?|depicts?|contains?|includes?)\b/u.test(after)) return kind;
    }
  }
  if (!written.test(text) && (image.test(text) || /\bbarcodes?\b/u.test(text)) &&
      /\b(?:legible|readable|in focus|sharp|blurry|blurred|uncropped|visible|shows?|depicts?|resolution|pixels?)\b/u.test(text))
    return "visual";
  // A link can itself be the requested text. A claim that the link responds
  // successfully or displays particular content requires a separate check.
  if (!written.test(text) && (
    /\b(?:open|visit|inspect|browse|load|fetch) (?:the |a )?(?:submitted |linked |provided )?(?:url|link|website|web page|site)\b/u.test(text) ||
    /\b(?:url|link|website|web page|site) (?:must |should )?(?:loads?|opens?|displays?|shows?|returns? (?:an? )?(?:http|[1-5]\d\d)|(?:is|be) (?:live|reachable|accessible))\b/u.test(text)
  )) return "website";
}

export function needsVisualInspection(clause: string) {
  return inspectionKind(clause) === "visual";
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
    const inspection = inspectionKind(clause);
    if (inspection) row.issues.push("A reviewer must inspect the " + inspection + " evidence.");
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
