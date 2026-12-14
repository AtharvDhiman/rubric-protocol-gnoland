"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { EvidencePipelineViz } from "@/components/Visualizations";
import { WalletWebButton } from "@/components/WalletWebButton";
import { artifactLimit, artifactManifest, buildArtifactManifest, type Manifest } from "@/lib/artifact-data";
import type { OcrResult } from "@/lib/ocr-browser";
import { publicRepository } from "@/lib/public-demo";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";

type AvailabilityReport = {
  taskId: string;
  onChain: { found: boolean; rubricCommitted: boolean; submissionCommitted: boolean; verdictCommitted: boolean };
  database: { available: boolean; evidenceRecords: number; manifestCount: number; missingCommitments: string[] };
  archive: { exportSupported: boolean; importHashVerified: boolean };
  externalReplication: {
    adapter: string;
    configured: boolean;
    replicatedPublicCount: number;
    lastVerifiedAt: number | null;
    note: string;
  };
};

export default function EvidenceLab() {
  const session = useWalletWebSession();
  const [report, setReport] = useState<Manifest | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{ pct: number; label: string } | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [visionConsent, setVisionConsent] = useState(false);
  const [visionResult, setVisionResult] = useState<string>("");
  const [availability, setAvailability] = useState<AvailabilityReport | null>(null);
  const [archiveTaskId, setArchiveTaskId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ocrAbortRef = useRef<AbortController | null>(null);

  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const file = data.get("artifact");
    setReport(null);
    setOcrResult(null);
    setVisionResult("");
    setError("");
    if (!(file instanceof File) || !file.size || file.size > artifactLimit) {
      setError("Choose a file from 1 byte to 1 MB.");
      return;
    }
    setSelectedFile(file);
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const query = String(data.get("pointer")).trim();
      const extension = file.name.split(".").at(-1)?.toLowerCase();
      if (extension === "xlsx") {
        const manifest = buildArtifactManifest(file.name, bytes);
        const { inspectWorkbookDetailed } = await import("@/lib/workbook-artifact");
        const detailed = inspectWorkbookDetailed(bytes, query);
        manifest.findings = detailed.findings;
        manifest.checks = detailed.checks;
        manifest.limitations.push(
          "Workbook links and macros are ignored. Stored formulas and cached values are inspected without recalculating them.",
        );
        setReport(manifest);
      } else if (extension === "pdf") {
        const manifest = buildArtifactManifest(file.name, bytes);
        const { inspectPdf } = await import("@/lib/pdf-artifact");
        const result = await inspectPdf(bytes, query);
        setReport({
          ...manifest,
          findings: result.findings,
          checks: result.checks,
          limitations: [...manifest.limitations, ...result.limitations],
        });
      } else {
        setReport(artifactManifest(file.name, bytes, query));
      }
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not inspect this artifact.");
    } finally {
      setBusy(false);
    }
  }

  async function startBrowserOcr() {
    if (!selectedFile || busy) return;
    setError("");
    setOcrResult(null);
    const controller = new AbortController();
    ocrAbortRef.current = controller;
    setBusy(true);
    try {
      const { runBrowserOcr } = await import("@/lib/ocr-browser");
      const res = await runBrowserOcr(selectedFile, {
        signal: controller.signal,
        onProgress: (pct, label) => setOcrProgress({ pct, label }),
      });
      setOcrResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Browser OCR failed or was cancelled.");
    } finally {
      ocrAbortRef.current = null;
      setOcrProgress(null);
      setBusy(false);
    }
  }

  function cancelOcr() {
    ocrAbortRef.current?.abort();
  }

  async function runGeminiVision() {
    if (!selectedFile || !visionConsent || busy) return;
    const ext = selectedFile.name.split(".").at(-1)?.toLowerCase() ?? "";
    const mimeType = ext === "png" ? "image/png" : "image/jpeg";
    setBusy(true);
    setError("");
    try {
      const bytes = new Uint8Array(await selectedFile.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const base64Data = btoa(bin);
      const res = await requestJson<{ vision: { summary?: string } }>("/api/v2/vision", {
        payload: { consent: true, mimeType, base64Data },
      });
      setVisionResult(res.vision?.summary ?? JSON.stringify(res.vision));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gemini Vision is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function checkAvailability(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!archiveTaskId.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await requestJson<AvailabilityReport>(
        "/api/v2/evidence/manifests?task=" + encodeURIComponent(archiveTaskId.trim()),
      );
      setAvailability(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive status lookup failed.");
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

  const isImage = report && ["png", "jpg", "jpeg"].includes(report.evidenceType);

  return (
    <div className="wrap dash">
      <DashboardHeader
        label="PHASE 8, 9, 10 & 13 · UNIVERSAL EVIDENCE"
        title="Evidence Lab"
        description="Inspect artifacts locally, run Web Worker OCR, manage consent-gated Gemini vision, verify remote endpoints safely, and check replication availability."
      >
        <div className="actions">
          <WalletWebButton session={session} />
          <Link className="button outline" href="/workbench">
            Open Race Engineer
          </Link>
        </div>
      </DashboardHeader>

      <EvidencePipelineViz
        sha256={report?.sha256}
        adapterVersion={report?.adapterVersion}
        ocrUsed={Boolean(ocrResult)}
        visionUsed={Boolean(visionResult)}
        privacy={report?.privacy}
        availability={report?.availability}
      />

      <div className="dash-grid" style={{ marginTop: 18 }}>
        <section className="panel form">
          <h2>Inspect Local Artifact (Manifest v2)</h2>
          <p>Supported: CSV, XLSX, JSON, PDF, Jupyter Notebook, PNG, JPEG (max 1 MB). Processing stays local by default.</p>
          <form className="form" onSubmit={inspect}>
            <label>
              Evidence file
              <input type="file" name="artifact" accept=".csv,.xlsx,.json,.pdf,.ipynb,.png,.jpg,.jpeg" required />
            </label>
            <label>
              Search PDF text, a JSON Pointer, CSV rule or workbook cell (optional)
              <input name="pointer" maxLength={240} />
            </label>
            <button className="button primary" type="submit" disabled={busy}>
              {busy ? "Inspecting…" : "Inspect locally"}
            </button>
          </form>

          {isImage && (
            <div className="viz-card">
              <h3>Browser OCR &amp; Optional Vision</h3>
              <p className="muted">
                Local Tesseract Web Worker OCR processes PNG/JPEG offline in your browser without uploading files.
              </p>
              <div className="actions">
                <button type="button" className="button outline" disabled={busy} onClick={() => void startBrowserOcr()}>
                  Extract Text (Local Web Worker OCR)
                </button>
                {ocrProgress && (
                  <button type="button" className="button outline" onClick={cancelOcr}>
                    Cancel ({ocrProgress.pct}%)
                  </button>
                )}
              </div>
              {ocrProgress && (
                <div className="viz-track" role="progressbar" aria-valuenow={ocrProgress.pct} aria-valuemin={0} aria-valuemax={100}>
                  <span style={{ width: `${ocrProgress.pct}%` }} />
                </div>
              )}
              {ocrResult && (
                <div className="panel">
                  <strong>Extracted OCR Text (Confidence {ocrResult.confidence}% · {ocrResult.durationMs} ms)</strong>
                  <pre className="submission">{ocrResult.text || "(No readable text detected)"}</pre>
                  <small className="muted">
                    OCR extracts visible pixels only; it does not establish screenshot authenticity.
                  </small>
                </div>
              )}
              <label className="check-inline">
                <input type="checkbox" checked={visionConsent} onChange={(e) => setVisionConsent(e.target.checked)} />
                Explicitly consent to send this image to Gemini Vision (signed-in wallet + free quota)
              </label>
              <button
                type="button"
                className="button outline"
                disabled={busy || !visionConsent}
                onClick={() => void runGeminiVision()}
              >
                Run Consent-Gated Gemini Vision (Advisory)
              </button>
              {visionResult && (
                <div className="panel">
                  <strong>Advisory Model Interpretation (Not Authenticity Proof)</strong>
                  <p>{visionResult}</p>
                </div>
              )}
            </div>
          )}

          {error && <p className="message fault" role="alert">{error}</p>}
          <a href={publicRepository + "/blob/main/docs/EVIDENCE_ENGINE.md"}>Read Evidence Engine docs</a>
        </section>

        <section className="panel form" aria-live="polite">
          <h2>Version 2 Evidence Manifest</h2>
          {report ? (
            <>
              <div className="badge-row">
                <span className="pill lime">v{report.version}</span>
                <span className="pill">{report.verificationPolicy}</span>
                <span className="pill">{report.privacy}</span>
                <span className="pill">{report.availability}</span>
              </div>
              <p>
                {report.source} · {report.adapterVersion}
              </p>
              <code className="artifact-digest">{report.sha256}</code>
              <dl>
                {report.findings.map(({ label, value }, index) => (
                  <div key={index}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {report.checks && report.checks.length > 0 && (
                <div>
                  <h3>Deterministic Rule Checks</h3>
                  <ul>
                    {report.checks.map((c, idx) => (
                      <li key={idx}>
                        <strong>[{c.status.toUpperCase()}]</strong> {c.rule} — {c.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <ul>
                {report.limitations.map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
              <button className="button outline" type="button" onClick={download}>
                Download manifest JSON
              </button>
            </>
          ) : (
            <p>Inspect a supported artifact to generate a canonical SHA-256 v2 manifest.</p>
          )}
        </section>
      </div>

      <div className="dash-grid" style={{ marginTop: 18 }}>
        <section className="panel form">
          <h2>Safe Website, REST API &amp; Browser Verification Runners</h2>
          <p className="muted">
            Remote inspections enforce SSRF DNS rebinding protection, block private/reserved/metadata IPv4/IPv6 ranges,
            disable arbitrary redirects and local credentials, and run in bounded isolated contexts.
          </p>
          <pre className="submission">
            {`# Isolated HTTPS REST API / website check\nnpx tsx scripts/inspect-remote-evidence.mts https://example.com/health --mode=rest-api --pointer=/status --expect=ok\n\n# Isolated headless Chromium check (title, WCAG, console errors, overflow)\nnpx tsx scripts/inspect-browser-evidence.mts https://example.com --text="Example Domain"`}
          </pre>
        </section>

        <section className="panel form">
          <h2>Availability &amp; Portable Archive Replication</h2>
          <form className="form" onSubmit={checkAvailability}>
            <label>
              Task ID or Manifest Key
              <input
                value={archiveTaskId}
                onChange={(e) => setArchiveTaskId(e.target.value)}
                placeholder="32-char bounty ID or github:owner/repo"
              />
            </label>
            <button type="submit" className="button outline" disabled={busy}>
              Inspect availability status
            </button>
          </form>
          {availability && (
            <div className="panel">
              <div className="badge-row">
                <span className="pill lime">Chain: {availability.onChain.found ? "Anchored" : "Local/External"}</span>
                <span className="pill">DB Records: {availability.database.evidenceRecords}</span>
                <span className="pill">Manifests: {availability.database.manifestCount}</span>
                <span className="pill">
                  IPFS ({availability.externalReplication.adapter}):{" "}
                  {availability.externalReplication.configured ? "Configured" : "Local Archive Mode"}
                </span>
              </div>
              <p className="muted" style={{ marginTop: 8 }}>
                {availability.externalReplication.note}
              </p>
              <a
                className="button outline"
                href={`/api/v2/evidence/manifests?task=${encodeURIComponent(availability.taskId)}&export=1`}
                download={`rubric-archive-${availability.taskId}.json`}
              >
                Export Hash-Verified Archive
              </a>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
