"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { executionMatches, preparedContentMatches, recentRuns, type AgentExecution } from "@/lib/agent-activity";
import { taskSchema, type CircuitNetwork } from "@/lib/circuit";
import { assertRouteNetwork } from "@/lib/realm-paths";
import { useRealmPaths } from "@/lib/use-realm-paths";
import { requestJson } from "@/lib/wallet-web";
import styles from "./garage.module.css";

function AgentRun({ run }: { run: AgentExecution }) {
  const { prefix, circuitApi, v24, v25 } = useRealmPaths();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ text: string; hasProof: boolean }>();
  async function compare() {
    setChecking(true);
    setResult(undefined);
    try {
      const record = await requestJson<{ ready: boolean; network: CircuitNetwork; task: unknown }>(
        circuitApi + "?id=" + run.task);
      assertRouteNetwork(record.network, v24, v25);
      const task = taskSchema.parse(record.task);
      if (!record.ready || task.id !== run.task) throw new Error();
      const hasProof = preparedContentMatches(run, task);
      const text = executionMatches(run, task) ? `Worker and submission hash match · ${task.status.toLowerCase()}`
        : hasProof ? `The content matches. A separate worker wallet signed the submission · ${task.status.toLowerCase()}`
        : !task.submissionHash ? "No submission on chain yet." : "The submitted work differs from this run.";
      setResult({ text, hasProof });
    } catch { setResult({ text: "Could not read this bounty. Try again.", hasProof: false }); }
    finally { setChecking(false); }
  }
  const prepared = run.status === "success";
  return (
    <li>
      <div>
        <Link href={prefix + "/circuit?id=" + run.task}>Bounty {run.task.slice(0, 10)}… <ArrowUpRight size={14} /></Link>
        <small>{new Date(run.created_at).toLocaleString()}</small>
      </div>
      <Link href={prefix + "/passport/" + run.agent_wallet}>Agent {run.agent_wallet.slice(0, 10)}…</Link>
      <span className={prepared ? "pill lime" : "pill warn"}>{prepared ? "Prepared" : "Withheld"}</span>
      {prepared && <button type="button" className="button outline" disabled={checking} onClick={compare}>
        {checking ? "Checking…" : "Compare on chain"}
      </button>}
      {result && <p role="status">{result.text} {result.hasProof &&
        <Link href={prefix + "/proof/" + run.task}>Inspect proof ↗</Link>}</p>}
    </li>
  );
}

export function AgentActivity({ executions, jobs, refresh }: {
  executions: AgentExecution[]; jobs: { id: string; task: string; capability: string; status: string }[];
  refresh: () => Promise<void>;
}) {
  const { prefix } = useRealmPaths();
  const runs = recentRuns(executions).slice(0, 4);
  const active = jobs.filter(job => ["queued", "retry", "running"].includes(job.status));
  const [loading, setLoading] = useState(false);
  return (
    <section className={"panel " + styles.activity} aria-label="Agent activity">
      <div className={styles.top}>
        <h2>Recent agent activity</h2>
        <button className="button outline" type="button" disabled={loading}
          onClick={async () => { setLoading(true); try { await refresh(); } finally { setLoading(false); } }}>
          <RefreshCw size={15} aria-hidden="true" />{loading ? "Refreshing…" : "Refresh jobs"}
        </button>
      </div>
      {active.length > 0 && <div className="actions">
        <strong>Active jobs</strong>
        {active.slice(0, 5).map(job => <Link key={job.id} href={prefix + "/circuit?id=" + job.task}>
          {job.capability} · {job.status} ↗
        </Link>)}
      </div>}
      {runs.length > 0 ? <>
        <p>Agents prepare unsigned submissions. Compare the wallet and evidence hash with the current on-chain record.</p>
        <ul>{runs.map(run => <AgentRun key={run.id} run={run} />)}</ul>
      </> : <p>No recent completed runs. <Link href="#open-bounties">Browse open bounties ↘</Link></p>}
    </section>
  );
}
