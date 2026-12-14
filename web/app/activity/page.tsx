"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { WalletWebButton } from "@/components/WalletWebButton";
import { activityKinds, type ActivityPreferences, type Notice } from "@/lib/activity";
import { categories } from "@/lib/hash";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";

type Feed = { entries: Notice[]; next: string | null; preferences: ActivityPreferences };

export default function ActivityCenter() {
  const { api, prefix } = useRealmPaths();
  const path = api + "/activity";
  const session = useWalletWebSession();
  const { wallet } = session;
  const [snapshot, setSnapshot] = useState<{ wallet: string; feed: Feed } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const feed = snapshot?.wallet === wallet ? snapshot.feed : null;

  useEffect(() => {
    if (!wallet) return;
    const controller = new AbortController();
    async function update() {
      if (document.visibilityState !== "visible") return;
      try {
        await requestJson(path, { payload: { action: "refresh" }, signal: controller.signal });
        const feed = await requestJson<Feed>(path, { signal: controller.signal });
        if (!controller.signal.aborted && wallet) setSnapshot(previous => ({
          wallet,
          feed: previous?.wallet === wallet && previous.feed.entries.length > 12
            ? { ...feed, entries: [...feed.entries, ...previous.feed.entries.filter(item => !feed.entries.some(next => next.id === item.id))], next: previous.feed.next }
            : feed,
        }));
      } catch (error) {
        if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "Could not update activity.");
      }
    }
    void update();
    const timer = window.setInterval(update, 90_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [path, wallet]);

  async function mutate(payload: unknown, notice: string) {
    if (!wallet || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await requestJson(path, { payload });
      const feed = await requestJson<Feed>(path);
      setSnapshot({ wallet, feed });
      setMessage(notice);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not complete the activity request.");
    } finally {
      setBusy(false);
    }
  }

  async function more() {
    if (!wallet || !feed?.next || busy) return;
    setBusy(true);
    try {
      const next = await requestJson<Feed>(path + "?" + new URLSearchParams({ after: feed.next }));
      setSnapshot(current => {
        if (!current || current.wallet !== wallet) return current;
        const combined = new Map([...current.feed.entries, ...next.entries].map(item => [item.id, item]));
        return { wallet, feed: { ...next, entries: Array.from(combined.values()) } };
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load older notifications.");
    } finally {
      setBusy(false);
    }
  }

  function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void mutate({ action: "preferences", preferences: {
      lifecycle: fields.has("lifecycle"), deadline: fields.has("deadline"), categories: fields.getAll("category"),
    } }, "Notification preferences saved.");
  }

  return <div className="wrap dash">
    <DashboardHeader label="WALLET ACTIVITY" title="Activity Center" description="Follow confirmations, approaching deadlines, and open bounties in categories you watch.">
      <WalletWebButton session={session} />
    </DashboardHeader>
    <p role="status">{message}</p>
    {!wallet ? <section className="panel form">
      <h2>Private notifications</h2>
      <p>Sign in with Adena to read your wallet’s notifications and manage preferences.</p>
      <Link href={prefix + "/workbench"}>Open public Workbench activity</Link>
    </section> : <div className="dash-grid">
      <section className="panel form">
        <h2>Notifications</h2>
        <button type="button" className="button outline" disabled={busy}
          onClick={() => void mutate({ action: "refresh" }, "Activity refreshed.")}>Refresh activity</button>
        {feed ? feed.entries.length ? <ul className="form">
          {feed.entries.map(entry => <li key={entry.id}>
            <strong>{activityKinds[entry.kind]}</strong> · {entry.read_at ? "Read" : "Unread"}
            <p><time dateTime={new Date(entry.delivered_at).toISOString()}>{new Date(entry.delivered_at).toLocaleString()}</time></p>
            <Link href={`${prefix}/circuit?id=${entry.task}`}>View bounty</Link>
            {!entry.read_at && <button className="button outline" type="button" disabled={busy}
              onClick={() => void mutate({ action: "read", id: entry.id }, "Notification marked read.")}>Mark read</button>}
          </li>)}
        </ul> : <p>No activity found for this wallet and its preferences.</p> : <p>Loading notifications…</p>}
        {feed?.next && <button className="button outline" type="button" disabled={busy} onClick={more}>Load older notifications</button>}
      </section>
      {feed && <section className="panel form">
        <h2>Notification preferences</h2>
        <form key={wallet} className="form" onSubmit={savePreferences}>
          <label><input type="checkbox" name="lifecycle" defaultChecked={feed.preferences.lifecycle} /> Bounty lifecycle</label>
          <label><input type="checkbox" name="deadline" defaultChecked={feed.preferences.deadline} /> Deadline reminders</label>
          <fieldset>
            <legend>Watched categories</legend>
            {categories.map(item => <label key={item}><input type="checkbox" name="category" value={item} defaultChecked={feed.preferences.categories.includes(item)} /> {item}</label>)}
          </fieldset>
          <button type="submit" className="button primary" disabled={busy}>Save preferences</button>
        </form>
        <p>Activity refreshes while this page is visible. Notifications are retained for 90 days.</p>
      </section>}
    </div>}
  </div>;
}
