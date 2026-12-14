import { sha256 } from "@noble/hashes/sha2.js";
import { hex } from "@scure/base";

export const artifactLimit = 1_000_000;
export const adapterVersion = "rubric-artifact/1";
export type Finding = { label: string; value: string | number };
export type Manifest = {
  evidenceId: string;
  type: string;
  sha256: string;
  source: string;
  capturedAt: string;
  adapter: string;
  findings: Finding[];
  availability: "local";
  privacy: "private";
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
  if (header.some(name => !name.trim() || name !== name.trim()) || new Set(header).size !== header.length)
    throw new Error("CSV needs unique, nonempty column names without leading or trailing whitespace.");
  if (rows.some(row => row.length !== header.length)) throw new Error("CSV column count is inconsistent.");
  return { header, rows };
}

export function csvNumber(value: string) {
  const raw = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && (!Number.isInteger(parsed) || Number.isSafeInteger(parsed)) ? parsed : null;
}

export function csvStats({ header, rows }: ReturnType<typeof parseCsv>): Finding[] {
  const findings: Finding[] = [
    { label: "Data rows", value: rows.length },
    { label: "Columns", value: header.join(", ") },
    { label: "Missing cells", value: rows.reduce((sum, row) => sum + row.filter(value => !value.trim()).length, 0) },
    { label: "Duplicate rows", value: rows.length - new Set(rows.map(row => JSON.stringify(row))).size },
  ];
  for (const [index, name] of header.entries()) {
    const numbers = rows.map(row => csvNumber(row[index]));
    if (numbers.length && numbers.every(number => number !== null)) {
      const mean = numbers.reduce((sum, number) => sum + number / numbers.length, 0);
      findings.push({ label: `${name} (min / max / mean)`, value: `${Math.min(...numbers)} / ${Math.max(...numbers)} / ${mean.toPrecision(10)}` });
    }
  }
  return findings;
}

export function checkCsvCriterion(clause: string, content: string) {
  const verdict = (status: "pass" | "fail" | "uncertain", reason: string, evidence = "") => ({ status, reason, evidence });
  try {
    const { header, rows } = parseCsv(content);
    const count = /^CSV rows: at least ([0-9]{1,4})$/.exec(clause);
    if (count) return rows.length >= Number(count[1])
      ? verdict("pass", "The CSV meets the minimum row count.", `${rows.length} data rows`)
      : verdict("fail", `The CSV contains only ${rows.length} data rows.`);
    const columns = /^CSV columns: (.{1,240})$/.exec(clause);
    if (columns) {
      const required = columns[1].split(",").map(field => field.trim());
      if (required.some(field => !field) || new Set(required).size !== required.length)
        return verdict("uncertain", "The sealed CSV column rule is invalid.");
      const missing = required.find(field => !header.includes(field));
      return missing ? verdict("fail", "A required CSV column is missing.")
        : verdict("pass", "All exact required CSV columns are present.", `Matched ${required.length} columns`);
    }
    const unique = /^CSV unique: ([a-zA-Z_][a-zA-Z0-9_]{0,63})$/.exec(clause);
    if (unique) {
      const column = header.indexOf(unique[1]);
      if (column < 0) return verdict("fail", "The required CSV column is missing.");
      const values = rows.map(row => row[column]);
      return values.length && values.every(value => value.trim()) && new Set(values).size === rows.length
        ? verdict("pass", "All rows have unique nonempty values in the sealed column.", `${values.length} unique values`)
        : verdict("fail", "The column has duplicate or missing values, or contains no rows.");
    }
    const range = /^CSV range: ([a-zA-Z_][a-zA-Z0-9_]{0,63}) (\S+) to (\S+)$/.exec(clause);
    if (range) {
      const min = csvNumber(range[2]), max = csvNumber(range[3]);
      if (min === null || max === null || min > max) return verdict("uncertain", "The sealed numeric range is invalid.");
      const column = header.indexOf(range[1]);
      if (column < 0) return verdict("fail", "The required CSV column is missing.");
      return rows.length && rows.every(row => {
        const value = csvNumber(row[column]);
        return value !== null && value >= min && value <= max;
      }) ? verdict("pass", "Every value is numeric and within the sealed inclusive range.", `${rows.length} values checked`)
        : verdict("fail", "Data rows are absent or at least one value falls outside the numeric requirement.");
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
    if (!value || typeof value !== "object" || ["__proto__", "prototype", "constructor"].includes(key) ||
      (Array.isArray(value) && !/^(0|[1-9][0-9]*)$/.test(key)) || !Object.hasOwn(value, key)) return undefined;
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
      if (marker === 0xff) { offset++; continue; }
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
  return [{ label: "Width (pixels)", value: width }, { label: "Height (pixels)", value: height }];
}

function notebookFindings(value: unknown): Finding[] {
  if (!value || typeof value !== "object" || !("nbformat" in value) || value.nbformat !== 4 ||
    !("cells" in value) || !Array.isArray(value.cells) || value.cells.length > 200)
    throw new Error("Use a format-4 notebook with at most 200 cells.");
  const cells = value.cells as { cell_type?: string; source?: string | string[]; outputs?: unknown[] }[];
  let storedOutputs = 0;
  let codeCells = 0;
  const headings: string[] = [];
  for (const cell of cells) {
    if (!cell || typeof cell !== "object" || !["code", "markdown", "raw"].includes(cell.cell_type ?? "") ||
      !(typeof cell.source === "string" || (Array.isArray(cell.source) && cell.source.every(line => typeof line === "string"))))
      throw new Error("Notebook cell structure is unsupported.");
    if (cell.cell_type === "code") {
      if (!Array.isArray(cell.outputs)) throw new Error("A code cell is missing its stored outputs list.");
      storedOutputs += cell.outputs.length;
      codeCells++;
    }
    if (cell.cell_type === "markdown" && headings.length < 16) {
      const text = Array.isArray(cell.source) ? cell.source.join("") : cell.source;
      const found = /^#{1,6} (.{1,120})$/m.exec(text);
      if (found) headings.push(found[1]);
    }
  }
  return [{ label: "Cells", value: cells.length }, { label: "Code cells", value: codeCells },
    { label: "Stored outputs", value: storedOutputs }, { label: "Section headings", value: headings.join(", ") || "None found" }];
}

export function buildArtifactManifest(name: string, bytes: Uint8Array): Manifest {
  if (!bytes.length || bytes.length > artifactLimit) throw new Error("Choose a nonempty artifact up to 1 MB.");
  const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
  const digest = hex.encode(sha256(bytes));
  return {
    evidenceId: digest, sha256: digest, type: ext, source: name.slice(0, 200), capturedAt: new Date().toISOString(),
    adapter: adapterVersion, findings: [], availability: "local", privacy: "private",
    limitations: ["The digest identifies this file. Capture time and file origin are self-reported."],
  };
}

export function artifactManifest(name: string, bytes: Uint8Array, query = ""): Manifest {
  const manifest = buildArtifactManifest(name, bytes);
  const ext = manifest.type;
  const content = () => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (ext === "csv") manifest.findings = csvStats(parseCsv(content()));
  else if (ext === "json") {
    const parsed: unknown = JSON.parse(content());
    const properties = parsed && typeof parsed === "object" ? Object.keys(parsed).slice(0, 32) : [];
    manifest.findings = [{ label: "Root", value: parsed === null ? "null" : Array.isArray(parsed) ? "array" : typeof parsed },
      { label: "First properties or indices", value: properties.join(", ") || "None" }];
    if (query) {
      const found = readJsonPointer(parsed, query);
      manifest.findings.push({ label: "JSON Pointer", value: found === undefined ? "Value is missing" : JSON.stringify(found).slice(0, 360) });
      manifest.limitations.push("JSON parsing displays the last value for duplicate property names. Resolve duplicate keys before submitting.");
    }
  } else if (ext === "ipynb") {
    manifest.findings = notebookFindings(JSON.parse(content()));
    manifest.limitations.push("Stored outputs were produced outside Rubric. Notebook code and attachments are never run.");
  } else if (["png", "jpg", "jpeg"].includes(ext)) {
    manifest.findings = inspectImage(bytes, ext);
    manifest.limitations.push("Image header inspection does not establish authenticity, OCR text, or the validity of all pixel data.");
  } else throw new Error("Choose a CSV, JSON, IPYNB, PNG, or JPEG file.");
  return manifest;
}
