"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Flag, Pause, Play } from "lucide-react";
import { gnot } from "@/lib/circuit";
import { receiptURL, transfers, type ProofBundle } from "@/lib/proof";
import { replayEvents } from "@/lib/race-replay";
import { ProofValue } from "./ProofValue";
import styles from "./ProofReceipt.module.css";

type ReplayEvent = ReturnType<typeof replayEvents>[number];

// Only attach the transfer to its matching terminal event. Review requests,
// holds, and proposals can all precede either a refund or a payment.
function stage(event: ReplayEvent, bundle: ProofBundle) {
  const { receipt } = event;
  const { task } = bundle;
  if (receipt?.method === "Seal") return gnot(task.amount) + " GNOT in escrow";
  const verdict = receipt?.method === "RecordVerdict" && task.verdictHash && receipt.commitment === task.verdictHash;
  if (task.status === "REFUNDED" && (verdict ||
    (task.method === "expiry" && receipt?.method === "Reclaim") ||
    (task.method === "cancel" && receipt?.method === "CancelBounty"))) {
    return gnot(transfers(bundle).refund) + " GNOT refunded";
  }
  if (verdict && task.status === "SETTLED") return gnot(transfers(bundle).payout) + " GNOT paid";
  return event.title;
}

export function RaceReplay({ bundle, live, verified }: { bundle: ProofBundle; live: boolean; verified: boolean }) {
  const events = useMemo(() => replayEvents(bundle), [bundle]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMotionAllowed(!media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const last = events.length - 1;
  useEffect(() => {
    if (!playing || index >= last || !motionAllowed) return;
    const timer = window.setTimeout(() => setIndex(position => position + 1), 3000);
    return () => window.clearTimeout(timer);
  }, [playing, motionAllowed, index, last]);
  if (!events.length) return null;
  const current = Math.min(index, last);
  const event = events[current];
  const play = playing && current < last && motionAllowed;
  function select(position: number) {
    setPlaying(false);
    setIndex(position);
  }
  return (
    <section aria-label="Race Replay" className={styles.replay}>
      <div className={styles.row}>
        <h3><Flag size={18} aria-hidden /> Race Replay</h3>
        <span className={styles.caption}>{verified ? "Checked against chain" : live ? "Indexed events" : "Imported archive"}</span>
      </div>
      <ol className={styles.track} aria-label="On-chain receipts and signed review activity">
        {events.map((item, position) => (
          <li key={item.id}>
            <button type="button" aria-current={position === current ? "step" : undefined}
              onClick={() => select(position)}>
              <span>{String(position + 1).padStart(2, "0")} / {item.receipt ? "Block " + item.receipt.height : "Signed off-chain"}</span>
              <strong>{stage(item, bundle)}</strong>
            </button>
          </li>
        ))}
      </ol>
      <div className={"actions proof-controls " + styles.controls}>
        {motionAllowed && last > 0 && <button type="button" className="button primary" onClick={() => {
          if (play) setPlaying(false);
          else {
            if (current >= last) setIndex(0);
            setPlaying(true);
          }
        }}>{play ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}{play ? "Pause replay" : "Play replay"}</button>}
        <button type="button" className="button outline" disabled={current <= 0} onClick={() => select(current - 1)}>Previous event</button>
        <button type="button" className="button outline" disabled={current >= last} onClick={() => select(current + 1)}>Next event</button>
        <label>Timeline event{" "}
          <select value={current} onChange={e => select(Number(e.target.value))}>
            {events.map((item, position) => <option key={item.id} value={position}>{position + 1}. {item.title}</option>)}
          </select>
        </label>
      </div>
      <div className={styles.detail} aria-live={play ? "off" : "polite"} aria-atomic="true">
        <div className={styles.row}>
          <strong>{event.title} · {event.receipt?.method ?? "Signed off-chain"}</strong>
          <time dateTime={new Date(event.time).toISOString()}>{new Date(event.time).toUTCString()}</time>
        </div>
        {event.receipt && <p>Block {event.receipt.height}{live && <> · <a href={receiptURL(bundle.network, event.receipt)}
          target="_blank" rel="noopener noreferrer">Inspect transaction <ArrowUpRight size={13} aria-hidden /></a></>}</p>}
        <div className={styles.values} key={event.id}>
          {event.signer && <ProofValue label="Signer" value={event.signer} />}
          {event.receipt && <ProofValue label="Transaction hash" value={event.receipt.hash} />}
          {event.receipt?.commitment && <ProofValue label="Commitment" value={event.receipt.commitment} />}
        </div>
      </div>
    </section>
  );
}
