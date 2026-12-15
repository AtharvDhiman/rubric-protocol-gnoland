"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { RubricClient } from "@/lib/agent-sdk";

type Jobs = Awaited<ReturnType<RubricClient["getVerifierJobs"]>>;

export function VerifierJobs() {
  const { v24, v25, prefix } = useRealmPaths();
  const [wallet, setWallet] = useState("");
  const [result, setResult] = useState<Jobs>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(address: string, cursor?: string) {
    setBusy(true);
    setNotice("");
    if (!cursor) setResult(undefined);
    try {
      const data = await new RubricClient(window.location.origin, fetch, v25 ? { version: "V25" } : v24 ? { version: "V24" } : {}).getVerifierJobs(address, cursor);
      setWallet(address);
      setResult(data);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Verifier jobs are unavailable.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load(String(new FormData(event.currentTarget).get("wallet") ?? "").trim());
  }

  return <section className="panel form">
    <h2>Verifier jobs</h2>
    <p>Find submissions awaiting a vote from a registered Gno wallet.</p>
    <form className="form" onSubmit={submit}>
      <label>Verifier wallet<input name="wallet" maxLength={40} required disabled={busy} /></label>
      <button className="button outline" disabled={busy}>{busy ? "Looking up…" : "Find jobs"}</button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {result && !result.jobs && <p role="status">The configured realm has no quorum voting support.</p>}
    {result?.jobs && (result.jobs.length ? <ul>{result.jobs.map(job =>
      <li key={job.id}><Link href={`${prefix}/workflows?id=${job.id}`}>Bounty {job.id.slice(0, 8)}</Link> · Vote by{" "}
        <time dateTime={new Date(job.voteUntil * 1000).toISOString()}>{new Date(job.voteUntil * 1000).toLocaleString()}</time>
      </li>)}</ul> : <p role="status">No pending assignments on this page.</p>)}
    {result?.nextCursor && <button className="button outline" disabled={busy}
      onClick={() => void load(wallet, result.nextCursor ?? undefined)}>Next page</button>}
  </section>;
}
