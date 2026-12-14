"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useState } from "react";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";
import { WalletWebButton } from "./WalletWebButton";

type Advisory = { model: string | null; criteria: { index: number; status?: string; reason: string }[] };

export function PrivateDraftReview({ id, draft }: { id: string; draft: string }) {
  const { api } = useRealmPaths();
  const session = useWalletWebSession();
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [advisory, setAdvisory] = useState<{ input: string; report: Advisory } | null>(null);

  async function review() {
    if (!consent || !session.wallet || !draft.trim() || busy) return;
    setBusy(true);
    setStatus("");
    setAdvisory(null);
    try {
      const report = await requestJson<Advisory>(api + "/audit", {
        payload: { id, content: draft, consent: true }, signal: AbortSignal.timeout(30000),
      });
      setAdvisory({ input: draft, report });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gemini review is unavailable.");
    } finally { setBusy(false); }
  }

  return <details>
    <summary>Optional Gemini draft review</summary>
    <p>This advisory review sends the current draft and semantic criteria to Gemini with your consent. It never publishes your draft or moves escrow.</p>
    <WalletWebButton session={session} />
    <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Send this draft to Gemini.</label>
    <button className="button outline" type="button" disabled={busy || !consent || !session.wallet || !draft.trim()}
      onClick={() => void review()}>{busy ? "Reviewing…" : "Review semantic criteria"}</button>
    {status && <p role="status">{status}</p>}
    {advisory?.input === draft && (advisory.report.criteria.length ? <ul>
      {advisory.report.criteria.map(item => <li key={item.index}>Criterion {item.index + 1} · {item.status ?? "reviewed"} · {item.reason}</li>)}
    </ul> : <p>Every criterion can use a deterministic or reference-based check.</p>)}
  </details>;
}
