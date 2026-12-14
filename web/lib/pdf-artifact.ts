import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import type { Finding } from "./artifact-data";

GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

export async function inspectPdf(data: Uint8Array, query: string): Promise<{ findings: Finding[]; limitations: string[] }> {
  if (new TextDecoder().decode(data.subarray(0, 5)) !== "%PDF-") throw new Error("The PDF file signature is invalid.");
  const task = getDocument({ data, useWasm: false, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false,
    enableXfa: false, stopAtErrors: true });
  let timer: ReturnType<typeof setTimeout>;
  async function collect() {
    const doc = await task.promise;
    if (doc.numPages > 25) throw new Error("Use a PDF with at most 25 pages.");
    const found: string[] = [];
    let length = 0;
    for (let i = 1; i <= doc.numPages && length < 60_000; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      const current = text.items.map(item => ("str" in item ? item.str : "")).join(" ").slice(0, 60_000 - length);
      found.push(current);
      length += current.length;
    }
    const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
    const text = found.join("\n");
    const findings: Finding[] = [
      { label: "Pages", value: doc.numPages },
      { label: "Extracted characters", value: length },
      { label: "Text sample", value: text.trim().slice(0, 360) || "No text layer found" },
    ];
    for (const key of ["Title", "Author", "Creator", "CreationDate"]) {
      const value = (info as Record<string, unknown>)?.[key];
      if (typeof value === "string" && value) findings.push({ label: key, value: value.slice(0, 160) });
    }
    if (query) findings.push({ label: "Requested text", value: text.normalize("NFC").toLowerCase().includes(query.normalize("NFC").toLowerCase())
      ? "Found in the checked text layer" : "Missing from the checked text layer" });
    return { findings, limitations: ["Checks use at most 60,000 characters from the document text layer. Scanned documents require external OCR. Metadata is self-reported."] };
  }
  try {
    return await Promise.race([
      collect(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("PDF inspection exceeded 12 seconds.")), 12000); }),
    ]);
  } finally {
    clearTimeout(timer!);
    void task.destroy().catch(() => undefined);
  }
}
