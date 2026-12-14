"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { WalletWebButton } from "@/components/WalletWebButton";
import { idPattern } from "@/lib/circuit";
import type { VerificationTrace } from "@/lib/verifier";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";

type Run = {
  id: string; rubric: string; submission: string; policy: string; attempt: number; outcome: string | null;
  model: string | null; started_at: number; finished_at: number | null; interrupted: boolean;
  result: { heldReason?: string; trace?: VerificationTrace } | null;
};
type Report = { runs: Run[]; queue: { status: string; detail: string } | null };

export default function PitWall() {
  const session = useWalletWebSession();
  const [report, setReport] = useState<{ wallet: string; value: Report } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const value = report?.wallet === session.wallet ? report?.value : undefined;

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wallet = session.wallet;
    if (!wallet || busy) return;
    const id = String(new FormData(event.currentTarget).get("id") ?? "").trim();
    if (!idPattern.test(id)) { setMessage("Enter a valid 32-character bounty ID."); return; }
    setBusy(true);
    setReport(null);
    setMessage("");
    try {
      setReport({ wallet, value: await requestJson<Report>("/api/v2/runs?id=" + id) });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load runs.");
    } finally { setBusy(false); }
  }

  return <div className="wrap dash">
    <DashboardHeader label="VERIFIER OPERATIONS" title="Pit Wall" description="Inspect the verifier queue, model attempts and structured findings for a bounty you can review.">
      <WalletWebButton session={session} />
    </DashboardHeader>
    <section className="panel form">
      {session.wallet ? <form className="form" onSubmit={load}>
        <label>Bounty ID<input name="id" maxLength={32} required /></label>
        <button type="submit" className="button primary" disabled={busy}>{busy ? "Loading…" : "Load or refresh run history"}</button>
      </form> : <p>Sign in with the bounty creator, worker or a reviewer wallet to inspect private run history.</p>}
      <p role="status">{message}</p>
      {value && <>
        {value.queue && <p>Queue · {value.queue.status} · {value.queue.detail}</p>}
        {value.runs.length ? <ol className="form">{value.runs.map(run => <li key={run.id}>
          <details>
            <summary>Attempt {run.attempt} · {run.outcome ?? (run.interrupted ? "Interrupted" : "Running")} · {new Date(run.started_at).toLocaleString()}</summary>
            <p>{run.policy} · {run.model || "No model recorded"} · {run.finished_at === null ? "Pending" : `${run.finished_at - run.started_at} ms`}</p>
            <p className="artifact-digest">Submission {run.submission}</p>
            {run.result?.heldReason && <p>{run.result.heldReason}</p>}
            {run.result?.trace?.findings && <ul>{run.result.trace.findings.map((item, index) =>
              <li key={index}>{item.agent} · {item.index === undefined ? "" : `Criterion ${item.index + 1} · `}{item.status} · {item.detail}</li>)}</ul>}
          </details>
        </li>)}</ol> : <p>No versioned run history is stored for this bounty.</p>}
      </>}
      <Link href="/proof">Browse public proofs</Link>
    </section>
  </div>;
}
