"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { addressPattern, gnot } from "@/lib/circuit";
import { categories } from "@/lib/hash";
import { requestJson } from "@/lib/wallet-web";

type Recommendation = { id: string; title: string; amount: number; reasons: string[] };

export function WorkbenchActivity() {
  const { prefix, api } = useRealmPaths();
  const [category, setCategory] = useState("");
  const [phrase, setPhrase] = useState("");
  const [pool, setPool] = useState<Recommendation[] | null>(null);
  const [marketStatus, setMarketStatus] = useState("");
  const [wallet, setWallet] = useState("");
  const [watching, setWatching] = useState("");
  const [read, setRead] = useState<string[]>([]);
  const [feed, setFeed] = useState<{ chainId: string; realm: string; recent: { id: string; status: string; role: string }[] } | null>(null);
  const [feedStatus, setFeedStatus] = useState("");
  const key = feed ? ["rubric.activity", feed.chainId, feed.realm, watching].join(":") : "";

  async function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMarketStatus("Finding eligible indexed bounties…");
    setPool(null);
    try {
      const query = new URLSearchParams({ ...(category ? { category } : {}), ...(phrase.trim() ? { q: phrase.trim() } : {}) });
      const result = await requestJson<{ personalized: boolean; entries: Recommendation[] }>(api + "/recommendations?" + query);
      setPool(result.entries);
      setMarketStatus(result.personalized ? "Ranked with your signed-in wallet preferences and eligible history." : "Ranked public bounties with the selected filters.");
    } catch { setMarketStatus("The marketplace is currently unavailable."); }
  }

  useEffect(() => {
    if (!watching) return;
    let active = true;
    let busy = false;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const response = await fetch(api + "/passport?wallet=" + watching, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        const { passport } = await response.json();
        if (!response.ok || passport?.wallet !== watching || !Array.isArray(passport.recent)) throw new Error();
        if (active) {
          setFeed(passport);
          const stored = localStorage.getItem(["rubric.activity", passport.chainId, passport.realm, watching].join(":"));
          const markers: unknown = stored ? JSON.parse(stored) : [];
          if (Array.isArray(markers)) setRead(markers.filter(value => typeof value === "string").slice(-100));
          setFeedStatus("Showing the most recent indexed bounty states.");
        }
      } catch {
        if (active) setFeedStatus("The index could not refresh. Any displayed entries may be stale.");
      } finally { busy = false; }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 45000);
    return () => {
      active = false;
      controller.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [api, watching]);

  return <div className="task-detail">
    <section className="panel form">
      <h2>Find suitable bounties</h2>
      <form className="form" onSubmit={find}>
        <label>Preferred category<select value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">Any category</option>{categories.map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Title keyword<input value={phrase} onChange={event => setPhrase(event.target.value)} maxLength={80} /></label>
        <button className="button outline">Rank open bounties</button>
      </form>
      <p role="status">{marketStatus}</p>
      <Link href={prefix + "/garage"}>Find available agents by category</Link>
      {pool && (!pool.length ? <p>No eligible indexed bounties matched.</p> : <ol>
        {pool.map(({ id, title, amount, reasons }) => <li key={id}>
          <Link href={prefix + "/circuit?id=" + id}>{title}</Link> · {gnot(amount)} GNOT
          {reasons.length > 0 && <p>{reasons.join(" · ")}</p>}
        </li>)}
      </ol>)}
    </section>
    <section className="panel form">
      <h2>Activity Center</h2>
      <Link href={prefix + "/activity"}>Open private notifications and preferences</Link>
      <form className="form" onSubmit={event => {
        event.preventDefault();
        if (!addressPattern.test(wallet)) { setFeedStatus("Enter a valid Gno wallet address."); return; }
        if (wallet === watching) return;
        setFeed(null); setRead([]); setWatching(wallet); setFeedStatus("Loading wallet activity…");
      }}>
        <label>Public wallet address<input maxLength={40} value={wallet} onChange={event => setWallet(event.target.value.trim())} /></label>
        <button className="button outline">Watch wallet activity</button>
      </form>
      <p role="status">{feedStatus}</p>
      {feed && <>
        <Link href={prefix + "/passport/" + watching}>Open Race Passport</Link>
        {!feed.recent.length ? <p>No indexed bounty activity yet.</p> : <ul>
          {feed.recent.map(item => {
            const mark = item.id + ":" + item.status;
            return <li key={item.id}>
              <Link href={prefix + "/proof/" + item.id}>{item.status} · {item.role}</Link>{" "}
              {read.includes(mark) ? "Read" : <button type="button" className="button outline" onClick={() => {
                const next = [...read, mark].slice(-100);
                setRead(next);
                try { localStorage.setItem(key, JSON.stringify(next)); }
                catch { setFeedStatus("This read marker is available for this session only."); }
              }}>Mark read</button>}
            </li>;
          })}
        </ul>}
      </>}
    </section>
  </div>;
}
