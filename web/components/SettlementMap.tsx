"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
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

export function SettlementMap({ receipts, escrow, payout, href }: Props) {
  const [selected, setSelected] = useState(2);
  const outcomes = [escrow + " GNOT locked", "Work submitted", payout + " GNOT paid"];
  const entry = receipts[selected];
  if (receipts.length !== sectors.length || !sectors.every((s, i) => receipts[i].method === s.method)) return null;
  const [cx, cy] = sectors[selected].end;

  return (
    <section className={styles.map} aria-label="Onyx payout replay">
      <svg viewBox="0 0 240 116" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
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
      <div className={styles.readout}>
        <div className={styles.head}>Onyx replay <span>0{selected + 1} / 03</span></div>
        <Link href={href}>
          <span aria-live="polite" aria-atomic="true">
            <strong>{outcomes[selected]}</strong>
            <small>Testnet · Block {entry.height.toLocaleString("en-US")}</small>
          </span>
          <ArrowUpRight size={20} aria-hidden />
        </Link>
        <div className={styles.controls}>
          <button aria-label="Previous receipt" onClick={() => setSelected((selected + 2) % 3)}><ChevronLeft size={16} /></button>
          {sectors.map(({ method }, i) => <button key={method} className={styles.segment}
            aria-label={outcomes[i]} aria-pressed={selected === i} onClick={() => setSelected(i)} />)}
          <button aria-label="Next receipt" onClick={() => setSelected((selected + 1) % 3)}><ChevronRight size={16} /></button>
        </div>
      </div>
    </section>
  );
}
