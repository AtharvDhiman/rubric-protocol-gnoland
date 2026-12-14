"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { callRealm, UnknownTransactionError } from "@/lib/adena";
import type { CircuitNetwork } from "@/lib/circuit";
import { categories, hashVerdictHex } from "@/lib/hash";
import { verifierAssessmentSchema, type VerifierAssessment, type VerifierQuorum } from "@/lib/quorum";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";
import { QuorumProgressViz } from "./Visualizations";
import { WalletWebButton } from "./WalletWebButton";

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
  votes: VerifierQuorum["votes"];
};

type Overview = {
  version: string | null;
  network: CircuitNetwork;
  verifiers: VerifierEntry[];
  pendingAssignments: Assignment[];
};

type PreparedVote = {
  assessment: VerifierAssessment;
  digest: string;
  tx?: string;
  sent?: boolean;
};

export function VerifierControlCenter() {
  const session = useWalletWebSession();
  return <VerifierPanel key={session.wallet ?? "public"} session={session} />;
}

function VerifierPanel({ session }: { session: ReturnType<typeof useWalletWebSession> }) {
  const { api, prefix } = useRealmPaths();
  const { wallet } = session;
  const [data, setData] = useState<Overview | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [claims, setClaims] = useState<Record<string, { token: string; tries: number }>>({});
  const [prepared, setPrepared] = useState<Record<string, PreparedVote>>({});
  const [consent, setConsent] = useState(false);
  const writable = Boolean(wallet && !session.busy && data && data.network.chainId !== "gnoland-1" &&
    data.network.chainId === session.network?.chainId && data.network.realm === session.network.realm);

  function eligible(a: Assignment) {
    return writable && wallet && a.members.includes(wallet) && !a.referable &&
      !a.votes.some(v => v.verifier === wallet) && !prepared[a.taskId]?.sent;
  }

  async function refresh() {
    try {
      const res = await requestJson<Overview>(api + "/verifiers");
      setData(res);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Verifier network telemetry is unavailable.");
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    requestJson<Overview>(api + "/verifiers", { signal: controller.signal })
      .then(setData)
      .catch((err) => {
        if (!controller.signal.aborted) {
          setNotice(err instanceof Error ? err.message : "Verifier network telemetry is unavailable.");
        }
      });
    return () => controller.abort();
  }, [api]);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !writable) return;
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
    if (name.length < 2 || !caps.length || caps.length > 12 || caps.some(c => c.length > 60) ||
      !selectedCats.length || selectedCats.length > 4) {
      setNotice("Provide a name, 1–12 capabilities of up to 60 characters each and 1–4 categories.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      await requestJson(api + "/verifiers", {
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
    if (busy || !writable) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<{ claim: { token: string; tries: number } }>(api + "/verifiers", {
        payload: { action: "claim", taskId },
      });
      setClaims((prev) => ({ ...prev, [taskId]: res.claim }));
      setNotice(`Job claimed for bounty ${taskId.slice(0, 12)}…`);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not claim job.");
    } finally {
      setBusy(false);
    }
  }

  async function releaseJob(taskId: string) {
    if (busy || !writable || !claims[taskId]) return;
    setBusy(true);
    try {
      await requestJson(api + "/verifiers", {
        payload: { action: "release", taskId, token: claims[taskId].token },
      });
      setNotice("Job lease released.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Unable to release this lease.");
    } finally {
      setClaims(prev => { const next = { ...prev }; delete next[taskId]; return next; });
      setBusy(false);
      await refresh();
    }
  }

  async function prepareVote(assignment: Assignment) {
    if (busy || !data || !eligible(assignment)) return;
    const { taskId } = assignment;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<PreparedVote>(api + "/verifiers", {
        payload: {
          action: "prepare-vote",
          taskId,
          token: claims[taskId]?.token,
          provider: "gemini",
          consent,
        },
      });
      const parsed = verifierAssessmentSchema.safeParse(res.assessment);
      if (!parsed.success || parsed.data.bounty !== taskId || parsed.data.verifier !== wallet ||
        parsed.data.chainId !== data.network.chainId || parsed.data.realm !== data.network.realm ||
        parsed.data.rubric !== assignment.rubricHash || parsed.data.submission !== assignment.submissionHash ||
        hashVerdictHex(parsed.data) !== res.digest) throw new Error("The report failed its wallet, network or evidence checks.");
      setPrepared((prev) => ({ ...prev, [taskId]: { assessment: parsed.data, digest: res.digest } }));
      setNotice("Unsigned vote prepared. Review the assessment before signing with Adena.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Vote preparation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function publishReport(vote: PreparedVote) {
    const { assessment, tx } = vote;
    const result = await requestJson<{ digest: string; receiptIndexed: boolean }>(api + "/quorum", {
      payload: { assessment, tx },
    });
    if (result.digest !== vote.digest) throw new Error("Published digest mismatch. Check the public proof.");
    setNotice(result.receiptIndexed
      ? "Confirmed vote, transaction receipt and assessment published."
      : "Assessment matches a confirmed vote. The receipt is still awaiting indexing.");
    setPrepared(prev => { const next = { ...prev }; delete next[assessment.bounty]; return next; });
    await refresh();
  }

  async function broadcastVote(assignment: Assignment) {
    const { taskId } = assignment;
    const vote = prepared[taskId];
    if (!data || !wallet || !vote || busy || !eligible(assignment)) return;
    const { assessment, digest } = vote;
    setBusy(true);
    setNotice("Check the verifier vote in Adena.");
    try {
      if (assessment.chainId !== data.network.chainId || assessment.realm !== data.network.realm ||
        assessment.submission !== assignment.submissionHash || assessment.rubric !== assignment.rubricHash ||
        assessment.verifier !== wallet) throw new Error("The assignment changed. Prepare the vote again.");
      // Only the reviewed assessment determines the call. Ignore server-supplied methods and argument arrays.
      const tx = await callRealm(data.network, wallet, "CastVerifierVote", [
        taskId, assessment.submission, digest, String(assessment.approved), String(assessment.confidence),
      ]);
      const sent = { ...vote, sent: true, tx };
      setPrepared(prev => ({ ...prev, [taskId]: sent }));
      setNotice("Checking the vote against the chain before publishing the assessment…");
      await publishReport(sent);
    } catch (err) {
      if (err instanceof UnknownTransactionError)
        setPrepared(prev => ({ ...prev, [taskId]: { ...vote, sent: true } }));
      setNotice(err instanceof Error ? err.message : "Adena wallet vote failed.");
    } finally {
      setBusy(false);
    }
  }

  async function retryReport(vote: PreparedVote) {
    if (busy || !vote.sent) return;
    setBusy(true);
    try {
      await publishReport(vote);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Unable to publish this assessment.");
    } finally { setBusy(false); }
  }

  async function recoverTimeouts() {
    if (busy || !writable) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<{ recoveredLeases: number }>(api + "/verifiers", {
        payload: { action: "recover-timeouts" },
      });
      setNotice(`Recovered ${res.recoveredLeases} expired verifier job lease(s).`);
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
              {!data ? "Checking quorum support…" : data.version ? `Quorum active (${data.version})` : "Legacy realm · quorum voting unavailable"}
            </span>
          </div>
          <div className="actions">
            <WalletWebButton session={session} />
            <button type="button" className="button outline" onClick={() => void refresh()} disabled={busy}>
              Refresh telemetry
            </button>
            <button type="button" className="button outline" onClick={() => void recoverTimeouts()} disabled={busy || !writable}>
              Recover stale leases
            </button>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>
          Each verifier should be operated independently. Sign in with Adena to manage a profile and claim assigned jobs.
          See the <Link href={prefix + "/developers"}>Developer Hub</Link> to run an isolated verifier.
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
              <input name="name" placeholder="e.g. Steward Verifier Alpha" minLength={2} maxLength={60} required />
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
          <button className="button primary" disabled={busy || !writable}>
            {busy ? "Saving…" : "Register / Update Verifier"}
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="badge-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2>Active Quorum Assignments</h2>
          <label className="check-inline">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            Send semantic criteria and evidence to Gemini for this assessment
          </label>
        </div>
        {data?.pendingAssignments.length ? (
          <div className="report">
            {data.pendingAssignments.map((a) => (
              <div key={a.taskId} className="viz-card">
                <div className="badge-row" style={{ justifyContent: "space-between" }}>
                  <strong>
                    Bounty <Link href={`${prefix}/proof/${a.taskId}`}>{a.taskId.slice(0, 14)}…</Link>
                  </strong>
                  <span className="pill">
                    Votes cast {a.votesCast}/{a.members.length} {a.referable ? "· Eligible for referral" : ""}
                  </span>
                </div>
                <QuorumProgressViz
                  verifiers={a.members}
                  threshold={a.threshold}
                  votes={a.votes.map(v => ({ verifier: v.verifier, verdict: v.approved ? "Approved" : "Rejected" }))}
                  challengeWindowLabel={`Vote until ${new Date(a.voteUntil * 1000).toLocaleString()}`}
                />
                {prepared[a.taskId] && !prepared[a.taskId].sent && <VoteReport vote={prepared[a.taskId]} />}
                <div className="actions">
                  <button
                    type="button"
                    className="button outline"
                    disabled={busy || !eligible(a)}
                    onClick={() => void (claims[a.taskId] ? releaseJob(a.taskId) : claimJob(a.taskId))}
                  >
                    {claims[a.taskId] ? "Release lease" : "Claim job lease"}
                  </button>
                  <button
                    type="button"
                    className="button outline"
                    disabled={busy || !eligible(a)}
                    onClick={() => void prepareVote(a)}
                  >
                    Generate report &amp; prepare vote
                  </button>
                  {prepared[a.taskId] && !prepared[a.taskId].sent && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy || !eligible(a)}
                      onClick={() => void broadcastVote(a)}
                    >
                      Sign vote &amp; publish report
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
        {Object.values(prepared).filter(vote => vote.sent).map(vote =>
          <section className="viz-card" key={vote.digest}>
            <h3>Report awaiting confirmation</h3>
            <p>Keep a copy until the vote is visible on-chain. Retry publication without signing again.</p>
            {vote.tx && <code>{vote.tx}</code>}
            <VoteReport vote={vote} />
            <button type="button" disabled={busy} className="button outline" onClick={() => void retryReport(vote)}>
              Retry report publication
            </button>
          </section>)}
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
                      <Link href={`${prefix}/passport/${v.wallet}`}>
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
                            <Link href={`${prefix}/proof/${ref.bountyId}`}>{ref.bountyId.slice(0, 8)}…</Link> (
                            {ref.approved === null ? "report unavailable" : ref.approved ? "approve" : "reject"})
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

function VoteReport({ vote }: { vote: PreparedVote }) {
  const { assessment, digest } = vote;
  return <div className="form">
    <strong>{assessment.approved ? "Approve" : "Reject"} · {assessment.confidence}% confidence</strong>
    <code>{digest}</code>
    <ol>{assessment.clauses.map(clause =>
      <li key={clause.index}>{clause.passed ? "Pass" : "Fail"} · {clause.reason}</li>)}</ol>
    <details>
      <summary>Assessment for <code>{assessment.bounty}</code></summary>
      <pre className="submission">{JSON.stringify(assessment, null, 2)}</pre>
    </details>
  </div>;
}
