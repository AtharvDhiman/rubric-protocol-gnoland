"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { categories } from "@/lib/hash";
import { gnot } from "@/lib/circuit";
import { requestJson } from "@/lib/wallet-web";

type Data = {
  formulaVersion?: string;
  entries: { wallet: string; paid: number; counterparties: number; gnot: number; score?: number }[];
  coverage: { indexedBlock: number | null; head: number };
};

export default function Podium() {
  const { api, prefix } = useRealmPaths();
  const [category, setCategory] = useState("");
  const [data, setData] = useState<Data>();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    requestJson<Data>(api + "/podium" + (category ? "?category=" + encodeURIComponent(category) : ""), {
      signal: controller.signal,
    })
      .then(setData)
      .catch((error) => {
        if (!controller.signal.aborted) setNotice(error.message);
      });
    return () => controller.abort();
  }, [api, category]);

  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label="TRANSPARENT REPUTATION"
        title="Podium"
        description="Ranked using logarithmic counterparty diversity and qualifying payout depth (volume alone cannot buy top placement)."
      />
      <section className="panel form">
        <div className="badge-row">
          <span className="pill lime">Formula: {data?.formulaVersion ?? "reputation-v2"}</span>
          {data && (
            <span className="pill">
              Indexed block {data.coverage.indexedBlock ?? "awaiting index"} · Chain head {data.coverage.head}
            </span>
          )}
        </div>
        <label>
          Category
          <select
            value={category}
            onChange={(e) => {
              setData(undefined);
              setNotice("");
              setCategory(e.target.value);
            }}
          >
            <option value="">All categories</option>
            {categories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <p className="muted">
          Counts use indexed settlements on this realm with at least 0.1 GNOT escrow. Team earnings use exact sealed
          shares. New wallets start unpenalized and identity is never inferred from wallet ownership.
        </p>
        {notice && <p role="alert">{notice}</p>}
        {data?.entries.length ? (
          <ol className="form">
            {data.entries.map((entry) => (
              <li key={entry.wallet} className="viz-card">
                <div className="badge-row" style={{ justifyContent: "space-between" }}>
                  <Link className="artifact-digest" href={`${prefix}/passport/${entry.wallet}`}>
                    {entry.wallet}
                  </Link>
                  {typeof entry.score === "number" && <span className="pill lime">Score {entry.score}/100</span>}
                </div>
                <p>
                  {entry.counterparties} distinct creators · {entry.paid} qualifying payouts · {gnot(entry.gnot)} GNOT
                  earned
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p>{data ? "No indexed contributors for these filters." : notice ? "No results available." : "Loading contributors…"}</p>
        )}
      </section>
    </div>
  );
}
