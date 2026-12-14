import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import type { Finding, ManifestCheck } from "./artifact-data";

GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

export async function inspectPdf(
  data: Uint8Array,
  query: string,
): Promise<{ findings: Finding[]; checks: ManifestCheck[]; limitations: string[]; likelyScanned: boolean }> {
  if (new TextDecoder().decode(data.subarray(0, 5)) !== "%PDF-") throw new Error("The PDF file signature is invalid.");
  const task = getDocument({
    data,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    enableXfa: false,
    stopAtErrors: true,
  });
  let timer: ReturnType<typeof setTimeout>;
  async function collect() {
    const doc = await task.promise;
    if (doc.numPages > 25) throw new Error("Use a PDF with at most 25 pages.");
    const found: string[] = [];
    let length = 0;
    for (let i = 1; i <= doc.numPages && length < 60_000; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      const current = text.items.map((item) => ("str" in item ? item.str : "")).join(" ").slice(0, 60_000 - length);
      found.push(current);
      length += current.length;
    }
    const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
    const text = found.join("\n");
    const normalizedText = text.normalize("NFC").toLowerCase();
    const charsPerPage = doc.numPages > 0 ? Math.round(text.trim().length / doc.numPages) : 0;
    const likelyScanned = doc.numPages > 0 && charsPerPage < 40;
    const lineCount = text.split(/\n+/).filter((l) => l.trim().length > 0).length;

    const findings: Finding[] = [
      { label: "Pages", value: doc.numPages },
      { label: "Extracted characters", value: length },
      { label: "Avg chars per page", value: charsPerPage },
      { label: "Scanned-document detection", value: likelyScanned ? "Low text-layer density (likely scanned; run Browser OCR)" : "Text layer present" },
      { label: "Text sample", value: text.trim().slice(0, 360) || "No text layer found" },
      { label: "Non-empty page segments", value: lineCount },
    ];
    for (const key of ["Title", "Author", "Creator", "CreationDate"]) {
      const value = (info as Record<string, unknown>)?.[key];
      if (typeof value === "string" && value) findings.push({ label: key, value: value.slice(0, 160) });
    }

    const checks: ManifestCheck[] = [];
    if (query) {
      const terms = query
        .split(/(?:\s+&&\s+|;)/)
        .map((t) => t.trim())
        .filter(Boolean);
      const missingTerms = terms.filter((t) => !normalizedText.includes(t.normalize("NFC").toLowerCase()));
      const passed = terms.length > 0 && missingTerms.length === 0;
      findings.push({
        label: "Requested text / sections",
        value: passed ? "Found in the checked text layer" : `Missing: ${missingTerms.join(", ")}`,
      });
      checks.push({
        rule: `PDF contains: ${query}`,
        status: likelyScanned && !passed ? "uncertain" : passed ? "pass" : "fail",
        detail: passed
          ? `Matched ${terms.length} required term(s) in PDF text layer.`
          : likelyScanned
            ? "Text layer is sparse; verify using Browser OCR on rendered pages."
            : `Missing from checked text layer: ${missingTerms.join(", ")}`,
      });
    }
    return {
      findings,
      checks,
      likelyScanned,
      limitations: [
        "Checks use at most 60,000 characters from the document text layer. Scanned PDFs require rendering/OCR. Metadata is self-reported.",
      ],
    };
  }
  try {
    return await Promise.race([
      collect(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("PDF inspection exceeded 12 seconds.")), 12000);
      }),
    ]);
  } finally {
    clearTimeout(timer!);
    void task.destroy().catch(() => undefined);
  }
}
