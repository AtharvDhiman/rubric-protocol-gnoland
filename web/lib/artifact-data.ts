import { sha256 } from "@noble/hashes/sha2.js";
import { hex } from "@scure/base";

export const artifactLimit = 1_000_000;
export const adapterVersion = "rubric-artifact/2";
export const evidencePolicyVersion = "rubric-evidence-v2";
export type Finding = { label: string; value: string | number };
export type ManifestCheck = { rule: string; status: "pass" | "fail" | "uncertain"; detail: string };
export type Manifest = {
  version: 2;
  evidenceId: string;
  evidenceType: string;
  type: string;
  sha256: string;
  source: string;
  capturedAt: string;
  adapter: string;
  adapterVersion: string;
  verificationPolicy: string;
  findings: Finding[];
  checks?: ManifestCheck[];
  availability: "local" | "observed" | "database" | "replicated";
  privacy: "private" | "public" | "restricted";
  limitations: string[];
};

export function parseCsv(input: string) {
  const text = input.replace(/^\uFEFF/, "");
  if (!text || text.length > artifactLimit || text.includes("\0")) throw new Error("Use valid UTF-8 CSV within the size limit.");
  const table: string[][] = [];
  let record: string[] = [];
  let field = "";
  let state: "plain" | "quoted" | "closed" = "plain";
  function finishField() {
    if (record.length >= 64) throw new Error("CSV exceeds 64 columns.");
    record.push(field);
    field = "";
    state = "plain";
  }
  function finishRecord() {
    finishField();
    if (table.length >= 2001) throw new Error("CSV exceeds 2,000 data rows.");
    table.push(record);
    record = [];
  }
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (state === "quoted") {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') state = "closed";
      else field += char;
    } else if (char === ",") finishField();
    else if (char === "\n" || char === "\r") {
      finishRecord();
      if (char === "\r" && text[i + 1] === "\n") i++;
    } else if (state === "closed" || (char === '"' && field.length > 0)) {
      throw new Error("CSV has an invalid quoted field.");
    } else if (char === '"') state = "quoted";
    else field += char;
    if (field.length > 8000) throw new Error("CSV contains a cell over 8,000 characters.");
  }
  if (state === "quoted") throw new Error("CSV ends inside a quoted field.");
  if (record.length || field || !/[\r\n]$/.test(text)) finishRecord();
  const [header, ...rows] = table;
  if (header.some((name) => !name.trim() || name !== name.trim()) || new Set(header).size !== header.length)
    throw new Error("CSV needs unique, nonempty column names without leading or trailing whitespace.");
  if (rows.some((row) => row.length !== header.length)) throw new Error("CSV column count is inconsistent.");
  return { header, rows };
}

export function csvNumber(value: string) {
  const raw = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && (!Number.isInteger(parsed) || Number.isSafeInteger(parsed)) ? parsed : null;
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function csvStats({ header, rows }: ReturnType<typeof parseCsv>): Finding[] {
  const missing = rows.reduce((sum, row) => sum + row.filter((value) => !value.trim()).length, 0);
  const duplicates = rows.length - new Set(rows.map((row) => JSON.stringify(row))).size;
  const findings: Finding[] = [
    { label: "Data rows", value: rows.length },
    { label: "Columns", value: header.join(", ") },
    { label: "Missing cells", value: missing },
    { label: "Duplicate rows", value: duplicates },
  ];
  for (const [index, name] of header.entries()) {
    const rawValues = rows.map((row) => row[index].trim());
    const numbers = rawValues.map(csvNumber);
    if (numbers.length && numbers.every((number) => number !== null)) {
      const nums = numbers as number[];
      const sum = nums.reduce((acc, n) => acc + n, 0);
      const mean = sum / nums.length;
      const med = medianOf(nums);
      findings.push({
        label: `${name} (min / max / mean / median / sum)`,
        value: `${Math.min(...nums)} / ${Math.max(...nums)} / ${mean.toPrecision(8)} / ${med} / ${sum.toPrecision(10)}`,
      });
    } else if (rawValues.length) {
      const booleans = rawValues.filter((v) => v === "true" || v === "false").length;
      const inferred = booleans === rawValues.length ? "boolean" : "string";
      const emptyCount = rawValues.filter((v) => !v).length;
      findings.push({
        label: `${name} (type / missing)`,
        value: `${inferred} · ${emptyCount} empty`,
      });
    }
  }
  return findings;
}

export function checkCsvCriterion(clause: string, content: string) {
  const verdict = (status: "pass" | "fail" | "uncertain", reason: string, evidence = "") => ({ status, reason, evidence });
  try {
    const { header, rows } = parseCsv(content);
    const count = /^CSV rows: at least ([0-9]{1,4})$/.exec(clause);
    if (count)
      return rows.length >= Number(count[1])
        ? verdict("pass", "The CSV meets the minimum row count.", `${rows.length} data rows`)
        : verdict("fail", `The CSV contains only ${rows.length} data rows.`);
    const columns = /^CSV columns: (.{1,240})$/.exec(clause);
    if (columns) {
      const required = columns[1].split(",").map((field) => field.trim());
      if (required.some((field) => !field) || new Set(required).size !== required.length)
        return verdict("uncertain", "The sealed CSV column rule is invalid.");
      const missing = required.find((field) => !header.includes(field));
      return missing
        ? verdict("fail", "A required CSV column is missing.")
        : verdict("pass", "All exact required CSV columns are present.", `Matched ${required.length} columns`);
    }
    const unique = /^CSV unique: ([a-zA-Z_][a-zA-Z0-9_]{0,63})$/.exec(clause);
    if (unique) {
      const column = header.indexOf(unique[1]);
      if (column < 0) return verdict("fail", "The required CSV column is missing.");
      const values = rows.map((row) => row[column]);
      return values.length && values.every((value) => value.trim()) && new Set(values).size === rows.length
        ? verdict("pass", "All rows have unique nonempty values in the sealed column.", `${values.length} unique values`)
        : verdict("fail", "The column has duplicate or missing values, or contains no rows.");
    }
    const range = /^CSV range: ([a-zA-Z_][a-zA-Z0-9_]{0,63}) (\S+) to (\S+)$/.exec(clause);
    if (range) {
      const min = csvNumber(range[2]), max = csvNumber(range[3]);
      if (min === null || max === null || min > max) return verdict("uncertain", "The sealed numeric range is invalid.");
      const column = header.indexOf(range[1]);
      if (column < 0) return verdict("fail", "The required CSV column is missing.");
      return rows.length &&
        rows.every((row) => {
          const value = csvNumber(row[column]);
          return value !== null && value >= min && value <= max;
        })
        ? verdict("pass", "Every value is numeric and within the sealed inclusive range.", `${rows.length} values checked`)
        : verdict("fail", "Data rows are absent or at least one value falls outside the numeric requirement.");
    }
    const aggregate = /^CSV aggregate: ([a-zA-Z_][a-zA-Z0-9_]{0,63}) (sum|mean|min|max) (<=|>=|=|<|>) (\S+)$/.exec(clause);
    if (aggregate) {
      const threshold = csvNumber(aggregate[4]);
      if (threshold === null) return verdict("uncertain", "The sealed aggregate threshold is invalid.");
      const column = header.indexOf(aggregate[1]);
      if (column < 0) return verdict("fail", "The required CSV column is missing.");
      if (!rows.length) return verdict("fail", "CSV contains no data rows.");
      const nums = rows.map((r) => csvNumber(r[column]));
      if (nums.some((n) => n === null)) return verdict("fail", "Non-numeric value encountered in aggregate column.");
      const clean = nums as number[];
      const metric =
        aggregate[2] === "sum"
          ? clean.reduce((a, b) => a + b, 0)
          : aggregate[2] === "mean"
            ? clean.reduce((a, b) => a + b, 0) / clean.length
            : aggregate[2] === "min"
              ? Math.min(...clean)
              : Math.max(...clean);
      const op = aggregate[3];
      const ok =
        op === ">=" ? metric >= threshold : op === "<=" ? metric <= threshold : op === ">" ? metric > threshold : op === "<" ? metric < threshold : metric === threshold;
      return ok
        ? verdict("pass", `CSV ${aggregate[2]}(${aggregate[1]}) = ${metric} satisfied ${op} ${threshold}.`, `${aggregate[2]}=${metric}`)
        : verdict("fail", `CSV ${aggregate[2]}(${aggregate[1]}) = ${metric} failed ${op} ${threshold}.`);
    }
    const noMissing = /^CSV missing: ([a-zA-Z_][a-zA-Z0-9_]{0,63}) == 0$/.exec(clause);
    if (noMissing) {
      const column = header.indexOf(noMissing[1]);
      if (column < 0) return verdict("fail", "The required CSV column is missing.");
      const blanks = rows.filter((r) => !r[column].trim()).length;
      return blanks === 0 && rows.length > 0
        ? verdict("pass", "No missing values in required column.", `${rows.length} populated rows`)
        : verdict("fail", `Found ${blanks} empty values or no data rows.`);
    }
    return verdict("uncertain", "This CSV rule does not match a supported format.");
  } catch {
    return verdict("uncertain", "Submit the original bounded CSV as text so the sealed rule can be checked.");
  }
}

export function readJsonPointer(root: unknown, pointer: string) {
  if (pointer === "") return root;
  if (!pointer.startsWith("/") || /~(?![01])/.test(pointer) || pointer.length > 240) return undefined;
  let value = root;
  for (const encoded of pointer.slice(1).split("/")) {
    const key = encoded.replaceAll("~1", "/").replaceAll("~0", "~");
    if (
      !value ||
      typeof value !== "object" ||
      ["__proto__", "prototype", "constructor"].includes(key) ||
      (Array.isArray(value) && !/^(0|[1-9][0-9]*)$/.test(key)) ||
      !Object.hasOwn(value, key)
    )
      return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

function inspectImage(data: Uint8Array, ext: string): Finding[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let width = 0, height = 0;
  if (ext === "png" && data.length >= 33 && hex.encode(data.subarray(0, 16)) === "89504e470d0a1a0a0000000d49484452") {
    width = view.getUint32(16);
    height = view.getUint32(20);
  } else if (["jpg", "jpeg"].includes(ext) && data[0] === 0xff && data[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < data.length && data[offset] === 0xff) {
      const marker = data[offset + 1];
      if (marker === 0xff) {
        offset++;
        continue;
      }
      const size = view.getUint16(offset + 2);
      if (size < 2 || offset + size + 2 > data.length || marker === 0xda) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && size >= 8) {
        height = view.getUint16(offset + 5);
        width = view.getUint16(offset + 7);
        break;
      }
      offset += size + 2;
    }
  }
  if (!width || !height || width * height > 40_000_000) throw new Error("Unsupported image header or dimensions.");
  return [
    { label: "Format", value: ext.toUpperCase() },
    { label: "Width (pixels)", value: width },
    { label: "Height (pixels)", value: height },
    { label: "Byte size", value: data.length },
  ];
}

function notebookFindings(value: unknown): { findings: Finding[]; limitations: string[] } {
  if (
    !value ||
    typeof value !== "object" ||
    !("nbformat" in value) ||
    value.nbformat !== 4 ||
    !("cells" in value) ||
    !Array.isArray(value.cells) ||
    value.cells.length > 200
  )
    throw new Error("Use a format-4 notebook with at most 200 cells.");

  const meta = (value as { metadata?: { kernelspec?: { display_name?: string; name?: string }; language_info?: { name?: string; version?: string } } }).metadata;
  const kernel = meta?.kernelspec?.display_name || meta?.kernelspec?.name || "Unspecified kernel";
  const lang = meta?.language_info?.name
    ? `${meta.language_info.name}${meta.language_info.version ? " " + meta.language_info.version : ""}`
    : "Unspecified language";

  const cells = value.cells as {
    cell_type?: string;
    source?: string | string[];
    outputs?: { output_type?: string }[];
    execution_count?: number | null;
  }[];
  let storedOutputs = 0;
  let codeCells = 0;
  let unexecutedCode = 0;
  let outOfOrder = false;
  let lastExec = 0;
  const outputTypes = new Set<string>();
  const referencedArtifacts = new Set<string>();
  const headings: string[] = [];

  for (const cell of cells) {
    if (
      !cell ||
      typeof cell !== "object" ||
      !["code", "markdown", "raw"].includes(cell.cell_type ?? "") ||
      !(typeof cell.source === "string" || (Array.isArray(cell.source) && cell.source.every((line) => typeof line === "string")))
    )
      throw new Error("Notebook cell structure is unsupported.");
    const text = Array.isArray(cell.source) ? cell.source.join("") : cell.source;
    for (const ref of text.matchAll(/(?:https:\/\/[^\s)"'<>]+|[A-Za-z0-9_./-]+\.(?:csv|json|xlsx|pdf|png|parquet))/g)) {
      if (referencedArtifacts.size < 16) referencedArtifacts.add(ref[0].slice(0, 140));
    }
    if (cell.cell_type === "code") {
      if (!Array.isArray(cell.outputs)) throw new Error("A code cell is missing its stored outputs list.");
      storedOutputs += cell.outputs.length;
      codeCells++;
      if (typeof cell.execution_count !== "number") {
        unexecutedCode++;
      } else {
        if (cell.execution_count <= lastExec) outOfOrder = true;
        lastExec = cell.execution_count;
      }
      for (const out of cell.outputs) {
        if (typeof out?.output_type === "string") outputTypes.add(out.output_type);
      }
    }
    if (cell.cell_type === "markdown" && headings.length < 16) {
      const found = /^#{1,6} (.{1,120})$/m.exec(text);
      if (found) headings.push(found[1]);
    }
  }

  const reproducibility =
    codeCells === 0
      ? "No code cells"
      : unexecutedCode === 0 && !outOfOrder
        ? "Sequential execution counts recorded"
        : `${unexecutedCode} unexecuted code cells${outOfOrder ? "; non-monotonic execution order" : ""}`;

  return {
    findings: [
      { label: "Cells", value: cells.length },
      { label: "Code cells", value: codeCells },
      { label: "Stored outputs", value: storedOutputs },
      { label: "Output types", value: Array.from(outputTypes).join(", ") || "None" },
      { label: "Kernel / language", value: `${kernel} (${lang})` },
      { label: "Reproducibility check", value: reproducibility },
      { label: "Section headings", value: headings.join(", ") || "None found" },
      { label: "Referenced artifacts", value: Array.from(referencedArtifacts).join(", ") || "None detected" },
    ],
    limitations: [
      "Stored outputs were produced outside Rubric. Notebook code and attachments are never run on Rubric servers.",
    ],
  };
}

export function buildArtifactManifest(name: string, bytes: Uint8Array): Manifest {
  if (!bytes.length || bytes.length > artifactLimit) throw new Error("Choose a nonempty artifact up to 1 MB.");
  const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
  const digest = hex.encode(sha256(bytes));
  return {
    version: 2,
    evidenceId: digest,
    evidenceType: ext,
    type: ext,
    sha256: digest,
    source: name.slice(0, 200),
    capturedAt: new Date().toISOString(),
    adapter: adapterVersion,
    adapterVersion,
    verificationPolicy: evidencePolicyVersion,
    findings: [],
    checks: [],
    availability: "local",
    privacy: "private",
    limitations: ["The digest identifies this file. Capture time and file origin are self-reported."],
  };
}

export function artifactManifest(name: string, bytes: Uint8Array, query = ""): Manifest {
  const manifest = buildArtifactManifest(name, bytes);
  const ext = manifest.type;
  const content = () => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (ext === "csv") {
    const parsed = parseCsv(content());
    manifest.findings = csvStats(parsed);
    if (query) {
      const check = checkCsvCriterion(query, content());
      manifest.checks = [{ rule: query, status: check.status, detail: check.reason }];
    }
  } else if (ext === "json") {
    const raw = content();
    const parsed: unknown = JSON.parse(raw);
    const properties = parsed && typeof parsed === "object" ? Object.keys(parsed).slice(0, 32) : [];
    manifest.findings = [
      { label: "Root", value: parsed === null ? "null" : Array.isArray(parsed) ? "array" : typeof parsed },
      { label: "First properties or indices", value: properties.join(", ") || "None" },
    ];
    if (query) {
      const found = readJsonPointer(parsed, query);
      manifest.findings.push({
        label: "JSON Pointer",
        value: found === undefined ? "Value is missing" : JSON.stringify(found).slice(0, 360),
      });
      manifest.limitations.push(
        "JSON parsing displays the last value for duplicate property names. Resolve duplicate keys before submitting.",
      );
    }
  } else if (ext === "ipynb") {
    const nb = notebookFindings(JSON.parse(content()));
    manifest.findings = nb.findings;
    manifest.limitations.push(...nb.limitations);
  } else if (["png", "jpg", "jpeg"].includes(ext)) {
    manifest.findings = inspectImage(bytes, ext);
    manifest.limitations.push(
      "Image header inspection does not establish authenticity, OCR text, or the validity of all pixel data.",
    );
  } else throw new Error("Choose a CSV, JSON, IPYNB, PNG, or JPEG file.");
  return manifest;
}
