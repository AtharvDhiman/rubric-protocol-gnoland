"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { ProtocolHealthIndicators } from "@/components/Visualizations";
import { gnot } from "@/lib/circuit";
import { categories } from "@/lib/hash";
import { requestJson } from "@/lib/wallet-web";

type Data = {
  status: string;
  network: { chainId: string; realm: string };
  days: number;
  category: string | null;
  groups: { outcome: string; model: string; count: number; average_ms: number | null }[];
  quorum: { votes: number; verifiers: number; latest: number | null } | null;
  protocol?: {
    total: number;
    settled: number;
    refunded: number;
    disputed: number;
    teamBounties: number;
    settledTeam: number;
    uniqueCounterparties: number;
    volumeUgnot: number;
    returnedUgnot: number;
    feesUgnot: number;
    approvalPct: number | null;
    meanVerdictMs: number | null;
    meanSettlementMs: number | null;
  };
  ai?: {
    providers: { provider: string; model: string; status: string; count: number; avgLatencyMs: number; cachedCount: number }[];
    totalCalls: number;
    cacheHitRatePct: number;
    failureRatePct: number;
    breakers: { provider: string; state: string; failures: number; lastError: string }[];
  };
  agents?: {
    executions: number;
    succeeded: number;
    failed: number;
    avgDurationMs: number | null;
    activeVerifiers: number;
    queue: { status: string; count: number }[];
  };
  risk?: {
    observations: { riskCategory: string; severity: string; count: number }[];
  };
  infrastructure?: {
    rpcLatencyMs: number | null;
    chainHeight: number | null;
    indexedHeight: number | null;
    indexLagBlocks: number | null;
    databaseQueryMs: number;
    queueDepth: Record<string, number>;
    activeVerifiers: number;
    dataFreshnessMs: number | null;
  };
};

export default function VerificationMetrics() {
  const [days, setDays] = useState("7");
  const [category, setCategory] = useState("");
  const [metrics, setMetrics] = useState<Data>();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ days, ...(category ? { category } : {}) });
    requestJson<Data>("/api/v2/metrics?" + qs.toString(), { signal: controller.signal })
      .then(setMetrics)
      .catch((error) => {
        if (!controller.signal.aborted) setNotice(error.message);
      });
    return () => controller.abort();
  }, [days, category]);

  const queueCounts = metrics?.infrastructure?.queueDepth ?? {};
  const queuedTotal = Object.entries(queueCounts)
    .filter(([k]) => k !== "dead" && k !== "completed")
    .reduce((sum, [, v]) => sum + v, 0);

  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label="PHASE 15 · PROTOCOL, AI, AGENT, RISK & INFRASTRUCTURE ANALYTICS"
        title="Circuit Telemetry"
        description="Real indexed metrics and measured runtime latencies across Gno escrow, multi-provider AI, autonomous agents, and queue health."
      />

      {metrics?.infrastructure && (
        <div style={{ marginBottom: 18 }}>
          <ProtocolHealthIndicators
            rpcLatencyMs={metrics.infrastructure.rpcLatencyMs}
            databaseQueryMs={metrics.infrastructure.databaseQueryMs}
            indexLagBlocks={metrics.infrastructure.indexLagBlocks}
            activeVerifiers={metrics.infrastructure.activeVerifiers}
            queuedJobs={queuedTotal}
            deadJobs={queueCounts.dead ?? 0}
          />
        </div>
      )}

      <section className="panel form">
        <div className="form-row">
          <label>
            Time range
            <select
              value={days}
              onChange={(e) => {
                setMetrics(undefined);
                setNotice("");
                setDays(e.target.value);
              }}
            >
              <option value="1">Last 24 hours</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </select>
          </label>
          <label>
            Category filter
            <select
              value={category}
              onChange={(e) => {
                setMetrics(undefined);
                setNotice("");
                setCategory(e.target.value);
              }}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>

        {notice && <p className="message fault" role="alert">{notice}</p>}
        {metrics && (
          <p className="muted">
            Chain: {metrics.network.chainId} · Realm: {metrics.status} · All numbers reflect measured indexed database
            and RPC observations only (zero fabricated metrics).
          </p>
        )}

        {metrics?.protocol && (
          <div className="metrics">
            <div className="panel metric">
              <span>Indexed Bounties / Settled</span>
              <strong>
                {metrics.protocol.total} / {metrics.protocol.settled}
              </strong>
            </div>
            <div className="panel metric">
              <span>Volume / Fees (GNOT)</span>
              <strong>
                {gnot(metrics.protocol.volumeUgnot)} / {gnot(metrics.protocol.feesUgnot)}
              </strong>
            </div>
            <div className="panel metric">
              <span>Unique Counterparties</span>
              <strong>{metrics.protocol.uniqueCounterparties}</strong>
            </div>
            <div className="panel metric">
              <span>Disputed / Refunded / Team</span>
              <strong>
                {metrics.protocol.disputed} / {metrics.protocol.refunded} / {metrics.protocol.teamBounties}
              </strong>
            </div>
            <div className="panel metric">
              <span>AI Calls / Cache Hit Rate</span>
              <strong>
                {metrics.ai?.totalCalls ?? 0} / {metrics.ai?.cacheHitRatePct ?? 0}%
              </strong>
            </div>
            <div className="panel metric">
              <span>Agent Executions (OK / Fail)</span>
              <strong>
                {metrics.agents?.succeeded ?? 0} / {metrics.agents?.failed ?? 0}
              </strong>
            </div>
          </div>
        )}

        <h2>Verification Outcomes by Model</h2>
        {metrics?.groups.length ? (
          <dl>
            {metrics.groups.map((entry) => (
              <div key={entry.outcome + ":" + entry.model}>
                <dt>
                  {entry.outcome.replaceAll("_", " ")} · {entry.model || "No model recorded"}
                </dt>
                <dd>
                  {entry.count} runs · {entry.average_ms === null ? "Unknown latency" : `${entry.average_ms} ms mean duration`}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="muted">
            {metrics ? "No versioned verification runs in this period." : notice ? "Metrics are unavailable." : "Loading metrics…"}
          </p>
        )}

        {metrics?.ai && metrics.ai.providers.length > 0 && (
          <div>
            <h2>AI Provider Latency &amp; Reliability</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Model</th>
                    <th>Status</th>
                    <th>Count</th>
                    <th>Cached</th>
                    <th>Mean Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.ai.providers.map((p, idx) => (
                    <tr key={idx}>
                      <td>{p.provider}</td>
                      <td>{p.model}</td>
                      <td>{p.status}</td>
                      <td>{p.count}</td>
                      <td>{p.cachedCount}</td>
                      <td>{p.avgLatencyMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {metrics?.risk && metrics.risk.observations.length > 0 && (
          <div>
            <h2>Advisory Risk Observation Distribution</h2>
            <ul>
              {metrics.risk.observations.map((r, idx) => (
                <li key={idx}>
                  {r.riskCategory} ({r.severity}): {r.count} recorded findings
                </li>
              ))}
            </ul>
          </div>
        )}

        {metrics?.quorum && (
          <section>
            <h2>Indexed verifier activity</h2>
            <p>
              {metrics.quorum.votes} votes · {metrics.quorum.verifiers} participating wallets
            </p>
            {metrics.quorum.latest !== null && (
              <p>Latest confirmed vote {new Date(metrics.quorum.latest).toLocaleString()}</p>
            )}
          </section>
        )}

        <div className="actions">
          <Link href="/circuit?view=stats" className="button outline">
            View chain and queue telemetry
          </Link>
          <Link href="/pit-wall" className="button outline">
            Open Pit Wall
          </Link>
          <Link href="/safety-car" className="button outline">
            Inspect Safety Car Graph
          </Link>
        </div>
      </section>
    </div>
  );
}
