"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, ShieldCheck } from "lucide-react";
import { chain, height, realm, uploadHash, enablement } from "@/lib/mainnet-deployment.mjs";
import { ProofValue } from "./ProofValue";
import styles from "./MainnetReceipt.module.css";

const links = [
  ["Open realm", `https://${realm}`],
  ["Upload transaction", `https://rpc.gno.land/tx?hash=0x${uploadHash}`],
  ["Activation transaction", `https://rpc.gno.land/tx?hash=0x${enablement.hash}`],
  ["Check GPAS", `https://gpas.gno.land/?path=${encodeURIComponent(realm)}`],
] as const;

export function MainnetReceipt() {
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");

  async function check() {
    setChecking(true);
    setStatus("Checking both transactions and the current realm status…");
    try {
      const response = await fetch("/api/mainnet/deployment", { cache: "no-store", signal: AbortSignal.timeout(33_000) });
      if (response.status === 429) {
        setStatus("Please wait a minute before checking again.");
        return;
      }
      if (!response.ok) throw new Error();
      const report = await response.json();
      if (report.chain !== chain || report.realm !== realm || report.upload?.verified !== true ||
          report.upload.hash !== uploadHash || report.upload.height !== height ||
          !Number.isSafeInteger(report.observedHeight) || report.observedHeight < height) throw new Error();
      const at = report.observedHeight.toLocaleString("en-US");
      if (report.activation === "live" && report.callable === true && typeof report.paused === "boolean") {
        if (report.enablement?.verified !== true || report.enablement.hash !== enablement.hash ||
            report.enablement.height !== enablement.height || report.observedHeight < enablement.height ||
            report.enablement.storageDeposit !== enablement.storageDeposit) throw new Error();
        setStatus(`Upload and activation verified. Realm live. New deposits ${report.paused ? "paused" : "enabled"}. Checked at block ${at}.`);
      } else if (!report.callable && (report.activation === "pending" || report.activation === "rejected")) {
        setStatus(`Upload verified. Activation ${report.activation}. Checked at block ${at}.`);
      } else throw new Error();
    } catch {
      setStatus("Could not confirm the current status. Retry or check the transaction link.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <section className={styles.receipt} id="mainnet" aria-labelledby="mainnet-title">
      <div className={styles.heading}>
        <h2 id="mainnet-title">Mainnet deployment</h2>
        <span>{chain} · Block {height.toLocaleString("en-US")}</span>
      </div>
      <div className={styles.links}>
        {links.map(([title, href]) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer">
            {title} <ExternalLink size={14} aria-hidden />
          </a>
        ))}
      </div>
      <ProofValue label="Realm" copyLabel="Copy mainnet realm path" value={realm} />
      <div className={styles.controls}>
        <Link href="/mainnet" className="button outline">Mainnet overview</Link>
        <Link href="/mainnet/proof/702d950439034efc8ab51faa09479b03" className="button outline">Mainnet payout proof</Link>
        <button type="button" disabled={checking} onClick={() => void check()}>
          <ShieldCheck aria-hidden size={16} /> {checking ? "Checking…" : "Verify mainnet"}
        </button>
        <div>
          <p role="status">{status}</p>
          <p>Bounty payouts shown here use Onyx test GNOT.</p>
        </div>
      </div>
    </section>
  );
}
