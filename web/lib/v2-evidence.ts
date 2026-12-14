import { readJsonPointer } from "./artifact-data";

export const gnoPackagePath = /^gno\.land\/[rp]\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/;
export const evidenceIdentifier = /^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/;

export function criterionKind(clause: string) {
  if (clause.startsWith("Contains exact text: ")) return "literal";
  if (clause.startsWith("GitHub ")) return "github";
  if (clause.startsWith("Gno ")) return "gno";
  if (/^JSON (field|value|property|array|type|schema): /.test(clause)) return "json";
  if (/^CSV (rows|columns|unique|range|aggregate|missing): /.test(clause)) return "csv";
  return "semantic";
}

export function checkJsonCriterion(clause: string, content: string) {
  const rule = /^JSON field: ([a-zA-Z_][a-zA-Z_0-9]{0,63}) = (.{1,120})$/u.exec(clause);
  if (!rule) return checkNestedJson(clause, content);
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

function hasDuplicateKeys(text: string) {
  const frames: (Set<string> | null)[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]]/gu)) {
    const value = token[0];
    if (value === "{") frames.push(new Set());
    else if (value === "[") frames.push(null);
    else if (value === "}" || value === "]") frames.pop();
    else if (/^\s*:/.test(text.slice(token.index + value.length))) {
      const frame = frames.at(-1);
      const key: string = JSON.parse(value);
      if (frame?.has(key)) return true;
      frame?.add(key);
    }
  }
  return false;
}

function checkNestedJson(clause: string, content: string) {
  const verdict = (status: "pass" | "fail" | "uncertain", reason: string) => ({ status, reason });
  const comparison = /^JSON value: (\/\S+) (<=|>=|=|<|>) (.{1,120})$/u.exec(clause);
  const property = /^JSON property: (\/\S+) required$/u.exec(clause);
  const array = /^JSON array: (\/\S+) at least ([0-9]{1,4}) elements$/u.exec(clause);
  const typeRule = /^JSON type: (\/\S+|\/?) (string|number|boolean|array|object|null)$/u.exec(clause);
  const schemaRule = /^JSON schema: (\/\S+|\/?) keys ([a-zA-Z0-9_,-]{1,200})$/u.exec(clause);
  const selected = comparison ?? property ?? array ?? typeRule ?? schemaRule;
  if (!selected || selected[1].length > 240 || /~(?![01])/.test(selected[1]))
    return verdict("uncertain", "Use a supported JSON Pointer rule.");
  try {
    const json: unknown = JSON.parse(content);
    if (hasDuplicateKeys(content)) return verdict("uncertain", "Resolve duplicate JSON object keys before verification.");
    const pointer = selected[1] === "/" ? "" : selected[1];
    const value = readJsonPointer(json, pointer);
    let matches: boolean;
    if (comparison) {
      const expected: unknown = JSON.parse(comparison[3]);
      const number = (entry: unknown): entry is number => typeof entry === "number" &&
        Number.isFinite(entry) && (!Number.isInteger(entry) || Number.isSafeInteger(entry));
      if (typeof expected === "number" && !number(expected) || expected !== null && !["number", "boolean", "string"].includes(typeof expected))
        return verdict("uncertain", "Use a supported scalar with exact integers.");
      if (typeof value === "number" && !number(value)) return verdict("uncertain", "The supplied scalar exceeds numeric precision.");
      if (comparison[2] === "=") matches = value === expected;
      else if (!number(expected)) return verdict("uncertain", "Numeric comparisons require a finite numeric threshold.");
      else if (!number(value)) matches = false;
      else matches = comparison[2] === ">=" ? value >= expected : comparison[2] === "<=" ? value <= expected
        : comparison[2] === ">" ? value > expected : value < expected;
    } else if (array) matches = Array.isArray(value) && value.length >= Number(array[2]);
    else if (typeRule) {
      const actualType = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
      matches = value !== undefined && actualType === typeRule[2];
    } else if (schemaRule) {
      const requiredKeys = schemaRule[2].split(",").map((k) => k.trim()).filter(Boolean);
      matches = Boolean(
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        requiredKeys.length > 0 &&
        requiredKeys.every((k) => Object.hasOwn(value, k)),
      );
    } else matches = value !== undefined;
    return verdict(matches ? "pass" : "fail", matches ? "The sealed JSON Pointer condition matched." : "The selected value does not meet the sealed requirement.");
  } catch {
    return verdict("uncertain", "Supply valid JSON and an exact scalar rule.");
  }
}
