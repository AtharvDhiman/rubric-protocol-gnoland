"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, UsersRound } from "lucide-react";
import { legacyPanelCommitSeconds, type Task } from "@/lib/circuit";
import type { Panel } from "@/lib/workflow";
import styles from "./PanelProgress.module.css";

type Props = {
  panel: Panel;
  task: Pick<Task, "status" | "method" | "decidedAt">;
  observedAt?: number;
  live: boolean;
  refreshing?: boolean;
  refreshFailed?: boolean;
  onRefresh?: () => void;
  passportBase?: string;
};

export function panelDuration(seconds: number = legacyPanelCommitSeconds) {
  const [amount, unit] = seconds % 3600 === 0 ? [seconds / 3600, "hour"] :
    seconds % 60 === 0 ? [seconds / 60, "minute"] : [seconds, "second"];
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}

function LocalTime({ seconds }: { seconds: number }) {
  const date = new Date(seconds * 1000);
  if (!seconds || !Number.isFinite(date.getTime())) return <>Unavailable</>;
  return <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
    second: "2-digit", timeZoneName: "short",
  })}</time>;
}

// A timer can estimate the next boundary. Only a new chain observation can
// establish that the contract has actually moved into the next phase.
export function panelTiming(panel: Panel, observedAt?: number) {
  if (panel.status !== "DISPUTED" || !panel.commitUntil || !observedAt) return null;
  if (observedAt >= panel.revealUntil) return { phase: "expired", seconds: 0 };
  if (observedAt >= panel.commitUntil) return { phase: "reveal", seconds: Math.ceil(panel.revealUntil - observedAt) };
  return { phase: "commit", seconds: Math.ceil(panel.commitUntil - observedAt) };
}

function Countdown({ seconds, label }: { seconds: number; label: string }) {
  const [remaining, setRemaining] = useState(seconds);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => {
      const next = seconds - Math.floor((performance.now() - start) / 1000);
      setRemaining(Math.max(0, next));
      if (next <= 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);
  if (!remaining) return <span role="status">Refresh to check the next phase</span>;
  const clock = [Math.floor(remaining / 3600), Math.floor(remaining / 60) % 60, remaining % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
  return <div className={styles.clock}>
    <span>{label} · estimate</span>
    <strong role="timer" aria-label={label}>{clock}</strong>
  </div>;
}

export function PanelProgress({ panel, task, observedAt, live, refreshing, refreshFailed, onRefresh, passportBase }: Props) {
  if (panel.status !== task.status || panel.quorum > panel.members.length ||
    new Set(panel.members.map(member => member.wallet)).size !== panel.members.length ||
    panel.members.some(member => member.revealed && !member.committed))
    return <p className="message fault">Panel details are inconsistent. Verify the proof against chain records.</p>;
  const { members, quorum, commitUntil, revealUntil } = panel;
  const committed = members.filter(member => member.committed).length;
  const revealed = members.filter(member => member.revealed).length;
  const final = task.status === "SETTLED" || task.status === "REFUNDED";
  const timing = panelTiming(panel, observedAt);
  const phase = final ? task.method !== "panel" ? "Panel closed" :
    task.status === "SETTLED" ? "Payout approved" : "Refund decided"
    : task.status !== "DISPUTED" ? "Panel on standby"
    : timing?.phase === "expired" ? "Reveal window closed"
    : timing?.phase === "commit" ? "Commit window"
    : timing?.phase === "reveal" ? "Reveal window" : "Dispute open";
  return (
    <section className={styles.panel} aria-label="Reviewer panel">
      <div className={styles.row}>
        <div>
          <span className={styles.label}><UsersRound size={15} aria-hidden /> Reviewer panel · {live ? "Chain snapshot" : "Imported snapshot"}</span>
          <h3>{phase}</h3>
        </div>
        {live && !refreshFailed && timing && timing.seconds > 0 &&
          <Countdown key={observedAt} seconds={timing.seconds} label={timing.phase === "commit" ? "Reveal opens in" : "Window closes in"} />}
      </div>
      <div className={styles.tallies}>
        <div><span>Committed</span><strong>{committed} / {members.length}</strong></div>
        <div><span>Revealed</span><strong>{revealed} / {members.length}</strong></div>
        <div><span>Quorum</span><strong>{quorum} matching votes</strong></div>
      </div>
      {!final && (timing?.phase === "expired"
        ? <p>Voting has ended. Escrow remains locked until reclaimed.</p>
        : <p>Reviewers have <strong>{panelDuration(panel.commitSeconds)}</strong> from the start of a dispute
          to commit privately. Only matching votes revealed after that window decide the payout or refund.</p>)}
      {commitUntil > 0 && <div className={styles.dates}>
        <div><span>Reveal start</span><LocalTime seconds={commitUntil} /></div>
        <div><span>Reveal deadline</span><LocalTime seconds={revealUntil} /></div>
        {final && <div><span>{task.status === "SETTLED" ? "Paid" : "Refunded"}</span><LocalTime seconds={task.decidedAt} /></div>}
      </div>}
      <details>
        <summary>Reviewer wallets and vote status</summary>
        {members.map(member => <div key={member.wallet} className={styles.member}>
          <code>{passportBase ? <Link href={passportBase + "/" + member.wallet}>{member.wallet}</Link> : member.wallet}</code>
          <span>{member.revealed ? "Revealed" : member.committed ? "Committed" : "No commitment"}</span>
        </div>)}
      </details>
      <div className={styles.row}>
        <small>{observedAt ? <>{live ? "Chain time" : "Recorded time"} · <LocalTime seconds={observedAt} /></>
          : "Chain time unavailable"}</small>
        {live && !final && onRefresh &&
          <button type="button" className="button outline proof-controls" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw size={15} aria-hidden /> {refreshing ? "Refreshing…" : "Refresh panel"}
          </button>}
      </div>
      {live && refreshFailed && <p role="status">Refresh failed. Showing the previous snapshot.</p>}
    </section>
  );
}
