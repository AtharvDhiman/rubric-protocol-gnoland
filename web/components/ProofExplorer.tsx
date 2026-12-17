"use client";

import { proofSearchParams, proofSearchValue } from "@/lib/proof-search";
import { assertRouteNetwork, mainnetNetwork } from "@/lib/realm-paths";
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { onyxV24PanelId, onyxV24Realm } from "@/lib/onyx-v24";
import { onyxV25PanelId } from "@/lib/onyx-v25-panel";
import { matchOnyxRecords, onyxTxURL } from "@/lib/onyx-proofs";
import { OnyxProofs } from "./OnyxProofs";
import { MainnetReceipt } from "./MainnetReceipt";
import { ArrowUpRight, Copy, Download, ExternalLink, FileCheck2, Printer, RefreshCw, ScanLine, Search } from "lucide-react";
import { DashboardHeader } from "./DashboardHeader";
import { RaceReplay } from "./RaceReplay";
import { PanelProgress } from "./PanelProgress";
import { ShareQr } from "./ShareQr";
import { ProofValue } from "./ProofValue";
import styles from "./ProofReceipt.module.css";
import panelStyles from "./PanelProgress.module.css";
import { gnot, parseRubric, type Task } from "@/lib/circuit";
import {
  onyxV25Realm,
  parseBundle,
  receiptURL,
  transfers,
  verifyBundle,
  verifyChainReference,
  verifyQuorumEvidence,
  verifyReviewActivity,
  type EvidenceField,
  type ProofBundle,
} from "@/lib/proof";
import type { VerdictResult } from "@/lib/verifier";
import { quorumTranscriptSchema } from "@/lib/quorum";
import { verifyPanelEvidence } from "@/lib/panel-proof";

const labels = {
  matching: "Matches commitment",
  mismatch: "Commitment mismatch",
  missing: "Evidence missing",
  uncommitted: "Awaiting commitment",
};
const titles = {
  rubric: "Sealed criteria",
  submission: "Work submission",
  hold: "Review hold",
  verdict: "Authorized verdict",
  assessment: "Hold assessment",
  proposal: "Proposed verdict",
  dispute: "Dispute reason",
};
const states = {
  OPEN: "Open",
  SUBMITTED: "Submitted",
  HELD: "Independent review",
  PROPOSED: "Challenge window",
  DISPUTED: "Disputed",
  SETTLED: "Paid",
  REFUNDED: "Refunded",
};

const evidenceSequence: EvidenceField[] = ["rubric", "submission", "proposal", "dispute", "hold", "assessment", "verdict"];

function proofContents(bundle: ProofBundle) {
  return JSON.stringify({ ...bundle, generatedAt: undefined, observedAt: undefined });
}

function decisionLabel(method: Task["method"], evidence: unknown) {
  if (method === "human") return "Independent human review";
  if (method === "panel") return "Reviewer panel decision";
  if (method === "quorum") return "Verifier quorum decision";
  if (method === "expiry") return "Expired escrow";
  if (method === "cancel") return "Canceled bounty";
  if (method !== "ai") return "";
  const result = evidence as Partial<VerdictResult["published"]> | undefined;
  if (result?.metadata?.provider === "deterministic" || result?.metadata?.method === "deterministic") return "Rule-based verdict";
  if (result?.metadata?.method === "hybrid") return "AI and rule-based verdict";
  if (result?.metadata?.method === "model" || result?.metadata?.provider === "gemini" || result?.metadata?.provider === "anthropic")
    return "AI verdict";
  return "Automated verdict";
}

// The original Onyx and mainnet deployments share a package path. Always
// check the chain before selecting an API for a live or imported certificate.
function proofPrefix({ realm, chainId }: ProofBundle["network"]) {
  if (chainId === mainnetNetwork.chainId) return realm === mainnetNetwork.realm ? "/mainnet" : null;
  if (realm === onyxV25Realm) return chainId === "onyx-1" ? "/v25" : null;
  if (realm === onyxV24Realm) return chainId === "onyx-1" ? "/v24" : null;
  return "";
}

export function ProofExplorer({ id, v24 = false, v25 = false, mainnet = false, showOnyx = false, initialQuery = "", showPanelArchive = false }: {
  mainnet?: boolean;
  initialQuery?: string; id?: string; v24?: boolean; v25?: boolean; showOnyx?: boolean; showPanelArchive?: boolean;
}) {
  const prefix = mainnet ? "/mainnet" : v25 ? "/v25" : v24 ? "/v24" : "";
  const [query, setQuery] = useState(initialQuery);
  const [cursor, setCursor] = useState("");
  const [next, setNext] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [activity, setActivity] = useState<{
    paid: number;
    gnot: number;
    counterparties: number;
    posted: number;
    expired: number;
    reviews: number;
  } | null>(null);
  const [snapshot, setSnapshot] = useState<{ bundle: ProofBundle; revision: number } | null>(null);
  const [imported, setImported] = useState<{ bundle: ProofBundle; example: boolean } | null>(null);
  const [error, setError] = useState("");
  const [importError, setImportError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(true);
  const [importBusy, setImportBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), 16_000);
    const args = id ? new URLSearchParams({ id }) : proofSearchParams(query, cursor);
    fetch("/api" + prefix + "/proof?" + args, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) throw new Error(data?.error || "Proof records are unavailable. Please try again.");
        if (controller.signal.aborted) return;
        if (id) {
          const proof = parseBundle(data.proof);
          if (!proof || proof.task.id !== id) throw new Error("The server returned an unreadable or unrelated proof.");
          if (mainnet) assertRouteNetwork(proof.network, false, false, true);
          if (proofPrefix(proof.network) !== prefix)
            throw new Error("This proof belongs to a different deployment.");
          // Keep verification and replay selection on a clock-only refresh. A
          // changed record must never inherit the previous verification badge.
          setSnapshot(previous => ({
            bundle: proof,
            revision: previous && proofContents(previous.bundle) === proofContents(proof)
              ? previous.revision : (previous?.revision ?? 0) + 1,
          }));
        } else {
          setTasks(data.tasks || []);
          setNext(data.nextCursor || "");
          setActivity(data.activity || null);
        }
      })
      .catch((reason) => {
        if (controller.signal.aborted && controller.signal.reason !== "timeout") return;
        setError(controller.signal.aborted ? "The proof request timed out." : reason.message);
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!controller.signal.aborted || controller.signal.reason === "timeout") setBusy(false);
      });
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [id, query, cursor, attempt, prefix, mainnet]);

  function search(raw: string) {
    const value = proofSearchValue(raw);
    const url = new URL(window.location.href);
    url.searchParams.delete("q");
    // Bare /v25/proof is the permanent public panel archive.
    if (value || v25) url.searchParams.set("search", value);
    else url.searchParams.delete("search");
    window.history.replaceState(null, "", url);
    if (query === value && !cursor) return;
    setError("");
    setBusy(true);
    setQuery(value);
    setCursor("");
  }
  const featured = !v25 && showOnyx && !id && !cursor ? matchOnyxRecords(query) : null;
  const hasFeatured = featured && (featured.proofs.length > 0 || featured.operations.length > 0);
  const indexed = tasks.filter(task => !featured?.proofs.some(record =>
    record.id === task.id && (record.version === "V24") === v24 &&
    task.status === record.status && task.method === record.method && task.amount === record.amount
  ));
  async function importProof(read: () => Promise<unknown>, example = false) {
    setImportError("");
    setNotice("");
    setImported(null);
    setImportBusy(true);
    try {
      const result = await read();
      if (result === null) return;
      const parsed = parseBundle(result);
      if (!parsed) throw new Error("This file is not a supported proof bundle.");
      if (mainnet && proofPrefix(parsed.network) !== prefix)
        throw new Error("Choose a proof from the Rubric mainnet realm on gnoland-1.");
      setImported({ bundle: parsed, example });
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "Unable to load proof bundle.");
    } finally {
      setImportBusy(false);
    }
  }

  function readFile(file: File | undefined) {
    return importProof(async () => {
      if (!file) return null;
      if (file.size > 300_000) throw new Error("The proof file exceeds 300 KB.");
      return JSON.parse(await file.text());
    });
  }

  function loadExample(kind: "review" | "quorum") {
    return importProof(async () => {
      const response = await fetch(`/examples/local-${kind}-proof.json`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error("The local proof example could not be loaded.");
      return response.json();
    }, true);
  }

  async function restore() {
    if (!imported || imported.example) return;
    setNotice("");
    setImportError("");
    try {
      const { task, evidence } = imported.bundle;
      const source = imported.bundle.network;
      if (proofPrefix(source) !== prefix)
        throw new Error("Open the matching version of Proof Explorer to restore this record.");
      const response = await fetch("/api" + prefix + "/circuit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "recover", id: task.id, value: evidence }),
        signal: AbortSignal.timeout(16_000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setNotice("Matching evidence was restored. Reopen the live proof to see it.");
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "Evidence could not be restored.");
    }
  }

  return (
    <div className="wrap dashboard proof-explorer">
      <DashboardHeader
        label={
          <>
            <FileCheck2 size={17} aria-hidden="true" /> {mainnet ? "Mainnet · gnoland-1" : v25 ? "Onyx V25 · Public record" : v24 ? "Onyx V24 · Public record" : "Public record"}
          </>
        }
        title="PROOF EXPLORER"
        description="Inspect the evidence and transaction receipts behind a bounty."
      >
        <Link className="button outline" href={prefix + (id ? (v25 ? "/proof?search=" : "/proof") : "/circuit")}>
          {id ? "Search proofs" : "Browse bounties"} <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </DashboardHeader>
      {!id && (
        <form action={prefix + "/proof"} method="get" className="panel grid-toolbar" onSubmit={event => {
          event.preventDefault();
          search(String(new FormData(event.currentTarget).get("search") ?? ""));
        }}>
          <label>
            Bounty title, ID, wallet or hash
            <input type="search" name="search" maxLength={120} defaultValue={initialQuery} />
          </label>
          <button className="button primary">
            <Search size={16} /> Search
          </button>
          {(query || cursor) && (
            <button type="button" className="button outline" onClick={event => {
              const field = event.currentTarget.form?.elements.namedItem("search");
              if (field instanceof HTMLInputElement) field.value = "";
              search("");
            }}>
              Show all
            </button>
          )}
        </form>
      )}
      {(showOnyx || v25) && !id && !cursor && !query && <MainnetReceipt />}
      {mainnet && !id && !cursor && !query &&
        <Link className={panelStyles.feature} href="/mainnet/proof/702d950439034efc8ab51faa09479b03" prefetch={false}>
          <span>First mainnet payout · 0.001 GNOT escrow</span>
          <strong>Trace all three transactions <ArrowUpRight size={16} aria-hidden /></strong>
        </Link>}
      {v24 && !id && !cursor && !query &&
        <Link className={panelStyles.feature} href={"/v24/proof/" + onyxV24PanelId} prefetch={false}>
          <span>Onyx reviewer panel</span>
          <strong>View voting proof <ArrowUpRight size={16} aria-hidden /></strong>
        </Link>}
      {showPanelArchive && !id && !cursor && !query &&
        <Link className={panelStyles.feature} href="/v25/proof" prefetch={false}>
          <span>Onyx V25 · 5-minute vote window</span>
          <strong>View panel payout <ArrowUpRight size={16} aria-hidden /></strong>
        </Link>}
      {featured && <OnyxProofs key={query} {...featured} />}
      {busy && (
        <p role="status" className="message">
          Reading proof records…
        </p>
      )}
      {error && (
        <p role="alert" className="message fault">
          {error}{" "}
          <button type="button" onClick={() => {
            setError("");
            setBusy(true);
            setAttempt((value) => value + 1);
          }}>
            <RefreshCw size={14} /> Retry proof records
          </button>
        </p>
      )}
      {activity && !busy && !error && (
        <section className="panel detail">
          <h2>Indexed wallet activity</h2>
          <p>
            {activity.paid} paid bounties · {gnot(activity.gnot)} GNOT paid · {activity.counterparties} distinct
            posters
          </p>
          <p>
            {activity.posted} posted · {activity.expired} expired · {activity.reviews} human verdicts
          </p>
          <small>Activity is historical. Payout counts exclude self-dealing and bounties below 0.1 GNOT.</small>
        </section>
      )}
      {!id && !busy && !error && (indexed.length > 0 || !hasFeatured) && (
        <div className="task-grid">
          {indexed.length ? (
            indexed.map((task) => (
              <Link key={task.id} href={prefix + "/proof/" + task.id} className="panel task-card">
                <span className="status-chip" data-status={task.status}>
                  {states[task.status]}
                </span>
                <code>{task.id}</code>
                <strong>{gnot(task.amount)} GNOT</strong>
              </Link>
            ))
          ) : (
            <p className="panel">No matching indexed records.</p>
          )}
        </div>
      )}
      {next && !id && (
        <button
          className="button outline"
          onClick={() => {
            setBusy(true);
            setError("");
            setCursor(next);
          }}
        >
          Next records
        </button>
      )}
      {snapshot && snapshot.bundle.task.id === id && <Certificate key={snapshot.revision} bundle={snapshot.bundle} live
        refreshing={busy} refreshFailed={Boolean(error)} onRefresh={() => {
          setBusy(true);
          setError("");
          setAttempt(value => value + 1);
        }} />}
      <section className="panel detail proof-upload" id="verify-bundle" aria-labelledby="bundle-verification-title">
        <div className="proof-upload-heading">
          <span className="strip-icon">
            <ScanLine size={22} aria-hidden="true" />
          </span>
          <h2 id="bundle-verification-title">Verify a downloaded bundle</h2>
        </div>
        <p>
          Hash checks run in this browser. Compare the listed commitments with Gno.land to establish chain
          provenance.
        </p>
        <label className="proof-file">
          Proof JSON{" "}
          <input
            type="file"
            accept="application/json,.json"
            disabled={importBusy}
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
        </label>
        {!mainnet && <button
          className="button outline proof-sample"
          type="button"
          disabled={importBusy}
          onClick={() => void loadExample("review")}
        >
          Load a local validator example
        </button>}
        {!mainnet && <button className="button outline proof-sample" type="button" disabled={importBusy}
          onClick={() => void loadExample("quorum")}>Load a local quorum example</button>}
        {importError && (
          <p role="alert" className="fault message">
            {importError}
          </p>
        )}
        {notice && (
          <p role="status" className="message">
            {notice}
          </p>
        )}
        {imported && !imported.example && proofPrefix(imported.bundle.network) === prefix &&
          !(v25 && imported.bundle.task.id === onyxV25PanelId) && (
          <>
            <button type="button" className="button outline" onClick={() => void restore()}>
              Restore evidence that matches the live realm
            </button>
          </>
        )}
      </section>
      {imported && <Certificate bundle={imported.bundle} live={false} />}
    </div>
  );
}

export function Certificate({ bundle, live, onRefresh, refreshing, refreshFailed, archive = false }: {
  bundle: ProofBundle; live: boolean; onRefresh?: () => void; refreshing?: boolean; refreshFailed?: boolean; archive?: boolean;
}) {
  const evidenceId = useId();
  const checks = verifyBundle(bundle).sort((a, b) => evidenceSequence.indexOf(a.field) - evidenceSequence.indexOf(b.field));
  const activity = verifyReviewActivity(bundle);
  const quorumValid = verifyQuorumEvidence(bundle);
  const panelValid = verifyPanelEvidence(bundle);
  const { task, evidence, network, receipts, workflow } = bundle;
  const prefix = proofPrefix(network);
  const hasAuxiliaryRoutes = live && prefix !== null && prefix !== "/mainnet";
  const v24 = prefix === "/v24";
  const v25 = prefix === "/v25";
  const rubric = checks.some(c => c.field === "rubric" && c.status === "matching") ? parseRubric(evidence.rubric) : null;
  const decision = decisionLabel(task.method, checks.some(c => c.field === "verdict" && c.status === "matching") ? evidence.verdict : undefined);
  const amounts = transfers(bundle);
  const released = task.status === "SETTLED" || task.status === "REFUNDED";
  const unit = network.chainId === "onyx-1" ? "test GNOT" : "GNOT";
  const [chain, setChain] = useState<ReturnType<typeof verifyChainReference>>();
  const [chainError, setChainError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [copyNotice, setCopyNotice] = useState("");

  async function verify() {
    setVerifying(true);
    setChain(undefined);
    setChainError("");
    try {
      if (prefix === null) throw new Error("The proof's realm and chain ID do not match.");
      const response = await fetch(`/api${prefix}/proof?id=${task.id}&verify=1`, { signal: AbortSignal.timeout(16_000) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to read confirmed chain evidence.");
      setChain(verifyChainReference(bundle, json.reference));
    } catch (error) {
      setChainError(error instanceof Error ? error.message : "Chain verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  async function copy(value: string, success = "Hash copied.") {
    try {
      await navigator.clipboard.writeText(value);
      setCopyNotice(success);
    } catch {
      setCopyNotice("Copy unavailable. Copy the value manually.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rubric-proof-" + task.id + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <article className={"panel detail proof-certificate " + styles.certificate}>
      <div className={styles.row}>
        <p className="eyebrow">{chain?.verified ? "Verified on chain" : live ? "Indexed proof" : archive ? "Archived proof · chain check available" : "Imported data · chain provenance unchecked"}</p>
        <span className={styles.caption}>{v24 ? "Onyx V24 · " : v25 ? "Onyx V25 · " : ""}{network.chainId} · Collected {new Date(bundle.generatedAt).toLocaleString()}</span>
      </div>
      <h2>{rubric?.title || "Bounty proof"}</h2>
      <div className={styles.summary} data-refund={task.status === "REFUNDED"}>
        <div>
          <span>{decision || "Bounty status"}</span>
          <strong>{states[task.status]}</strong>
        </div>
        <div>
          <span>Escrow · {unit}</span>
          <strong>{gnot(task.amount)}</strong>
        </div>
        <div>
          <span>Fee charged · {unit}</span>
          <strong>{gnot(amounts.fee)}</strong>
        </div>
        <div>
          <span>{task.status === "REFUNDED" ? "Poster refund" : released ? (task.teamShares?.length ? "Team payout" : "Worker payout") : "Still locked"} · {unit}</span>
          <strong>{gnot(released ? amounts.payout + amounts.refund : task.amount)}</strong>
        </div>
      </div>
      {bundle.panel && <PanelProgress panel={bundle.panel} task={task} observedAt={bundle.observedAt}
        live={live} refreshing={refreshing} refreshFailed={refreshFailed} onRefresh={onRefresh} />}
      {!panelValid && <p className="message fault">Panel receipts are incomplete or inconsistent. Verify this proof against the chain.</p>}
      <details className={styles.identity}>
        <summary>Wallets, bounty ID and realm</summary>
        <div className={styles.values}>
          <ProofValue label="Bounty ID" value={task.id} />
          <ProofValue label="Realm" value={network.realm} />
          <ProofValue label="Poster" value={task.poster} passport={hasAuxiliaryRoutes ? prefix + "/passport/" + task.poster : undefined} />
          {task.worker && <ProofValue label="Worker" value={task.worker} passport={hasAuxiliaryRoutes ? prefix + "/passport/" + task.worker : undefined} />}
          {task.signer && <ProofValue label="Decision signer" value={task.signer} />}
        </div>
      </details>
      <div className={"actions proof-controls " + styles.tools}>
        <button className="button primary" disabled={verifying} onClick={() => void verify()}>
          <FileCheck2 size={16} /> {verifying ? "Checking chain…" : "Verify proof"}
        </button>
        <button className="button outline" onClick={download}>
          <Download size={16} /> Download JSON
        </button>
        <button className="button outline" onClick={() => window.print()}>
          <Printer size={16} /> Print or save PDF
        </button>
        {live && (
          <Link href={`${prefix}/circuit?id=${task.id}`} className="button outline">
            Open bounty <ExternalLink size={14} />
          </Link>
        )}
        {live && <button type="button" className="button outline" onClick={() => void copy(window.location.href, "Proof link copied.")}>
          <Copy size={14} /> Copy proof link
        </button>}
        {live && <ShareQr path={prefix + "/proof/" + task.id} label="QR code for this public settlement proof" />}
        {hasAuxiliaryRoutes && chain?.verified && task.status === "SETTLED" &&
          <a className="button outline" href={"/api" + (prefix || "/v2") + "/proof-badge?id=" + task.id}>Open embeddable badge</a>}
      </div>
      {chainError && <p className="message fault" role="alert">{chainError}</p>}
      {copyNotice && <p role="status">{copyNotice}</p>}
      {chain && (
        <div className={chain.verified ? "message" : "message fault"} role="status">
          <strong>{chain.verified ? "Proof matches confirmed chain records" : "Proof could not be fully verified"} · block {chain.block}</strong>
          {!chain.stateMatches && <p>The archived bounty differs from the latest chain state.</p>}
          {!chain.receiptsMatch && <p>A supplied receipt did not match a confirmed transaction.</p>}
          {chain.transfersMatch === false && <p>The bank transfers did not match the expected settlement.</p>}
          {chain.verified && chain.transfersMatch && <p>{amounts.refund
            ? "The bank transfer matches the full refund to the poster."
            : task.teamShares?.length
              ? "Bank transfers match every team payout and the fee amount."
              : "Bank transfers match the worker payout and the fee amount."}</p>}
          {chain.missingReceipts.length > 0 && <p>Awaiting confirmed references for {chain.missingReceipts.join(", ")}.</p>}
          {chain.invalidReview && <p>A signed review entry did not verify.</p>}
          {chain.invalidQuorum && <p>The verifier transcript or its vote commitments did not verify.</p>}
          {chain.invalidPanel && <p>The reviewer panel or its voting records did not verify.</p>}
          {chain.evidence.filter(check => check.status === "missing" || check.status === "mismatch").map(check => (
            <p key={check.field}>{titles[check.field]} · {labels[check.status]}</p>
          ))}
        </div>
      )}
      <RaceReplay key={bundle.network.chainId + ":" + bundle.network.realm + ":" + task.id}
        bundle={bundle} live={live} verified={Boolean(chain?.verified)} archivedOnyx={archive && v25}
        checks={checks} panelValid={panelValid} evidenceId={evidenceId} />
      {!!task.teamShares?.length && <section className="proof-check">
        <h3>{task.status === "SETTLED" ? "Team payouts" : "Sealed team allocations"}</h3>
        {workflow && <p>{task.teamShares.filter(share => workflow.teamAccepted.includes(share.wallet)).length} of {task.teamShares.length} members accepted</p>}
        <div className={styles.values}>
          {task.teamShares.map((share, index) => <ProofValue key={share.wallet} label={`Member ${index + 1} · ${gnot(share.amount)} ${unit}`}
            value={share.wallet} passport={hasAuxiliaryRoutes ? prefix + "/passport/" + share.wallet : undefined} />)}
        </div>
      </section>}
      {workflow && (workflow.selected || workflow.revisions.length > 0) && <section className="proof-check">
        <h3>Work history</h3>
        {workflow.selected && <ProofValue label={workflow.accepted ? "Assignment accepted" : "Selected worker"} value={workflow.selected} />}
        {workflow.revisions.map((revision, index) => <details key={revision.before} className={styles.identity}>
          <summary>Revision {index + 1} · {revision.reason === "evidence" ? "Evidence" : "Requirements"} · {revision.after ? "Resubmitted" : "No resubmission"}</summary>
          <div className={styles.values}>
            <ProofValue label="Requesting reviewer" value={revision.reviewer} />
            <ProofValue label="Feedback hash" value={revision.detail} />
            <ProofValue label="Prior work hash" value={revision.before} />
            {revision.after && <ProofValue label="Revised work hash" value={revision.after} />}
          </div>
        </details>)}
      </section>}
      <h3 className={styles.sectionTitle}>Evidence and decisions</h3>
      {checks.filter(check => !(check.field === "hold" && check.status === "uncommitted")).map((check) => (
        <section className={"proof-check " + styles.evidence} key={check.field} id={evidenceId + "-" + check.field} tabIndex={-1}>
          <strong>
            {titles[check.field]} · {labels[check.status]}
          </strong>
          {check.digest && <ProofValue label="SHA-256" value={check.digest} copyLabel={`Copy ${titles[check.field]} hash`} />}
          {check.status === "matching" && check.field === "rubric" && rubric && (
            <ol>
              {rubric.clauses.map((clause, index) => (
                <li key={index}>{clause}</li>
              ))}
            </ol>
          )}
          {check.status === "matching" &&
            check.field === "submission" &&
            typeof evidence.submission === "string" && <pre>{evidence.submission}</pre>}
          {check.status === "matching" && check.field === "hold" && typeof evidence.hold === "string" && (
            <p>{evidence.hold}</p>
          )}
          {check.status === "matching" && check.field === "verdict" && (
            <Findings
              value={evidence.verdict}
              heading={decision || "Authorized verdict"}
              clauses={rubric?.clauses}
              confidence={task.confidence}
            />
          )}
          {check.status === "matching" && check.field === "assessment" && (
            <Findings value={evidence.assessment} heading="Evaluation referred for review" clauses={rubric?.clauses} />
          )}
          {check.status === "matching" && check.field === "proposal" && <Findings value={evidence.proposal} clauses={rubric?.clauses}
            heading={task.quorumThreshold ? "Proposed quorum verdict" : "Proposed automated verdict"} />}
          {check.status === "matching" && check.field === "dispute" && typeof evidence.dispute === "string" && <p>{evidence.dispute}</p>}
        </section>
      ))}
      {bundle.quorum && <section className="proof-check">
        <h3>Verifier quorum</h3>
        <p>{quorumValid ? "The supplied quorum commitments match." : "Quorum evidence did not verify."}</p>
        <p>{bundle.quorum.threshold} of {bundle.quorum.members.length} sealed verifier wallets · {bundle.quorum.votes.length} recorded votes</p>
        {quorumValid && bundle.quorumAssessments?.map(assessment => <details key={assessment.verifier}>
          <summary>{assessment.approved ? "Approve" : "Reject"} · {assessment.confidence}% · {assessment.verifier.slice(0, 12)}…</summary>
          <code>{assessment.verifier}</code>
          <p>{assessment.evaluationPolicy} · <time dateTime={assessment.evaluatedAt}>{new Date(assessment.evaluatedAt).toLocaleString()}</time></p>
          <Findings value={assessment} heading="Criterion checks" clauses={rubric?.clauses} />
        </details>)}
      </section>}
      {activity.length > 0 && (
        <section className="proof-check">
          <h3>Recent signed review activity</h3>
          <p>Wallet signatures bind these messages to the bounty. Settlement is recorded in the chain receipts.</p>
          <ul>
            {activity.map(({ record, signature }, index) => (
              <li key={`${record.kind}:${record.signer}:${index}`}>
                <strong>{record.kind === "note" ? "Signed hold note" : "Party review request"}</strong>
                {signature ? (
                  <>
                    <p>{record.reason}</p>
                    <code>{record.signer}</code>
                    <small>Signature matches · Signed for {signature.origin}</small>
                  </>
                ) : (
                  <p>Signature could not be verified against this bounty.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <h3 className={styles.sectionTitle}>Transaction references</h3>
      {receipts.length ? (
        <ul className={styles.references}>
          {receipts.map((receipt, index) => (
            <li key={receipt.method + receipt.hash + index}>
              {live || (archive && v25) ? (
                <a href={archive ? onyxTxURL(receipt) : receiptURL(network, receipt)} target="_blank" rel="noopener noreferrer" className="eyebrow">
                  {receipt.method} · Block {receipt.height} ↗
                </a>
              ) : (
                <strong>
                  {receipt.method} · Block {receipt.height}
                </strong>
              )}
              {panelValid && receipt.method === "RecordVerdict" && task.method === "panel" &&
                receipts.some(row => row.method === "RevealPanelVote" && row.hash === receipt.hash && row.task === task.id) &&
                <small>The deciding reveal and verdict share this transaction.</small>}
              <ProofValue label="Transaction hash" value={receipt.hash} copyLabel={`Copy ${receipt.method} transaction hash at block ${receipt.height}`} />
            </li>
          ))}
        </ul>
      ) : (
        <p>No indexed receipt is available yet.</p>
      )}
      <small>
        Rubric proof record. Chain commitments and authorized settlement can be verified. Work quality remains a
        judgment.
      </small>
    </article>
  );
}

function Findings({ value, heading, confidence, clauses }: {
  value: unknown;
  heading: string;
  confidence?: number;
  clauses?: string[];
}) {
  const result = value as Partial<VerdictResult["published"]> | null;
  if (!result) return null;
  const quorum = quorumTranscriptSchema.safeParse(value);
  if (quorum.success) return <div>
    <p>{heading} · {quorum.data.approved ? "Approved" : "Rejected"} · {quorum.data.threshold} votes required</p>
    <ul>{quorum.data.votes.map(vote => <li key={vote.verifier}>
      <code>{vote.verifier}</code> · {vote.approved ? "Approve" : "Reject"} · {vote.confidence}% <code>{vote.evidence}</code>
    </li>)}</ul>
  </div>;
  const panel = value as { policy?: unknown; approved?: unknown; quorum?: unknown; votes?: unknown };
  if (panel.policy === "rubric-panel-v1" && Array.isArray(panel.votes) && typeof panel.quorum === "number")
    return <div><p>{heading} · {panel.approved === true ? "Approved" : "Rejected"} · quorum {panel.quorum}</p>
      <ul>{panel.votes.slice(0, 5).map((vote, index) => vote && typeof vote.reviewer === "string" &&
        typeof vote.evidence === "string" && <li key={index}>
          <code>{vote.reviewer}</code> · {vote.approved === true ? "Approve" : "Reject"} <code>{vote.evidence}</code>
        </li>)}</ul></div>;
  const confidenceScore = confidence ?? result.confidence;
  const rows = Array.isArray(result.criteria) && result.criteria.length ? result.criteria : result.clauses;
  return (
    <>
      <p className={styles.ruling}>
        <strong>{heading}</strong>
        {typeof result.metadata?.provider === "string" && <> · {result.metadata.provider}</>}
        {typeof result.model === "string" && !result.model.startsWith("human:") && <> · {result.model}</>}
        {typeof confidenceScore === "number" && <> · {confidenceScore}% confidence</>}
      </p>
      {typeof result.metadata?.evaluatedAt === "string" && (
        <p>Evaluated {new Date(result.metadata.evaluatedAt).toLocaleString()}</p>
      )}
      {typeof result.summary === "string" && <p>{result.summary}</p>}
      {typeof result.trace?.policy === "string" && <details>
        <summary>Verification policy and adapter findings</summary>
        <p>{result.trace.policy}{Number.isSafeInteger(result.trace.durationMs) && <> · {result.trace.durationMs} ms</>}</p>
        <p>{result.trace.critic === "corroborated" ? "Secondary model corroborated the finding on the same provider."
          : result.trace.critic === "uncorroborated" ? "Secondary model could not corroborate the finding."
          : "Deterministic policy controls applied."}</p>
        {Array.isArray(result.trace.criteria) && <ul>{result.trace.criteria.slice(0, 8).map((row, position) =>
          row && typeof row.adapter === "string" && typeof row.state === "string" &&
          <li key={position}>Criterion {position + 1} · {row.adapter} · {row.state}</li>)}</ul>}
        {Array.isArray(result.trace.observations) && result.trace.observations.some(item => typeof item === "string") &&
          <p>Advisory indicators · {result.trace.observations.filter(item => typeof item === "string").slice(0, 8).join(" · ")}</p>}
        {Array.isArray(result.trace.findings) && <ul>{result.trace.findings.slice(0, 40).map((item, index) =>
          item && typeof item.agent === "string" && typeof item.status === "string" && typeof item.detail === "string" &&
          <li key={index}>{item.agent} · {item.status} · {item.detail}</li>)}</ul>}
      </details>}
      {Array.isArray(rows) && rows.length > 0 && (
        <ol className={styles.criteria} aria-label={heading + " criteria"}>
          {rows.slice(0, 8).map((row, index) => {
            if (!row || typeof row.reason !== "string" || !Number.isInteger(row.index) || row.index < 0 || row.index > 7)
              return <li key={index}>This criterion could not be read.</li>;
            const result = row.status === "uncertain" ? "Uncertain"
              : row.passed === true && (!row.status || row.status === "pass") ? "Pass"
              : row.passed === false && (!row.status || row.status === "fail") ? "Fail" : "Unclear";
            const title = clauses?.[row.index];
            return (
              <li key={index} data-result={result}>
                <div className={styles.row}>
                  <span className={styles.caption}>Criterion {row.index + 1}</span>
                  <strong>{result}{typeof row.confidence === "number" && <> · {row.confidence}%</>}</strong>
                </div>
                {title && <strong>{title}</strong>}
                <p>{row.reason}</p>
                {typeof row.evidence === "string" && row.evidence && <blockquote>{row.evidence}</blockquote>}
                {typeof row.missing === "string" && row.missing && <p><strong>Missing evidence</strong> · {row.missing}</p>}
                {typeof row.improvement === "string" && row.improvement && <p><strong>Suggested change</strong> · {row.improvement}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
