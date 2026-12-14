export const gnoPackagePath = /^gno\.land\/[rp]\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/;
export const evidenceIdentifier = /^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/;

export function criterionKind(clause: string) {
  if (clause.startsWith("Contains exact text: ")) return "literal";
  if (clause.startsWith("GitHub ")) return "github";
  if (clause.startsWith("Gno ")) return "gno";
  if (clause.startsWith("JSON field: ")) return "json";
  if (/^CSV (rows|columns|unique|range): /.test(clause)) return "csv";
  return "semantic";
}

export function checkJsonCriterion(clause: string, content: string) {
  const rule = /^JSON field: ([a-zA-Z_][a-zA-Z_0-9]{0,63}) = (.{1,120})$/u.exec(clause);
  if (!rule) return { status: "uncertain" as const, reason: "Use a top-level field name and a JSON scalar." };
  try {
    const expected: unknown = JSON.parse(rule[2]);
    const parsed: unknown = JSON.parse(content);
    if (expected !== null && !["string", "number", "boolean"].includes(typeof expected))
      return { status: "uncertain" as const, reason: "The sealed expected value must be a JSON scalar." };
    if (typeof expected === "number" && (!Number.isFinite(expected) || (Number.isInteger(expected) && !Number.isSafeInteger(expected))))
      return { status: "uncertain" as const, reason: "Numeric evidence exceeds the exact integer range." };
    const names = Array.from(content.matchAll(/("(?:[^"\\]|\\.)*")\s*:/gu), token => JSON.parse(token[1]));
    if (names.filter(name => name === rule[1]).length > 1)
      return { status: "uncertain" as const, reason: "The selected JSON field name occurs more than once." };
    const field = parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      Object.hasOwn(parsed, rule[1]) ? (parsed as Record<string, unknown>)[rule[1]] : undefined;
    if (field === expected) return { status: "pass" as const, reason: "The sealed JSON field and value matched." };
    return { status: "fail" as const, reason: "The submitted JSON does not contain the sealed value." };
  } catch {
    return { status: "uncertain" as const, reason: "The sealed value or submitted evidence is not valid JSON." };
  }
}
