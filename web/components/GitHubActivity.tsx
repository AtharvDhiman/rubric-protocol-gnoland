"use client";

import { useState, type FormEvent } from "react";
import { requestJson } from "@/lib/wallet-web";

type Activity = { event: string; action: string; resource: string; time: number };

export function GitHubActivity() {
  const [entries, setEntries] = useState<Activity[] | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("repo") ?? "").trim();
    if (!value || busy) return;
    setEntries(null);
    setNotice("");
    setBusy(true);
    try {
      const result = await requestJson<{ entries: Activity[] }>("/api/v2/github/events?" + new URLSearchParams({ repo: value }));
      setEntries(result.entries);
    } catch (error) { setNotice(error instanceof Error ? error.message : "GitHub activity is unavailable."); }
    finally { setBusy(false); }
  }

  return <section className="panel form">
    <h2>GitHub automation</h2>
    <p>Look up signed pull request and workflow deliveries for a configured public repository.</p>
    <form className="form" onSubmit={load}>
      <label>Owner/repository<input name="repo" maxLength={201} required /></label>
      <button className="button outline" disabled={busy}>{busy ? "Looking up…" : "Load verified deliveries"}</button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {entries && (entries.length ? <ul>{entries.map((entry, i) =>
      <li key={entry.time + ":" + i}><a href={entry.resource}>{entry.event.replaceAll("_", " ")} · {entry.action}</a> · {new Date(entry.time).toLocaleString()}</li>)}</ul>
      : <p>No verified deliveries have been received.</p>)}
  </section>;
}
