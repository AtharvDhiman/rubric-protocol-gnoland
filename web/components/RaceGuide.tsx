"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

const stages = [
  ["Starting grid", "Built for proof", "Post a bounty with criteria a worker and a verifier can both apply."],
  ["Lock in", "Seal the deal", "Fund the bounty in GNOT. Gno.land records the criteria hash and locks the payment in one transaction."],
  ["Full throttle", "Let work speak", "Submit the deliverable as text and commit its hash with your Gno.land wallet."],
  ["Pit stop", "Check the evidence", "The verifier evaluates each sealed clause. Uncertain rulings can go to an independent reviewer."],
  ["Race control", "Inspect the verdict", "Read the finding on every clause and check its digest against the signed on-chain record."],
  ["Finish line", "Settle the bounty", "An approval pays the worker less the 2% protocol fee. Rejection or expiry returns the full bounty to the poster."],
  ["Parc fermé", "Review the record", "Browse the public proof trail and check aggregate settlement activity."],
];

export function RaceGuide() {
  const [lap, setLap] = useState(0);
  const [drive, setDrive] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!drive) return;
    const timer = window.setTimeout(() => {
      if (lap === stages.length - 1) setDrive(false);
      else setLap(lap + 1);
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [drive, lap]);
  const [phase, title, body] = stages[lap];
  return <section id="format" className="guide wrap">
    <div className="eyebrow"><span className="signal"/> RACE FORMAT</div>
    <div className="guide-top"><h2>THE PROOF <em>CIRCUIT.</em></h2><button className="button outline" onClick={() => { if (!drive && lap === 6) setLap(0); setDrive(!drive); }}>{drive ? "Pause drive" : "Auto drive"} <ArrowRight size={15}/></button></div>
    <div className="guide-grid">
      <ol className="stages" aria-label="Circuit stages">{stages.map(([name], i) =>
        <li key={name}><button aria-current={i === lap ? "step" : undefined} onClick={() => { setDrive(false); setLap(i); }}><span>{String(i + 1).padStart(2, "0")}</span>{name}<ArrowRight size={15}/></button></li>)}</ol>
      <div className="track-panel" ref={track}>
        <div className="track-line" aria-hidden="true"><span style={{ width: `${(lap + 1) / 7 * 100}%` }}/></div>
        <article className="stage-story" key={phase} aria-live={drive ? "off" : "polite"}>
          <span className="eyebrow">{String(lap + 1).padStart(2, "0")} / 07 · {phase}</span>
          <h3>{title}</h3><p>{body}</p>
        </article>
        <button className="button outline" onClick={() => { setDrive(false); setLap((lap + 1) % stages.length); }}>{lap === 6 ? "Restart lap" : "Next sector"} <ArrowRight size={15}/></button>
      </div>
    </div>
  </section>;
}
