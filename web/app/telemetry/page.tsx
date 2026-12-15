"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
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
  const { api, prefix } = useRealmPaths();
  const [days, setDays] = useState("7");
  const [category, setCategory] = useState("");
  const [metrics, setMetrics] = useState<Data>();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ days, ...(category ? { category } : {}) });
    requestJson<Data>(api + "/metrics?" + qs.toString(), { signal: controller.signal })
      .then(setMetrics)
      .catch((error) => {
        if (!controller.signal.aborted) setNotice(error.message);
      });
    return () => controller.abort();
  }, [api, days, category]);

  const queueCounts = metrics?.infrastructure?.queueDepth ?? {};
  const queuedTotal = Object.entries(queueCounts)
    .filter(([k]) => k !== "dead" && k !== "completed")
    .reduce((sum, [, v]) => sum + v, 0);

  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label="PROTOCOL, AI, AGENT, RISK & INFRASTRUCTURE ANALYTICS"
        title="Circuit Telemetry"
        description="Track escrow, verification decisions and agent jobs. Open the monitor to check receipt coverage and pending retries."
      />
      <div className="actions">
        <Link href={prefix + "/circuit?view=monitor"} className="button outline">
          Open verification monitor ↗
        </Link>
      </div>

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
            Activity time range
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
            Bounty category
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

        <p className="muted">
          The time range covers verification runs, AI calls, agent executions, risk observations and verifier votes
          across all categories. Infrastructure and queue health show the latest snapshot.
        </p>
        {notice && <p className="message fault" role="alert">{notice}</p>}
        {metrics && (
          <p className="muted">
            {metrics.network.chainId} · Realm {metrics.status}
          </p>
        )}

        {metrics?.protocol && (
          <>
            <h2>Indexed bounties · {metrics.category ?? "All categories"}</h2>
            <p className="muted">
              The category applies to all-time bounty totals and approval rates. Timing uses up to 100 recent
              verdicts and settlements in this category with matching receipts.
            </p>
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
                <span>Returned (GNOT) / Approval</span>
                <strong>
                  {gnot(metrics.protocol.returnedUgnot)} / {metrics.protocol.approvalPct === null ? "—" : metrics.protocol.approvalPct + "%"}
                </strong>
              </div>
              <div className="panel metric">
                <span>Mean verdict / settlement time</span>
                <strong>
                  {elapsed(metrics.protocol.meanVerdictMs)} / {elapsed(metrics.protocol.meanSettlementMs)}
                </strong>
              </div>
            </div>
            <h2>Activity across all categories · {metrics.days === 1 ? "Last 24 hours" : `Last ${metrics.days} days`}</h2>
            <div className="metrics">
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
          </>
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
          <Link href={prefix + "/circuit?view=stats"} className="button outline">
            View chain and queue telemetry
          </Link>
          <Link href={prefix + "/pit-wall"} className="button outline">
            Open Pit Wall
          </Link>
          <Link href={prefix + "/safety-car"} className="button outline">
            Inspect Safety Car Graph
          </Link>
        </div>
      </section>
    </div>
  );
}

function elapsed(ms: number | null) {
  if (ms === null) return "—";
  if (ms < 1_000) return ms + " ms";
  if (ms < 60_000) return (ms / 1_000).toFixed(1) + " s";
  if (ms < 3_600_000) return (ms / 60_000).toFixed(1) + " min";
  return (ms / 3_600_000).toFixed(1) + " h";
}
