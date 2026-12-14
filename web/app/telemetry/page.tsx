"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { requestJson } from "@/lib/wallet-web";

type Data = {
  status: string; network: { chainId: string };
  groups: { outcome: string; model: string; count: number; average_ms: number | null }[];
  quorum: { votes: number; verifiers: number; latest: number | null } | null;
};

export default function VerificationMetrics() {
  const [days, setDays] = useState("7");
  const [metrics, setMetrics] = useState<Data>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    requestJson<Data>("/api/v2/metrics?days=" + days, { signal: controller.signal })
      .then(setMetrics).catch(error => { if (!controller.signal.aborted) setNotice(error.message); });
    return () => controller.abort();
  }, [days]);
  return <div className="wrap dashboard">
    <DashboardHeader label="VERIFICATION METRICS" title="Circuit Telemetry" description="Runs grouped by model and decision, including operational failures." />
    <section className="panel form">
      <label>Time range<select value={days} onChange={e => { setMetrics(undefined); setNotice(""); setDays(e.target.value); }}>
        <option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
      </select></label>
      {notice && <p role="alert">{notice}</p>}
      {metrics && <p>{metrics.network.chainId} · Realm {metrics.status}</p>}
      {metrics?.groups.length ? <dl>{metrics.groups.map(entry => <div key={entry.outcome + ":" + entry.model}>
        <dt>{entry.outcome.replaceAll("_", " ")} · {entry.model || "No model recorded"}</dt>
        <dd>{entry.count} runs · {entry.average_ms === null ? "Unknown latency" : `${entry.average_ms} ms mean duration`}</dd>
      </div>)}</dl> : <p>{metrics ? "No versioned verification runs in this period." : notice ? "Metrics are unavailable." : "Loading metrics…"}</p>}
      {metrics?.quorum && <section>
        <h2>Indexed verifier activity</h2>
        <p>{metrics.quorum.votes} votes · {metrics.quorum.verifiers} participating wallets</p>
        {metrics.quorum.latest !== null && <p>Latest confirmed vote {new Date(metrics.quorum.latest).toLocaleString()}</p>}
      </section>}
      <Link href="/circuit?view=stats">View chain and queue telemetry</Link>
      <Link href="/pit-wall">Inspect a bounty’s verifier history</Link>
    </section>
  </div>;
}
