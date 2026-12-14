"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { artifactLimit, artifactManifest, buildArtifactManifest, type Manifest } from "@/lib/artifact-data";
import { publicRepository } from "@/lib/public-demo";

export default function EvidenceLab() {
  const [report, setReport] = useState<Manifest | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const file = data.get("artifact");
    setReport(null);
    setError("");
    if (!(file instanceof File) || !file.size || file.size > artifactLimit) {
      setError("Choose a file from 1 byte to 1 MB.");
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const query = String(data.get("pointer")).trim();
      const extension = file.name.split(".").at(-1)?.toLowerCase();
      if (extension === "xlsx") {
        const manifest = buildArtifactManifest(file.name, bytes);
        const { inspectWorkbook } = await import("@/lib/workbook-artifact");
        manifest.findings = inspectWorkbook(bytes, query);
        manifest.limitations.push("Workbook links and macros are ignored. Stored formulas and cached values are inspected without recalculating them.");
        setReport(manifest);
      } else if (extension === "pdf") {
        const manifest = buildArtifactManifest(file.name, bytes);
        const { inspectPdf } = await import("@/lib/pdf-artifact");
        const result = await inspectPdf(bytes, query);
        setReport({ ...manifest, findings: result.findings, limitations: [...manifest.limitations, ...result.limitations] });
      } else setReport(artifactManifest(file.name, bytes, query));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not inspect this artifact.");
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rubric-evidence-" + report.sha256.slice(0, 12) + ".json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="wrap dash">
    <DashboardHeader label="ARTIFACT VALIDATION" title="Evidence Lab" description="Inspect files in your browser and export a SHA-256 manifest. Files stay on this device.">
      <Link className="button outline" href="/workbench">Open Race Engineer</Link>
    </DashboardHeader>
    <div className="dash-grid">
      <section className="panel form">
        <h2>Inspect a file</h2>
        <p>Supported formats include CSV, XLSX, JSON, PDF, Jupyter Notebook, PNG and JPEG. Maximum size is 1 MB.</p>
        <form className="form" onSubmit={inspect}>
          <label>Evidence file<input type="file" name="artifact" accept=".csv,.xlsx,.json,.pdf,.ipynb,.png,.jpg,.jpeg" required /></label>
          <label>Search PDF text, a JSON Pointer or a workbook cell (optional)<input name="pointer" maxLength={240} /></label>
          <button className="button primary" type="submit" disabled={busy}>{busy ? "Inspecting…" : "Inspect locally"}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        <a href={publicRepository + "/blob/main/docs/EVIDENCE_ENGINE.md"}>Read the local OCR and isolated website instructions</a>
        <h3>Use CSV in sealed criteria</h3>
        <p>Enter the original CSV text as the submission. The rubric may use exact column names, uniqueness, a minimum row count or an inclusive numeric range.</p>
        <ul>
          <li><code>CSV columns: id, score</code></li>
          <li><code>CSV rows: at least 3</code></li>
          <li><code>CSV unique: id</code></li>
          <li><code>CSV range: score 0 to 100</code></li>
        </ul>
      </section>
      <section className="panel form" aria-live="polite">
        <h2>Evidence manifest</h2>
        {report ? <>
          <p>{report.source} · {report.adapter}</p>
          <code className="artifact-digest">{report.sha256}</code>
          <dl>
            {report.findings.map(({ label, value }, index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <ul>{report.limitations.map(limit => <li key={limit}>{limit}</li>)}</ul>
          <button className="button outline" type="button" onClick={download}>Download manifest JSON</button>
        </> : <p>Inspect a supported file to see its digest and validation findings.</p>}
      </section>
    </div>
  </div>;
}
