"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight, Crosshair, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./SettlementMap.module.css";

// The three sectors correspond to a single archived Adena bounty, in block order.
const sectors = [
  { method: "Seal", path: "M44 87 15 67 Q6 60 14 52 L49 18 Q55 12 64 14 L99 22 Q105 24 104 31 L100 45", end: [100,45] },
  { method: "SubmitWork", path: "M100 45 Q99 52 107 50 L145 36 Q151 34 155 40 L170 58 Q175 65 182 59 L212 31 Q220 25 226 33 Q231 40 222 49 L186 88", end: [186,88] },
  { method: "RecordVerdict", path: "M186 88 Q178 97 166 95 L128 88 Q121 87 114 89 L82 99 Q71 103 62 98 L44 87", end: [44,87] },
];

type Props = {
  href: string;
  receipts: { method: string; height: number }[];
  escrow: string;
  payout: string;
};

const phases = ["Seal", "Submit", "Payout"];

// The instrument follows the three recorded events. Its ticks have no speed or time scale.
function CircuitDisplay({ selected, choose }: { selected: number; choose: (index: number) => void }) {
  return (
    <div className={styles.instrument} role="group" aria-label="Car overlay checkpoints">
      <svg viewBox="0 0 720 420" fill="none" aria-hidden>
        <g stroke="currentColor">
          <path opacity=".45" d="M18 224a342 185 0 0 1 684 0" strokeDasharray="1.5 6" strokeWidth="6" />
          <path opacity=".32" d="M26 224a334 177 0 0 1 668 0" />
          <path opacity=".17" d="M70 196C80 110 214 70 360 70S640 110 650 196" strokeDasharray="3 8" />
          <path opacity=".8" d="M4 217h28M18 211v12M688 217h28M702 211v12M360 23v22" />
          <path opacity=".6" d="M58 280v31l28 28h54m440 0h54l28-28v-31" />
          <path opacity=".32" d="M140 339h38l20 20h60M580 339h-38l-20 20h-60" strokeDasharray="3 6" />
          <path d="M344 358h32m-16-6v12" />
        </g>
        {[
          "M40 207Q47 131 183 83",
          "M194 79Q360 32 526 79",
          "M537 83Q673 131 680 207",
        ].map((d, i) => (
          <g key={d} className={i === selected ? styles.activeArc : undefined} opacity={i === selected ? 1 : .45}>
            <path d={d} stroke="currentColor" strokeWidth={i === selected ? 3 : 1.4} />
          </g>
        ))}
        <g stroke="var(--lime)" strokeWidth="2.5">
          <path d="M58 298v13l14 14m576 0 14-14v-13M152 339h13m390 0h13" />
        </g>
      </svg>
      {phases.map((phase, i) => (
        <button type="button" key={phase} aria-label={`0${i + 1} · ${phase}`} title={phase}
          aria-pressed={i === selected} onClick={() => choose(i)}>
          <span>0{i + 1}</span>
        </button>
      ))}
    </div>
  );
}

export function SettlementMap({ receipts, escrow, payout, href }: Props) {
  const [selected, setSelected] = useState(2);
  const [playing, setPlaying] = useState(false);
  const [display, setDisplay] = useState(true);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (selected === phases.length - 1) setPlaying(false);
      else setSelected(selected + 1);
    }, 2400);
    const stop = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener("visibilitychange", stop);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", stop);
    };
  }, [playing, selected]);
  function choose(index: number) {
    setPlaying(false);
    setSelected((index + phases.length) % phases.length);
  }
  const outcomes = [escrow + " GNOT locked", "Work submitted", payout + " GNOT paid"];
  const entry = receipts[selected];
  if (receipts.length !== sectors.length || !sectors.every((s, i) => receipts[i].method === s.method)) return null;
  const [cx, cy] = sectors[selected].end;

  return (
    <section className={styles.map} aria-label="Onyx payout replay">
      {display && <CircuitDisplay selected={selected} choose={choose} />}
      <div className={styles.console}>
        <svg className={styles.mini} viewBox="0 0 240 116" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {sectors.map(({ path, method }, i) => (
            <g key={method}>
              <path d={path} stroke="#090e0b" strokeWidth={11} />
              <path d={path} stroke={i <= selected ? "var(--lime)" : "#707c74"} strokeWidth={4.5} />
            </g>
          ))}
          {sectors.map(({ method, end }) => <circle key={method} cx={end[0]} cy={end[1]} r={4} fill="var(--paper)" />)}
          <circle cx={cx} cy={cy} r={13} fill="#d5ff3833" stroke="var(--lime)" />
          <circle cx={cx} cy={cy} r={7} stroke="#101413" strokeWidth={3} fill="var(--lime)" />
        </svg>
        <div className={styles.head}>
          <button type="button" className={styles.play}
            aria-label={playing ? "Pause Onyx replay" : "Play Onyx replay"}
            onClick={() => {
              if (!playing && selected === phases.length - 1) setSelected(0);
              setPlaying(!playing);
            }}>
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <span>Onyx replay <small>Testnet / 0{selected + 1} of 03</small></span>
        </div>
        <div className={styles.controls} role="group" aria-label="Transaction steps">
          <button aria-label="Previous receipt" onClick={() => choose(selected - 1)}><ChevronLeft size={18} /></button>
          {sectors.map(({ method }, i) => (
            <button key={method} className={styles.segment} data-complete={i < selected}
              aria-label={outcomes[i]} aria-pressed={selected === i} onClick={() => choose(i)}>
              <span>0{i + 1}</span> {phases[i]}
            </button>
          ))}
          <button aria-label="Next receipt" onClick={() => choose(selected + 1)}><ChevronRight size={18} /></button>
        </div>
        <Link className={styles.readout} href={href}>
          <span aria-live="polite" aria-atomic="true">
            <strong>{outcomes[selected]}</strong>
            <small>Block {entry.height.toLocaleString("en-US")}</small>
          </span>
          <ArrowUpRight size={20} aria-hidden />
        </Link>
        <button className={styles.toggle} type="button" aria-label="HUD car overlay" aria-pressed={display}
          title={display ? "Hide car overlay" : "Show car overlay"} onClick={() => setDisplay(!display)}>
          <Crosshair size={17} />
          <span>HUD</span>
        </button>
      </div>
    </section>
  );
}
