import { Unzip, UnzipInflate } from "fflate";
import { csvNumber, type Finding, type ManifestCheck } from "./artifact-data";

const limit = 2_000_000;
const entryPattern = /^(?:xl\/workbook\.xml|xl\/sharedStrings\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/worksheets\/sheet[0-9]{1,4}\.xml|xl\/vbaProject\.bin|xl\/externalLinks\/.+)$/;
const spreadsheetNS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

function workbookEntries(data: Uint8Array) {
  if (data[0] !== 0x50 || data[1] !== 0x4b || data[2] !== 3 || data[3] !== 4) throw new Error("Choose a plain XLSX archive.");
  const entries = new Map<string, string>();
  const seen = new Set<string>();
  let hasMacros = false;
  let hasExternalLinks = false;
  let expanded = 0;
  let count = 0;
  const archive = new Unzip((file) => {
    count++;
    if (count > 160 || file.name.length > 160) throw new Error("Workbook exceeds the archive limits.");
    if (file.name === "xl/vbaProject.bin") {
      hasMacros = true;
      return;
    }
    if (file.name.startsWith("xl/externalLinks/")) {
      hasExternalLinks = true;
      return;
    }
    if (!entryPattern.test(file.name)) return;
    if (seen.has(file.name) || (file.originalSize ?? 0) > limit) throw new Error("Unsupported workbook entries.");
    seen.add(file.name);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const chunks: string[] = [];
    file.ondata = (error, bytes, last) => {
      if (error) throw new Error("Workbook compression is invalid.");
      expanded += bytes.length;
      if (expanded > limit) throw new Error("Workbook XML exceeds the 2 MB expansion limit.");
      chunks.push(decoder.decode(bytes, { stream: !last }));
      if (last) entries.set(file.name, chunks.join(""));
    };
    file.start();
  });
  archive.register(UnzipInflate);
  for (let offset = 0; offset < data.length; offset += 4096)
    archive.push(data.subarray(offset, offset + 4096), offset + 4096 >= data.length);
  return { entries, hasMacros, hasExternalLinks };
}

function xml(source: string | undefined) {
  if (!source || /<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error("Workbook XML is missing or unsupported.");
  const doc = new DOMParser().parseFromString(source, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Workbook XML is invalid.");
  return doc;
}

const nodes = (element: Element | Document, tag: string) => Array.from(element.getElementsByTagNameNS(spreadsheetNS, tag));

export function inspectWorkbook(bytes: Uint8Array, query: string): Finding[] {
  return inspectWorkbookDetailed(bytes, query).findings;
}

export function inspectWorkbookDetailed(
  bytes: Uint8Array,
  query: string,
): { findings: Finding[]; checks: ManifestCheck[] } {
  const { entries, hasMacros, hasExternalLinks } = workbookEntries(bytes);
  const workbook = xml(entries.get("xl/workbook.xml"));
  const relations = xml(entries.get("xl/_rels/workbook.xml.rels"));
  const sheetNodes = nodes(workbook, "sheet");
  if (!sheetNodes.length || sheetNodes.length > 12) throw new Error("Validate workbooks with one to twelve worksheets.");
  const relEntries = Array.from(relations.getElementsByTagNameNS("*", "Relationship"));
  const externalRel = relEntries.some((entry) => entry.getAttribute("TargetMode") === "External");
  const links = new Map(
    relEntries
      .filter((entry) => entry.getAttribute("Type")?.endsWith("/worksheet") && entry.getAttribute("TargetMode") !== "External")
      .map((entry) => [entry.getAttribute("Id"), (entry.getAttribute("Target") ?? "").replace(/^\/?xl\//, "")]),
  );
  const shared = entries.has("xl/sharedStrings.xml")
    ? nodes(xml(entries.get("xl/sharedStrings.xml")), "si").map((value) =>
        nodes(value, "t").map((text) => text.textContent).join(""),
      )
    : [];
  const report: Finding[] = [];
  const checks: ManifestCheck[] = [];

  if (hasMacros) report.push({ label: "Macro binary", value: "xl/vbaProject.bin detected and ignored (never executed)" });
  if (hasExternalLinks || externalRel) {
    report.push({ label: "External workbook links", value: "Detected and ignored (external links are never resolved)" });
  }

  const sheetNames: string[] = [];
  for (const sheet of sheetNodes) {
    const name = sheet.getAttribute("name")?.slice(0, 80) || "Unnamed sheet";
    sheetNames.push(name);
    const mapping = links.get(sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id"));
    if (!mapping || !/^worksheets\/sheet[0-9]{1,4}\.xml$/.test(mapping))
      throw new Error("Workbook references an unsupported sheet path.");
    const document = xml(entries.get("xl/" + mapping));
    const rows = nodes(document, "row");
    const cells = nodes(document, "c");
    if (rows.length > 2001 || cells.length > 16000) throw new Error("Worksheet exceeds the row or cell limit.");
    function cellValue(cell: Element) {
      const value = nodes(cell, "v")[0]?.textContent ?? "";
      if (cell.getAttribute("t") === "s" && /^(0|[1-9]\d*)$/.test(value)) return shared[Number(value)] ?? "";
      if (cell.getAttribute("t") === "inlineStr") return nodes(cell, "t").map((text) => text.textContent).join("");
      return value;
    }
    const header = rows.length ? nodes(rows[0], "c").map(cellValue).filter(Boolean).slice(0, 32) : [];
    const expected = rows.length ? nodes(rows[0], "c").filter((cell) => cellValue(cell).trim()).length : 0;
    const uneven = rows.slice(1).filter((row) => nodes(row, "c").filter((cell) => cellValue(cell).trim()).length !== expected).length;
    const rowStrings = rows.slice(1).map((row) => JSON.stringify(nodes(row, "c").map(cellValue)));
    const duplicateRows = rowStrings.length - new Set(rowStrings).size;
    const formulaNodes = nodes(document, "f");
    const cachedSamples = cells
      .filter((c) => nodes(c, "f").length > 0)
      .slice(0, 5)
      .map((c) => `${c.getAttribute("r") ?? "?"}=${cellValue(c) || "uncached"}`);
    const numericValues = rows
      .slice(1)
      .flatMap((row) => nodes(row, "c").map((c) => csvNumber(cellValue(c))))
      .filter((v): v is number => v !== null);
    const aggSummary = numericValues.length
      ? `min ${Math.min(...numericValues)} · max ${Math.max(...numericValues)} · sum ${numericValues.reduce((a, b) => a + b, 0).toPrecision(8)}`
      : "No numeric data cells";

    report.push({
      label: name,
      value: `${Math.max(0, rows.length - 1)} data rows · ${cells.length} cells · ${formulaNodes.length} stored formulas · ${uneven} rows with a different populated-cell count · ${duplicateRows} duplicate rows`,
    });
    report.push({ label: `${name} first-row labels`, value: header.join(", ").slice(0, 360) || "None" });
    report.push({ label: `${name} numeric summary`, value: aggSummary });
    if (cachedSamples.length) {
      report.push({ label: `${name} cached formula values`, value: cachedSamples.join(", ") });
    }
    if (/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(query)) {
      const cell = cells.find((candidate) => candidate.getAttribute("r") === query);
      report.push({ label: `${name} ${query}`, value: cell ? cellValue(cell).slice(0, 360) || "Empty" : "Cell absent" });
    }
  }

  if (query.startsWith("sheet:")) {
    const targetSheet = query.slice(6).trim();
    const matched = sheetNames.includes(targetSheet);
    checks.push({
      rule: query,
      status: matched ? "pass" : "fail",
      detail: matched ? `Worksheet '${targetSheet}' exists.` : `Worksheet '${targetSheet}' not found.`,
    });
  }
  return { findings: report, checks };
}
