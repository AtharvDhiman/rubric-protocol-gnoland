"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { EvidencePipelineViz } from "@/components/Visualizations";
import { WalletWebButton } from "@/components/WalletWebButton";
import { artifactLimit, artifactManifest, buildArtifactManifest, type Manifest } from "@/lib/artifact-data";
import { hashPattern, idPattern } from "@/lib/circuit";
import { sha256Bytes, stableStringify, toHex } from "@/lib/hash";
import type { PortableArchive } from "@/lib/server/replication";
import type { OcrResult } from "@/lib/ocr-browser";
import { publicRepository, scopedHref } from "@/lib/public-demo";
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
  const { api, prefix } = useRealmPaths();
  const session = useWalletWebSession();
  const [report, setReport] = useState<Manifest | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{ pct: number; label: string } | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [visionApproval, setVisionApproval] = useState<string | null>(null);
  const visionConsent = Boolean(session.wallet && session.wallet === visionApproval);
  const [visionResult, setVisionResult] = useState<string>("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ocrAbortRef = useRef<AbortController | null>(null);

  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const file = data.get("artifact");
    setVisionApproval(null);
    setSelectedFile(null);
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
    if (!selectedFile || !visionConsent || busy || session.busy) return;
    const ext = selectedFile.name.split(".").at(-1)?.toLowerCase() ?? "";
    const mimeType = ext === "png" ? "image/png" : "image/jpeg";
    setBusy(true);
    setError("");
    setVisionApproval(null);
    try {
      const bytes = new Uint8Array(await selectedFile.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const base64Data = btoa(bin);
      const res = await requestJson<{ vision: { summary?: string } }>(api + "/vision", {
        payload: { consent: true, mimeType, base64Data },
      });
      setVisionResult(res.vision?.summary ?? JSON.stringify(res.vision));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gemini Vision is unavailable.");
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
        label="UNIVERSAL EVIDENCE"
        title="Evidence Lab"
        description="Inspect files in your browser, save a private report or restore an evidence archive for a bounty."
      >
        <div className="actions">
          <WalletWebButton session={session} />
          <Link className="button outline" href={prefix + "/workbench"}>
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
              <input type="file" name="artifact" accept=".csv,.xlsx,.json,.pdf,.ipynb,.png,.jpg,.jpeg" required disabled={busy}
                onChange={() => {
                  setSelectedFile(null); setReport(null); setVisionApproval(null);
                  setOcrResult(null); setVisionResult(""); setError("");
                }} />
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
                <div className="viz-track" role="progressbar" aria-label="Text extraction" aria-valuenow={ocrProgress.pct} aria-valuemin={0} aria-valuemax={100}>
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
                <input type="checkbox" checked={visionConsent} disabled={!session.wallet || session.busy || busy}
                  onChange={(e) => setVisionApproval(e.target.checked ? session.wallet : null)} />
                Explicitly consent to send this image to Gemini Vision (signed-in wallet + free quota)
              </label>
              <button
                type="button"
                className="button outline"
                disabled={busy || session.busy || !visionConsent}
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
            {`# Isolated HTTPS REST API / website check\nnpx tsx scripts/inspect-remote-evidence.mts https://rubric-protocol-gnoland.vercel.app/api/circuit/health --mode=rest-api --pointer=/network --expect=onyx-1\n\n# Isolated headless Chromium check (title, WCAG, console errors, overflow)\nnpx tsx scripts/inspect-browser-evidence.mts https://example.com --text="Example Domain"`}
          </pre>
        </section>

        <EvidenceArchive key={session.wallet ?? "anonymous"} report={report} wallet={session.wallet} pending={session.busy || busy} />
      </div>
    </div>
  );
}


const byteLength = (data: unknown) => new TextEncoder().encode(JSON.stringify(data)).byteLength;

async function inspectArchive(file: File, task: string): Promise<PortableArchive> {
  if (!file.size || file.size > 2_000_000) throw new Error("Choose a JSON archive up to 2 MB.");
  const archive = JSON.parse(await file.text());
  if (!archive || archive.version !== 2 || !idPattern.test(task) || archive.taskId !== task ||
    !hashPattern.test(archive.archiveDigest) || !Array.isArray(archive.entries) || !Array.isArray(archive.manifests) ||
    archive.entries.length > 50 || archive.manifests.length > 50 ||
    archive.manifests.some((m: PortableArchive["manifests"][number]) =>
      !m || !["public", "private", "restricted"].includes(m.privacy) || typeof m.evidenceId !== "string"))
    throw new Error("Choose a version 2 archive for this exact bounty ID.");
  const { version, taskId, entries, manifests } = archive;
  const digest = toHex(sha256Bytes(stableStringify({ version, taskId, entries, manifests })));
  if (digest !== archive.archiveDigest) throw new Error("The archive digest does not match. Nothing was uploaded.");
  if (byteLength({ action: "import", archive, publishPublic: manifests.some((m: { privacy: string }) => m.privacy === "public") }) > 2_000_000)
    throw new Error("The restore request exceeds 2 MB.");
  return archive;
}

function EvidenceArchive({ report, wallet, pending }: { report: Manifest | null; wallet: string | null; pending: boolean }) {
  const { api, prefix } = useRealmPaths();
  const archiveEndpoint = api + "/evidence/manifests";
  const [task, setTask] = useState("");
  const [availability, setAvailability] = useState<AvailabilityReport | null>(null);
  const [archive, setArchive] = useState<PortableArchive | null>(null);
  const [allowPublic, setAllowPublic] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const busy = working || pending;
  const bounty = idPattern.test(task);
  const editable = Boolean(wallet && bounty && !busy);
  const publicCount = archive?.manifests.filter(m => m.privacy === "public").length ?? 0;
  const url = archiveEndpoint + "?task=" + encodeURIComponent(task);

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setWorking(true);
    setError("");
    setNotice("");
    try { await operation(); }
    catch (err) {
      setError(err instanceof SyntaxError ? "Choose a valid JSON archive." :
        err instanceof Error ? err.message : "The archive operation failed.");
    } finally { setWorking(false); }
  }

  async function saveReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!report || !editable) return;
    const form = event.currentTarget;
    if (!new FormData(form).has("consent")) return;
    await run(async () => {
      const { evidenceId, sha256, evidenceType, source, adapterVersion, verificationPolicy, findings, checks, limitations } = report;
      const manifest = { evidenceId, sha256, evidenceType, source, adapterVersion, verificationPolicy,
        findings, checks, limitations, privacy: "private" };
      const payload = { action: "save", task, manifest };
      if (byteLength(payload) > 64_000) throw new Error("This report exceeds 64 KB. Download the local manifest instead.");
      const result = await requestJson<{ saved: boolean; evidenceId: string }>(archiveEndpoint, { payload });
      if (!result.saved || result.evidenceId !== evidenceId) throw new Error("Unable to confirm the saved report.");
      form.reset();
      setAvailability(null);
      setNotice("Private manifest saved for " + task + ". The original file stayed on this device.");
    });
  }

  async function restore() {
    if (!archive || !editable || archive.taskId !== task || (publicCount && !allowPublic)) return;
    await run(async () => {
      const result = await requestJson<{ restoredEntries: number; restoredManifests: number; archiveDigest: string }>(
        archiveEndpoint, { payload: { action: "import", archive, publishPublic: publicCount > 0 && allowPublic } },
      );
      if (result.archiveDigest !== archive.archiveDigest) throw new Error("Unable to confirm the restored digest.");
      setNotice(`Restored ${result.restoredEntries} evidence records and ${result.restoredManifests} manifests. Existing records were preserved.`);
      setAvailability(null);
      setArchive(null);
      setAllowPublic(false);
    });
  }

  return <section className="panel form">
    <h2>Evidence archives</h2>
    <p>Public exports contain only public manifests. Sign in as the creator or worker to manage a bounty’s evidence and your private reports.</p>
    <form className="form" onSubmit={event => {
      event.preventDefault();
      if (task) void run(async () => setAvailability(await requestJson<AvailabilityReport>(url)));
    }}>
      <label>Task ID or manifest key
        <input value={task} required maxLength={64} disabled={working} placeholder="32-character bounty ID or github:owner/repo"
          onChange={e => {
            setTask(e.target.value.trim()); setArchive(null); setAvailability(null);
            setError(""); setNotice(""); setAllowPublic(false);
          }} />
      </label>
      <button type="submit" className="button outline" disabled={busy || !task}>Inspect availability status</button>
    </form>
    {availability && availability.taskId === task && <div className="form">
      <p>{availability.onChain.found ? "Bounty found on chain" : "No chain record confirmed"} · {availability.database.evidenceRecords} records · {availability.database.manifestCount} visible manifests</p>
      {!!availability.database.missingCommitments.length && <p>Missing evidence for {availability.database.missingCommitments.join(", ")}.</p>}
      <p className="muted">{availability.externalReplication.note}</p>
      <a className="button outline" href={url + "&export=1&public=1"} download="rubric-public-archive.json">Export public archive with SHA-256</a>
      {wallet && bounty && <a className="button outline" href={url + "&export=1"} download={`rubric-archive-${task}.json`}>Export permitted records with SHA-256</a>}
      <small>A digest detects changes to an archive. Use <Link href={scopedHref(prefix, "/proof")}>Proof Explorer</Link> to check a settlement.</small>
    </div>}
    {report && <form key={task + report.sha256} className="form" onSubmit={saveReport}>
      <h3>Save a private manifest</h3>
      <label className="check-inline">
        <input type="checkbox" name="consent" required disabled={!editable} />
        Store the filename, digest, findings and checks for {report.source} in this bounty’s database. Findings can include extracted content.
      </label>
      <button type="submit" className="button outline" disabled={!editable}>Save private manifest</button>
    </form>}
    <label>Restore an archive for this bounty
      <input key={task} type="file" accept=".json,application/json" disabled={!editable} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        setArchive(null);
        setAllowPublic(false);
        if (file) void run(async () => setArchive(await inspectArchive(file, task)));
      }} />
      <small>Enter a 32-character bounty ID and sign in to save or restore. The archive is previewed locally before upload.</small>
    </label>
    {archive && <div className="form">
      <strong>Local preview · {archive.entries.length} evidence records · {archive.manifests.length} manifests</strong>
      <code>{archive.archiveDigest}</code>
      <p>The file matches its included digest. Only restore an archive you trust. The server checks evidence against confirmed commitments.</p>
      <details><summary>Review archive contents</summary><pre className="submission">{JSON.stringify(archive)}</pre></details>
      {publicCount > 0 && <label className="check-inline">
        <input type="checkbox" checked={allowPublic} onChange={e => setAllowPublic(e.target.checked)} disabled={busy} />
        I reviewed and authorize publishing {publicCount} public manifests for this bounty.
      </label>}
      <button type="button" className="button primary" onClick={() => void restore()}
        disabled={!editable || (publicCount > 0 && !allowPublic)}>Upload and restore archive</button>
    </div>}
    {working && <p role="status">Processing evidence…</p>}
    {notice && <p className="message" role="status">{notice}</p>}
    {error && <p className="message fault" role="alert">{error}</p>}
  </section>;
}
