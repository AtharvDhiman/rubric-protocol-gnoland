"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Flag, LockKeyhole, RefreshCw } from "lucide-react";
import { ProofValue } from "@/components/ProofValue";
import { gnot } from "@/lib/circuit";
import { chain, enablement, height, realm, uploadHash } from "@/lib/mainnet-deployment.mjs";
import type { MainnetOverview } from "@/lib/server/mainnet-overview";
import styles from "./mainnet.module.css";

const format = (value: number) => value.toLocaleString("en-US");
const rpc = "https://rpc.gno.land";

function Amount({ value }: { value: number }) {
  return <>{gnot(value)} <small>GNOT</small></>;
}

export function MainnetData({ report, capacity }: { report: MainnetOverview; capacity?: string }) {
  const { stats, config, tasks } = report;
  const amounts = [
    ["In escrow", stats.locked], ["Paid to workers", stats.paid],
    ["Refunded", stats.returned], ["Protocol fees", stats.fees],
  ] as const;
  const counts = [
    ["Open", stats.open], ["Submitted", stats.submitted], ["Held", stats.held],
    ["Proposed", stats.proposed], ["Disputed", stats.disputed],
    ["Settled", stats.settled], ["Refunded", stats.refunded],
  ] as const;
  return (
    <>
      <div className={styles.state}>
        <span><CheckCircle2 size={17} aria-hidden /> Realm live</span>
        <span data-paused={report.paused}><LockKeyhole size={16} aria-hidden />
          {report.paused ? "New deposits paused" : "Contract accepting deposits"}</span>
        <span>{capacity ?? "Check wallet fees and verification availability in the circuit."}</span>
      </div>
      <dl aria-label="Mainnet balances" className={styles.amounts}>
        {amounts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><Amount value={value} /></dd></div>)}
      </dl>
      <section id="bounties" className={styles.section}>
        <div className={styles.heading}>
          <h2>Bounties</h2>
          <div className={styles.actions}>
            <Link href="/mainnet/proof">Proof Explorer <ArrowUpRight size={16} aria-hidden /></Link>
            <a href={`https://${realm}:bounties`}>All on Gno.land <ArrowUpRight size={16} aria-hidden /></a>
          </div>
        </div>
        <dl className={styles.counts}>
          {counts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{format(value)}</dd></div>)}
        </dl>
        {tasks.length ? (
          <ul className={styles.tasks} aria-label="Latest mainnet bounties">
            {tasks.map(task => <li key={task.id}>
              <Link href={`/mainnet/circuit?id=${task.id}`}>
                <code>{task.id}</code><span>{task.status}</span>
                <strong><Amount value={task.amount} /></strong><ArrowUpRight size={16} aria-hidden />
              </Link>
            </li>)}
          </ul>
        ) : (
          <div className={styles.empty}>
            <Flag size={21} aria-hidden />
            <div><strong>No mainnet bounties yet</strong>
              <p>Only funded mainnet bounties appear here. Onyx test payouts stay on the testnet.</p>
            </div>
          </div>
        )}
      </section>
      <div className={styles.columns}>
        <section className={styles.section} id="receipts">
          <h2>Deployment receipts</h2>
          {([["Upload", report.upload], ["Activation", report.enablement]] as const).map(([label, tx]) =>
            <a key={label} className={styles.receipt} href={`${rpc}/tx?hash=0x${tx.hash}`}>
              <CheckCircle2 size={19} aria-hidden />
              <span>{label} verified<small>Block {format(tx.height)}</small></span>
              <code>{tx.hash.slice(0, 7)}…{tx.hash.slice(-6)}</code>
              <ArrowUpRight size={17} aria-hidden />
            </a>
          )}
          <p className={styles.storage}>Storage deposit at activation · <Amount value={Number(report.enablement.storageDeposit.slice(0, -5))} /></p>
        </section>
        <section className={styles.section} id="settings">
          <h2>Contract settings</h2>
          <dl className={styles.settings}>
            <div><dt>Fee on payout</dt><dd>{config.feeBps / 100}%</dd></div>
            <div><dt>Contract bounty cap</dt><dd><Amount value={config.maxBounty} /></dd></div>
            <div><dt>Panel vote commitment (optional)</dt><dd>{config.panelCommitSeconds / 3600} hours</dd></div>
            <div><dt>Challenge window (optional)</dt><dd>{config.challengeWindow / 3600} hours</dd></div>
            <div><dt>Review grace period</dt><dd>{config.grace / 86400} days</dd></div>
          </dl>
          <p className={styles.storage}>Standard verdicts settle immediately. Manage assignments, team splits,
            milestones and disputed work in the <Link href="/mainnet/workflows">Workflow Garage</Link>.</p>
        </section>
      </div>
      <div className={styles.addresses}>
        <ProofValue label="Realm" copyLabel="Copy mainnet realm path" value={realm} />
        <details>
          <summary>Operator addresses</summary>
          <ProofValue label="Admin" copyLabel="Copy admin address" value={config.admin} />
          <ProofValue label="Verifier" copyLabel="Copy verifier address" value={config.verifier} />
          <ProofValue label="Fee recipient" copyLabel="Copy fee address" value={config.feeRecipient} />
        </details>
      </div>
    </>
  );
}

export function MainnetDashboard() {
  const [report, setReport] = useState<MainnetOverview>();
  const [capacity, setCapacity] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [auto, setAuto] = useState(true);
  const request = useRef<AbortController | null>(null);
  const healthRequest = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    // The verifier can be offline while on-chain receipts remain available.
    healthRequest.current?.abort();
    const check = new AbortController();
    healthRequest.current = check;
    setCapacity("Checking verification budget…");
    void fetch("/api/mainnet/circuit/health", {
      cache: "no-store", signal: AbortSignal.any([check.signal, AbortSignal.timeout(18000)]),
    }).then(async response => {
      if (!response.ok) throw new Error();
      const info = await response.json();
      const budget = info?.mainnet;
      if (info.network !== chain || info.realm !== realm || !budget?.keyVerified || !budget.verifierMatchesRealm ||
          !Number.isSafeInteger(budget.fundedAttempts) || !Number.isSafeInteger(budget.attemptsLeft) ||
          budget.fundedAttempts < 0 || budget.fundedAttempts > budget.attemptsLeft) throw new Error();
      if (!check.signal.aborted) setCapacity(info.fundingError
        ? "New automatic checks unavailable · " + info.fundingError
        : "Shared AI checks · " + budget.fundedAttempts + " funded of " + budget.attemptsLeft + " remaining");
    }).catch(() => {
      if (!check.signal.aborted) setCapacity("AI verification availability unconfirmed");
    });
    try {
      const response = await fetch("/api/mainnet/overview", {
        cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(38000)]),
      });
      if (!response.ok) throw new Error();
      const result: MainnetOverview = await response.json();
      if (result.chain !== chain || result.realm !== realm || result.activation !== "live" ||
          result.callable !== true || result.upload.verified !== true || result.upload.hash !== uploadHash ||
          result.upload.height !== height || result.enablement.verified !== true ||
          result.enablement.hash !== enablement.hash || result.enablement.height !== enablement.height ||
          result.enablement.storageDeposit !== enablement.storageDeposit ||
          !Number.isSafeInteger(result.observedHeight) || result.observedHeight < enablement.height ||
          typeof result.paused !== "boolean" || result.paused !== result.config.paused) throw new Error();
      if (!controller.signal.aborted) {
        setReport(result);
        setError("");
      }
    } catch {
      if (!controller.signal.aborted) {
        setReport(undefined);
        setError("Could not verify mainnet data. Refresh to try again or open the realm on Gno.land.");
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }, []);

  useEffect(() => {
    // Allow an immediate unmount to cancel the first RPC read before it starts.
    const first = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(first);
      healthRequest.current?.abort();
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  const refresh = useCallback(() => {
    setBusy(true);
    void load();
  }, [load]);

  useEffect(() => {
    if (!auto) return;
    function update() {
      if (document.visibilityState === "visible") refresh();
    }
    const timer = window.setInterval(update, 45000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [auto, refresh]);

  return (
    <div className={`wrap ${styles.board}`}>
      <div className={styles.toolbar}>
        <div className={styles.block} role="status">
          {report ? <a href={`${rpc}/block?height=${report.observedHeight}`}>
            Block {format(report.observedHeight)} <ArrowUpRight aria-hidden size={15} />
          </a> : busy ? "Checking mainnet…" : "Data unavailable"}
        </div>
        <div className={styles.actions}>
          <label><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Auto · 45s</label>
          <button type="button" className="button outline" disabled={busy} onClick={refresh}>
            <RefreshCw size={15} aria-hidden /> {busy ? "Checking" : "Refresh"}
          </button>
        </div>
      </div>
      {report ? <MainnetData report={report} capacity={capacity} /> : error
        ? <p role="alert" className={styles.error}>{error}</p>
        : <p className={styles.loading}>Verifying the upload, activation and current balances…</p>}
    </div>
  );
}
