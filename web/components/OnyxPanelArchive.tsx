"use client";

import dynamic from "next/dynamic";
import { ExternalLink } from "lucide-react";
import { onyxTxURL } from "@/lib/onyx-proofs";
import type { panelArchive } from "@/lib/onyx-v25-panel";
import { gnot } from "@/lib/circuit";
import { transfers } from "@/lib/proof";
import styles from "./PanelProgress.module.css";

// The interactive certificate renders dates in the viewer's time zone.
const Certificate = dynamic(() => import("./ProofExplorer").then(m => m.Certificate), {
  ssr: false, loading: () => <p className="message" role="status">Loading certificate…</p>,
});
type Archive = NonNullable<ReturnType<typeof panelArchive>>;

function Stamp({ time }: { time: number }) {
  const date = new Date(time).toISOString();
  return <time dateTime={date}>{date.slice(11, 19)} UTC</time>;
}

export function OnyxPanelArchive({ record }: { record: Archive }) {
  const { bundle, dispute, opensAt, payout } = record;
  return <>
    <section className={styles.panel} aria-label="Five-minute vote timeline">
      <div className={styles.row}>
        <div>
          <span>5-minute commitment window · {new Date(dispute.time).toISOString().slice(0, 10)} UTC</span>
          <h3>{gnot(transfers(bundle).payout)} test GNOT to the worker</h3>
        </div>
        <a className="button primary" href={onyxTxURL(payout)} target="_blank" rel="noopener noreferrer">
          Payout transaction <ExternalLink size={15} aria-hidden />
        </a>
      </div>
      <div className={styles.tallies}>
        <div><span>Dispute opened</span><strong><Stamp time={dispute.time} /></strong></div>
        <div><span>Reveal opened</span><strong><Stamp time={opensAt} /></strong></div>
        <div><span>Worker paid</span><strong><Stamp time={payout.time} /></strong></div>
      </div>
      <p>Reviewers committed their votes privately. The deciding reveal and payment share block {payout.height.toLocaleString("en-US")}.</p>
    </section>
    <Certificate bundle={bundle} live={false} archive />
  </>;
}
