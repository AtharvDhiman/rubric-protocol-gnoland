"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { callRealm, connectWallet } from "@/lib/adena";
import type { CircuitNetwork } from "@/lib/circuit";
import { categories } from "@/lib/hash";
import { requestJson } from "@/lib/wallet-web";
import { QuorumProgressViz } from "./Visualizations";

type VerifierEntry = {
  wallet: string;
  profile: {
    name: string;
    capabilities: string[];
    categories: string[];
    providerMode: string;
    operatorNote: string;
    available: boolean;
    lastHeartbeat: number | null;
  } | null;
  onChain: { active: boolean; votes: number; approvals: number; decisive: number; lastVote: number } | null;
  workloads: { pendingJobs: number; claimedJobs: number; completedAssessments: number };
  reliability: {
    agreementRate: number | null;
    disagreementCount: number;
    meanResponseMs: number | null;
    responseSamples: number;
    challengesTotal: number;
    overturnedCount: number;
  };
  evidenceRefs: {
    bountyId: string;
    txHash: string;
    reportDigest: string;
    approved: boolean | null;
    confidence: number | null;
    time: number;
    taskStatus: string;
  }[];
};

type Assignment = {
  taskId: string;
  submissionHash: string;
  rubricHash: string;
  members: string[];
  threshold: number;
  voteUntil: number;
  referable: boolean;
  votesCast: number;
};

type Overview = {
  version: string | null;
  network: CircuitNetwork;
  verifiers: VerifierEntry[];
  pendingAssignments: Assignment[];
  jobs: {
    task: string;
    verifier: string;
    status: string;
    tries: number;
    lease_token?: string | null;
  }[];
};

type PreparedVote = {
  assessment: unknown;
  digest: string;
  method: "CastVerifierVote";
  args: [string, string, string, string, string];
};

export function VerifierControlCenter() {
  const [data, setData] = useState<Overview | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [claims, setClaims] = useState<Record<string, { token: string; tries: number }>>({});
  const [prepared, setPrepared] = useState<Record<string, PreparedVote>>({});
  const [consent, setConsent] = useState(false);

  async function refresh() {
    try {
      const res = await requestJson<Overview>("/api/v2/verifiers");
      setData(res);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Verifier network telemetry is unavailable.");
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    requestJson<Overview>("/api/v2/verifiers", { signal: controller.signal })
      .then(setData)
      .catch((err) => {
        if (!controller.signal.aborted) {
          setNotice(err instanceof Error ? err.message : "Verifier network telemetry is unavailable.");
        }
      });
    return () => controller.abort();
  }, []);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const caps = String(form.get("capabilities") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const selectedCats = categories.filter((c) => form.get(`cat_${c}`) === "on");
    const providerMode = String(form.get("providerMode") ?? "gemini");
    const operatorNote = String(form.get("operatorNote") ?? "").trim();
    const available = form.get("available") === "on";
    if (!name || !caps.length || !selectedCats.length) {
      setNotice("Provide a verifier name, at least one capability, and one category.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      await requestJson("/api/v2/verifiers", {
        payload: {
          action: "register",
          name,
          capabilities: caps,
          categories: selectedCats,
          providerMode,
          operatorNote,
          available,
        },
      });
      setNotice("Verifier profile registered and availability updated.");
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Registration requires an active wallet session.");
    } finally {
      setBusy(false);
    }
  }

  async function claimJob(taskId: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<{ claim: { token: string; tries: number } }>("/api/v2/verifiers", {
        payload: { action: "claim", taskId },
      });
      setClaims((prev) => ({ ...prev, [taskId]: res.claim }));
      setNotice(`Job claimed cleanly for bounty ${taskId.slice(0, 12)}…`);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not claim job.");
    } finally {
      setBusy(false);
    }
  }

  async function prepareVote(taskId: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<PreparedVote>("/api/v2/verifiers", {
        payload: {
          action: "prepare-vote",
          taskId,
          token: claims[taskId]?.token,
          provider: "gemini",
          consent,
        },
      });
      setPrepared((prev) => ({ ...prev, [taskId]: res }));
      setNotice(`Signed vote payload prepared (digest ${res.digest.slice(0, 12)}…). Broadcast with Adena below.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Vote preparation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function broadcastVote(taskId: string) {
    if (!data || !prepared[taskId] || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const caller = await connectWallet(data.network);
      const tx = await callRealm(data.network, caller, prepared[taskId].method, prepared[taskId].args, 0);
      setNotice(`Vote transaction broadcast submitted: ${JSON.stringify(tx).slice(0, 100)}`);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Adena wallet vote failed.");
    } finally {
      setBusy(false);
    }
  }

  async function recoverTimeouts() {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<{ recovered: number }>("/api/v2/verifiers", {
        payload: { action: "recover-timeouts" },
      });
      setNotice(`Recovered ${res.recovered} expired verifier job lease(s).`);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Timeout recovery requires wallet sign-in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard">
      <section className="panel">
        <div className="badge-row" style={{ justifyContent: "space-between" }}>
          <div className="badge-row">
            <span className="pill lime">Network: {data?.network.chainId ?? "loading"}</span>
            <span className={`pill ${data?.version ? "lime" : "warn"}`}>
              Quorum Contract: {data?.version ? `Active (${data.version})` : "Legacy realm (local V24 required for quorum txns)"}
            </span>
          </div>
          <div className="actions">
            <button type="button" className="button outline" onClick={() => void refresh()} disabled={busy}>
              Refresh telemetry
            </button>
            <button type="button" className="button outline" onClick={() => void recoverTimeouts()} disabled={busy}>
              Recover stale leases
            </button>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>
          Trust model boundary: Quorum threshold safety requires independently operated verifier nodes. Controlling
          multiple wallets under a single operator key does not establish operational independence. Run isolated verifier
          runners via <code>npx tsx scripts/verifier-runner.ts</code>.
        </p>
        {notice && (
          <p className="message" role="status">
            {notice}
          </p>
        )}
      </section>

      <section className="panel form">
        <h2>Verifier Registration &amp; Availability</h2>
        <p className="muted">
          Publish capabilities and model mode for an authenticated Gno verifier wallet. Interested parties (bounty
          posters, workers, team members, or protocol admins) remain blocked by contract and API rules from judging
          conflicted bounties.
        </p>
        <form className="form" onSubmit={register}>
          <div className="form-row">
            <label>
              Verifier node name
              <input name="name" placeholder="e.g. Steward Verifier Alpha" maxLength={60} required />
            </label>
            <label>
              AI / evaluation backend
              <select name="providerMode" defaultValue="gemini">
                <option value="gemini">Gemini + deterministic</option>
                <option value="openai-compatible">OpenAI-compatible endpoint</option>
                <option value="ollama">Local Ollama runtime</option>
                <option value="deterministic">Deterministic rules only (no LLM)</option>
              </select>
            </label>
          </div>
          <label>
            Capabilities (comma-separated)
            <input
              name="capabilities"
              defaultValue="json-schema,csv-validation,github,gno"
              maxLength={240}
              required
            />
          </label>
          <div className="badge-row">
            {categories.map((c) => (
              <label key={c} className="check-inline">
                <input type="checkbox" name={`cat_${c}`} defaultChecked={c === "Code" || c === "Verification"} /> {c}
              </label>
            ))}
            <label className="check-inline">
              <input type="checkbox" name="available" defaultChecked /> Accepting new jobs
            </label>
          </div>
          <label>
            Operator trust disclosure / runner note
            <input
              name="operatorNote"
              placeholder="Independent verifier node configuration details"
              maxLength={240}
            />
          </label>
          <button className="button primary" disabled={busy}>
            {busy ? "Saving…" : "Register / Update Verifier"}
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="badge-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2>Active Quorum Assignments</h2>
          <label className="check-inline">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            Consent to external AI inference for semantic clauses
          </label>
        </div>
        {data?.pendingAssignments.length ? (
          <div className="report">
            {data.pendingAssignments.map((a) => (
              <div key={a.taskId} className="viz-card">
                <div className="badge-row" style={{ justifyContent: "space-between" }}>
                  <strong>
                    Bounty <Link href={`/proof/${a.taskId}`}>{a.taskId.slice(0, 14)}…</Link>
                  </strong>
                  <span className="pill">
                    Votes: {a.votesCast}/{a.threshold} {a.referable ? "· Timeout referable" : ""}
                  </span>
                </div>
                <QuorumProgressViz
                  verifiers={a.members}
                  threshold={a.threshold}
                  votes={[]}
                  challengeWindowLabel={`Vote until ${new Date(a.voteUntil * 1000).toLocaleString()}`}
                />
                <div className="actions">
                  <button
                    type="button"
                    className="button outline"
                    disabled={busy || a.referable}
                    onClick={() => void claimJob(a.taskId)}
                  >
                    Claim job lease
                  </button>
                  <button
                    type="button"
                    className="button outline"
                    disabled={busy || a.referable}
                    onClick={() => void prepareVote(a.taskId)}
                  >
                    Generate report &amp; prepare vote
                  </button>
                  {prepared[a.taskId] && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy}
                      onClick={() => void broadcastVote(a.taskId)}
                    >
                      Sign &amp; Publish CastVerifierVote (Adena)
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">
            {data?.version
              ? "No open submitted quorum bounties currently awaiting verifier votes."
              : "Quorum assignments appear when connected to a V24 quorum-enabled realm."}
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Verifier Network Roster &amp; Telemetry</h2>
        {data?.verifiers.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Wallet &amp; Node</th>
                  <th>Status &amp; Provider</th>
                  <th>Workloads (Pend / Claim / Done)</th>
                  <th>Agreement &amp; Challenges</th>
                  <th>Mean Latency</th>
                  <th>Evidence Refs</th>
                </tr>
              </thead>
              <tbody>
                {data.verifiers.map((v) => (
                  <tr key={v.wallet}>
                    <td>
                      <Link href={`/passport/${v.wallet}`}>
                        <code>{v.wallet.slice(0, 12)}…{v.wallet.slice(-4)}</code>
                      </Link>
                      <div>{v.profile?.name ?? "Unregistered on-chain signer"}</div>
                    </td>
                    <td>
                      <span className={`pill ${v.profile?.available ? "lime" : ""}`}>
                        {v.profile?.available ? "Online" : v.onChain?.active ? "On-chain active" : "Standby"}
                      </span>
                      <div className="muted">{v.profile?.providerMode ?? "Unknown"}</div>
                    </td>
                    <td>
                      {v.workloads.pendingJobs} / {v.workloads.claimedJobs} / {v.workloads.completedAssessments}
                    </td>
                    <td>
                      {v.reliability.agreementRate !== null ? `${v.reliability.agreementRate}%` : "N/A"} (disagree:{" "}
                      {v.reliability.disagreementCount}, overturned: {v.reliability.overturnedCount}/
                      {v.reliability.challengesTotal})
                    </td>
                    <td>
                      {v.reliability.meanResponseMs !== null ? `${v.reliability.meanResponseMs} ms` : "N/A"}
                    </td>
                    <td>
                      {v.evidenceRefs.length ? (
                        v.evidenceRefs.slice(0, 3).map((ref) => (
                          <div key={ref.bountyId + ref.txHash}>
                            <Link href={`/proof/${ref.bountyId}`}>{ref.bountyId.slice(0, 8)}…</Link> (
                            {ref.approved ? "approve" : "reject"})
                          </div>
                        ))
                      ) : (
                        <span className="muted">None recorded</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No verifiers registered yet on this network scope.</p>
        )}
      </section>
    </div>
  );
}
