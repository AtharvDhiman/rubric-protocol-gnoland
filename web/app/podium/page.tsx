"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { categories } from "@/lib/hash";
import { gnot } from "@/lib/circuit";
import { requestJson } from "@/lib/wallet-web";

type Data = {
  entries: { wallet: string; paid: number; counterparties: number; gnot: number }[];
  coverage: { indexedBlock: number | null; head: number };
};

export default function Podium() {
  const [category, setCategory] = useState("");
  const [data, setData] = useState<Data>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    requestJson<Data>("/api/v2/podium" + (category ? "?category=" + encodeURIComponent(category) : ""), { signal: controller.signal })
      .then(setData).catch(error => { if (!controller.signal.aborted) setNotice(error.message); });
    return () => controller.abort();
  }, [category]);
  return <div className="wrap dashboard">
    <DashboardHeader label="PUBLIC CONTRIBUTOR RECORDS" title="Podium" description="Ranked by distinct paying creators, then qualifying payouts. Each wallet appears once." />
    <section className="panel form">
      <label>Category<select value={category} onChange={e => { setData(undefined); setNotice(""); setCategory(e.target.value); }}>
        <option value="">All categories</option>{categories.map(item => <option key={item}>{item}</option>)}
      </select></label>
      <p>Counts use indexed settlements on this realm with at least 0.1 GNOT escrow. Team earnings use exact sealed shares.</p>
      {data && <p>Indexed block {data.coverage.indexedBlock ?? "awaiting index"} · Chain head {data.coverage.head}</p>}
      {notice && <p role="alert">{notice}</p>}
      {data?.entries.length ? <ol className="form">
        {data.entries.map(entry => <li key={entry.wallet}>
          <Link className="artifact-digest" href={`/passport/${entry.wallet}`}>{entry.wallet}</Link>
          <p>{entry.counterparties} distinct creators · {entry.paid} qualifying payouts · {gnot(entry.gnot)} GNOT earned</p>
        </li>)}
      </ol> : <p>{data ? "No indexed contributors for these filters." : notice ? "No results available." : "Loading contributors…"}</p>}
    </section>
  </div>;
}
