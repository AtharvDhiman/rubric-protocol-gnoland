import Link from "next/link";
import type { indexAnalytics } from "@/lib/server/storage";
import { gnot, type Stats, type RealmConfig } from "@/lib/circuit";
import type { health, queue } from "@/lib/server/dashboard";

export type Report = {
  analytics: Awaited<ReturnType<typeof indexAnalytics>>;
  health: Awaited<ReturnType<typeof health>>;
  queue: Awaited<ReturnType<typeof queue>>;
};

function Metrics({ rows }: { rows: [string, string | number][] }) {
  return (
    <div className="metrics">
      {rows.map(([label, value]) => (
        <div key={label} className="panel metric">
          <strong>{value}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

const date = (value: number | null) => (value ? new Date(value).toLocaleString() : "—");

export function Telemetry({
  report,
  stats,
  config,
  monitor,
  circuitPath = "/circuit",
}: {
  report: Report;
  stats: Stats;
  config: RealmConfig;
  monitor: boolean;
  circuitPath?: "/circuit" | "/v24/circuit" | "/v25/circuit" | "/mainnet/circuit";
}) {
  const { health: h, analytics: a, queue } = report;
  const lag = h.lagBlocks == null ? "Unknown" : h.lagBlocks === 0 ? "Caught up"
    : `${h.lagBlocks} block${h.lagBlocks === 1 ? "" : "s"} behind`;
  const heartbeat = h.monitor === "Running" ? "Recent" : h.monitor;
  const retries = h.scheduledRetries === "configured" ? "Configured" :
    h.scheduledRetries === "off" ? "Off" : "Unavailable";
  const activeJobs = h.jobs.reduce((count, job) =>
    ["queued", "running", "retry"].includes(job.status) ? count + job.count : count, 0);
  return (
    <div className="report">
      {monitor ? (
        <>
          <Metrics
            rows={[
              ["Receipt index", lag],
              ["Verifier heartbeat", heartbeat],
              ["Automatic retries", retries],
              ["Active verifier jobs", activeJobs],
              ["In review", stats.held],
              ...(stats.disputed === undefined ? [] : [["Disputed", stats.disputed] as [string, number]]),
            ]}
          />
          <section className="panel detail">
            <h2>Verification activity</h2>
            <p>
              Latest heartbeat · {date(h.lastRun)}
              <br />
              Last recorded result · {date(h.lastWork)}
            </p>
            <p>
              {h.scheduledRetries === "configured"
                ? "The scheduled verifier can retry eligible jobs within its shared budget."
                : h.scheduledRetries === "off"
                  ? "Scheduled retries are off for this realm."
                  : "Scheduled retry readiness could not be confirmed."}
              {" "}An immediate check can also produce a heartbeat.
            </p>
            {h.result && <p>{h.result}</p>}
          </section>
          <section className="panel detail">
            <h2>Verification queue</h2>
            {queue.length === 0 && <p>No submissions waiting.</p>}
            {queue.map((row) => (
              <Link className="queue-row" href={`${circuitPath}?id=${row.id}`} key={row.id}>
                <strong>{row.title} ↗</strong>
                <span>
                  {row.status === "dead" ? "Needs operator attention" : row.pending ? "In progress" : row.status === "retry" ? "Waiting for retry" : "Verifier queue"}
                </span>
                {row.note && <p>{row.note}</p>}
                <small>{row.attempts} attempts · queued {new Date(row.queuedAt).toLocaleString()}</small>
                {row.retry && <small>Eligible for retry after {date(row.retry)}</small>}
              </Link>
            ))}
          </section>
        </>
      ) : (
        <>
          <Metrics
            rows={[
              ["Indexed bounties", a.total],
              ["Active bounties", stats.open + stats.submitted + stats.held + (stats.proposed ?? 0) + (stats.disputed ?? 0)],
              ["Posters", a.posters],
              ["Workers", a.workers],
              ["Open", stats.open],
              ["Verifying", stats.submitted],
              ["In review", stats.held],
              ...(stats.proposed === undefined ? [] : [["Challenge window", stats.proposed] as [string, number]]),
              ...(stats.disputed === undefined ? [] : [["Disputed", stats.disputed] as [string, number]]),
              ["Paid", stats.settled],
              ["Refunded", stats.refunded],
              ["Expired and reclaimed", a.expired],
              ["Cancelled", a.cancelled],
              ["Funded GNOT", gnot(a.volume)],
              ["Locked GNOT", gnot(stats.locked)],
              ["Worker payouts · GNOT", gnot(stats.paid)],
              ["Refunds · GNOT", gnot(stats.returned ?? a.returned)],
              ["Fees · GNOT", gnot(stats.fees ?? a.fees)],
              ["Verdict approval", a.approval === null ? "—" : a.approval + "%"],
              ["Verdict rejection", a.approval === null ? "—" : (100 - a.approval) + "%"],
              ["AI decisions", a.ai],
              ["Human decisions", a.humans],
              ["Mean AI confidence", a.confidence === null ? "—" : a.confidence + "%"],
              ["Mean submission to initial verdict", a.meanVerdictMs === null ? "—" : (a.meanVerdictMs / 1000).toFixed(1) + " s"],
              ["Mean funding to settlement or refund", a.meanSettlementMs === null ? "—" : (a.meanSettlementMs / 1000).toFixed(1) + " s"],
            ]}
          />
          {(a.verdictTimingSamples > 0 || a.settlementTimingSamples > 0) && (
            <p className="message">
              Timing uses {a.verdictTimingSamples} verdicts and {a.settlementTimingSamples} settlements or refunds with matching indexed receipt pairs.
            </p>
          )}
          <section className="panel detail">
            <h2>Tasks by category</h2>
            {!a.total && <p>No tasks yet.</p>}
            {a.categories.map(([label, n]) => (
              <Link key={label} className="distribution" href={`${circuitPath}?category=${label}`}>
                <span>{label}</span>
                <progress value={n} max={a.total} />
                <strong>{n}</strong>
              </Link>
            ))}
          </section>
        </>
      )}
      <section className="panel detail">
        <h2>Receipt coverage</h2>
        <p>Chain head · {h.height ?? "Unavailable"}<br />Indexed through · {h.indexed || "Unavailable"}</p>
        <p>{h.lagBlocks == null ? "Receipt lag is unknown." : lag}</p>
        <small>Indexed marketplace counts reflect the latest saved checkpoint. The verifier heartbeat tracks separate work.</small>
      </section>
      <section className="panel detail">
        <h2>Verifier health</h2>
        <p>RPC status latency · {h.rpcLatency == null ? "Unavailable" : h.rpcLatency + " ms"}</p>
        {!monitor && <p>Verifier heartbeat · {heartbeat}<br />Automatic retries · {retries}</p>}
        {h.jobs.length > 0 && <p>{h.jobs.map(job=>job.count + " " + job.status).join(" · ")}</p>}
        <p>
          {h.model} · {h.configured ? "API key configured" : "Missing API key"} · {h.threshold}% confidence
          threshold
        </p>
        <p>
          {h.used} / {h.limit} daily model requests used ·{" "}
          {h.signerMatches ? "Signer matches realm" : "Signer unavailable or mismatched"}
        </p>
        <code>{config.verifier}</code>
        <p>
          {h.funds
            ? `${gnot(h.funds.balance)} GNOT · ${h.funded ? "Fee reserve available" : "Check fee budget or balance"}`
            : "Balance unavailable"}
        </p>
        <Link className="eyebrow" href={`${circuitPath}?view=${monitor ? "stats" : "monitor"}`}>
          {monitor ? "Telemetry" : "Open monitor"} ↗
        </Link>
      </section>
    </div>
  );
}
