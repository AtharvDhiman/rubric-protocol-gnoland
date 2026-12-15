"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowDown, ArrowUpRight, BadgeCheck, CalendarClock, ChevronLeft, ChevronRight, Pause, Play, Timer,
} from "lucide-react";
import { gnot, parseRubric } from "@/lib/circuit";
import { onyxTxURL } from "@/lib/onyx-proofs";
import { receiptURL, transfers, type EvidenceField, type ProofBundle, type ProofCheck } from "@/lib/proof";
import { replayEvents } from "@/lib/race-replay";
import { ProofValue } from "./ProofValue";
import receiptStyles from "./ProofReceipt.module.css";
import styles from "./RaceReplay.module.css";

type ReplayEvent = ReturnType<typeof replayEvents>[number];
type Props = {
  bundle: ProofBundle;
  live: boolean;
  verified: boolean;
  archivedOnyx: boolean;
  panelValid: boolean;
  checks: ProofCheck[];
  evidenceId: string;
};

const number = (i: number) => String(i + 1).padStart(2, "0");

function elapsed(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
  return clock + "." + String(milliseconds % 1000).padStart(3, "0");
}

// The deciding reveal can share a transaction with RecordVerdict. Only the
// terminal event carries a payment, even when navigating backwards through it.
function settlement(event: ReplayEvent, bundle: ProofBundle) {
  const { receipt } = event;
  const { task } = bundle;
  const verdict = receipt?.method === "RecordVerdict" && task.verdictHash && receipt.commitment === task.verdictHash;
  if (task.status === "REFUNDED" && (verdict ||
    (task.method === "expiry" && receipt?.method === "Reclaim") ||
    (task.method === "cancel" && receipt?.method === "CancelBounty"))) return "refund";
  if (verdict && task.status === "SETTLED") return "payout";
}

function stage(event: ReplayEvent, bundle: ProofBundle) {
  if (event.receipt?.method === "Seal") return gnot(bundle.task.amount) + " GNOT in escrow";
  switch (settlement(event, bundle)) {
    case "refund": return gnot(transfers(bundle).refund) + " GNOT refunded";
    case "payout": return gnot(transfers(bundle).payout) + " GNOT paid";
    default: return event.title;
  }
}

const fields: Record<string, EvidenceField> = {
  Seal: "rubric", SubmitWork: "submission", SubmitRevision: "submission", RecordHold: "hold",
  ProposeVerdict: "proposal", OpenDispute: "dispute", RecordVerdict: "verdict",
};

function eventContext(props: Props, events: ReplayEvent[], current: number) {
  const { bundle, checks, panelValid } = props;
  const { task, evidence, panel } = bundle;
  const event = events[current];
  const { receipt } = event;
  if (!receipt) return { text: "A wallet signed this message outside the chain. It cannot release escrow." };
  const method = receipt.method;
  // Earlier submissions and holds can be superseded. Never attach the latest
  // evidence to an earlier event unless the receipt actually commits to it.
  const match = checks.find(item => item.field === fields[method] && item.status === "matching" &&
    item.digest && item.digest === receipt.commitment);
  const field = match?.field;
  const unit = bundle.network.chainId === "onyx-1" ? "test GNOT" : "GNOT";
  const money = transfers(bundle);
  switch (settlement(event, bundle)) {
    case "refund": return { field, text: "The poster received a refund of " + gnot(money.refund) + " " + unit + "." };
    case "payout": return { field, text: (task.teamShares?.length ? "Team" : "Worker") + " payout of " +
      gnot(money.payout) + " " + unit + " with a " + gnot(money.fee) + " " + unit + " fee." };
  }
  if (method === "CommitPanelVote" || method === "RevealPanelVote") {
    if (!panel || !panelValid) return { text: "The panel record is incomplete or inconsistent." };
    const count = events.slice(0, current + 1).filter(row => row.receipt?.method === method).length;
    const progress = count + " of " + panel.members.length + " reviewers ";
    return { text: method === "CommitPanelVote" ? progress + "committed a private vote." :
      progress + "revealed their vote. The panel requires " + panel.quorum + " matching votes." };
  }
  if (field === "rubric") {
    const clauses = parseRubric(evidence.rubric)?.clauses ?? [];
    return { field, text: clauses.length + (clauses.length === 1 ? " criterion" : " criteria") +
      " sealed for " + gnot(task.amount) + " " + unit + "." };
  }
  if (field === "submission" || field === "hold" || field === "dispute") {
    const value = evidence[field];
    if (typeof value === "string") return { field, text: value.length > 165 ? value.slice(0, 164) + "…" : value };
  }
  if (field === "proposal") return { field, text: "The proposed decision is open to challenge at this step." };
  return { field };
}

export function RaceReplay(props: Props) {
  const { bundle, live, verified, archivedOnyx, evidenceId } = props;
  const events = useMemo(() => replayEvents(bundle), [bundle]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const track = useRef<HTMLOListElement>(null);
  const last = events.length - 1;
  const current = Math.min(index, last);
  const play = playing && current < last && motionAllowed;
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setMotionAllowed(!media.matches);
      if (media.matches) setPlaying(false);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!play) return;
    const timer = window.setTimeout(() => {
      setIndex(current + 1);
      if (current + 1 === last) setPlaying(false);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [play, current, last]);
  useEffect(() => {
    // Follow a selected stop within the rail, without scrolling the page.
    const rail = track.current;
    const stop = rail?.children[current];
    if (!rail || !stop) return;
    const outer = rail.getBoundingClientRect();
    const inner = stop.getBoundingClientRect();
    if (inner.left < outer.left || inner.right > outer.right) {
      rail.scrollBy({ left: inner.left - outer.left + (inner.width - outer.width) / 2,
        behavior: motionAllowed ? "smooth" : "instant" });
    }
  }, [current, motionAllowed]);
  if (!events.length) return null;
  const event = events[current];
  const { receipt } = event;
  const url = receipt && (archivedOnyx ? onyxTxURL(receipt) : live ? receiptURL(bundle.network, receipt) : null);
  const context = eventContext(props, events, current);
  const date = new Date(event.time);

  function select(position: number) {
    setPlaying(false);
    setIndex(position);
  }
  function navigate(e: KeyboardEvent<HTMLButtonElement>, position: number) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    let next;
    switch (e.key) {
      case "ArrowLeft": next = Math.max(0, position - 1); break;
      case "ArrowRight": next = Math.min(last, position + 1); break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      default: return;
    }
    e.preventDefault();
    select(next);
    track.current?.children[next]?.querySelector("button")?.focus({ preventScroll: true });
  }

  return (
    <section aria-label="Race Replay" className={styles.replay}>
      <div className={styles.header}>
        <h3>Race Replay</h3>
        <span className={styles.source} data-verified={verified}>
          {verified && <BadgeCheck size={16} aria-hidden />}
          {verified ? "Checked against chain" : live ? "Indexed events" : "Imported archive"}
        </span>
      </div>
      <div className={styles.transport}>
        <div className={styles.timing}>
          <span>Event <b>{number(current)}</b> / {number(last)}</span>
          <span className={styles.segments} aria-hidden>
            {events.map((item, position) => <span key={item.id} data-past={position < current}
              data-current={position === current} />)}
          </span>
          <span className={styles.clock} title="Time since the first recorded event">
            <Timer size={15} aria-hidden /> Elapsed <b>{elapsed(event.time - events[0].time)}</b>
          </span>
        </div>
        <div className={"proof-controls " + styles.controls}>
          {motionAllowed && last > 0 && <button type="button" className="button primary" onClick={() => {
            if (play) setPlaying(false);
            else {
              if (current >= last) setIndex(0);
              setPlaying(true);
            }
          }}>
            {play ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}
            <span>{play ? "Pause replay" : "Play replay"}</span>
          </button>}
          <button type="button" className="button outline" aria-label="Previous event" title="Previous event"
            disabled={current <= 0} onClick={() => select(current - 1)}><ChevronLeft size={18} aria-hidden /></button>
          <button type="button" className="button outline" aria-label="Next event" title="Next event"
            disabled={current >= last} onClick={() => select(current + 1)}><ChevronRight size={18} aria-hidden /></button>
        </div>
        <select className={"proof-controls " + styles.picker} aria-label="Timeline event"
          value={current} onChange={e => select(Number(e.target.value))}>
          {events.map((item, position) => <option key={item.id} value={position}>{position + 1}. {item.title}</option>)}
        </select>
      </div>
      <ol ref={track} className={styles.track} aria-label="On-chain receipts and signed review activity">
        {events.map((item, position) => (
          <li key={item.id} data-past={position < current}>
            <button type="button" aria-current={position === current ? "step" : undefined}
              onKeyDown={e => navigate(e, position)} onClick={() => select(position)}>
              <span className={styles.node}>{number(position)}</span>
              <strong>{stage(item, bundle)}</strong>
              <span className={styles.block}>
                {item.receipt ? "Block " + item.receipt.height.toLocaleString("en-US") : "Signed off-chain"}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className={styles.detail} onFocus={() => setPlaying(false)}>
        <div className={styles.description} aria-live={play ? "off" : "polite"} aria-atomic="true">
          <span className={styles.announcement}>Event {current + 1} of {events.length}</span>
          <div className={styles.method}>
            {receipt?.method ?? "Signed off-chain"}
            {receipt && <span>Block {receipt.height.toLocaleString("en-US")}</span>}
          </div>
          <h4>{event.title}</h4>
          <time dateTime={date.toISOString()}><CalendarClock size={15} aria-hidden />{date.toUTCString()}</time>
          {context.text && <p>{context.text}</p>}
          <div className={styles.links}>
            {url && <a href={url} target="_blank" rel="noopener noreferrer">
              Inspect transaction <ArrowUpRight size={14} aria-hidden /></a>}
            {context.field && <a className="proof-controls" href={"#" + evidenceId + "-" + context.field}>
              View evidence <ArrowDown size={14} aria-hidden /></a>}
          </div>
        </div>
        <div className={receiptStyles.values} key={event.id}>
          {event.signer && <ProofValue label="Signer" value={event.signer} />}
          {receipt && <ProofValue label="Transaction hash" value={receipt.hash} />}
          {receipt?.commitment && <ProofValue label="Commitment" value={receipt.commitment} />}
        </div>
      </div>
    </section>
  );
}
