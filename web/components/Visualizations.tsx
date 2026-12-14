"use client";

import { useState } from "react";

export type PipelineStage = {
  id: string;
  label: string;
  status: "pass" | "fail" | "uncertain" | "pending";
  detail?: string;
  durationMs?: number;
};

/** 1. Multi-Agent Verification Pipeline Visualization */
export function MultiAgentPipelineViz({
  stages,
  title = "Multi-Agent Verification Pipeline",
}: {
  stages: PipelineStage[];
  title?: string;
}) {
  return (
    <section className="viz-card" aria-label={title}>
      <div className="eyebrow">
        <span className="signal" aria-hidden="true" />
        {title}
      </div>
      <div className="viz-steps" role="list">
        {stages.map((s, idx) => (
          <div key={s.id} role="listitem" className="viz-step" data-state={s.status}>
            <div className="badge-row">
              <span className="muted">0{idx + 1}</span>
              <span className={`pill ${s.status === "pass" ? "lime" : s.status === "fail" ? "warn" : ""}`}>
                {s.status}
              </span>
            </div>
            <strong>{s.label}</strong>
            {s.detail && <span className="muted">{s.detail}</span>}
            {typeof s.durationMs === "number" && <small className="muted">{s.durationMs} ms</small>}
          </div>
        ))}
      </div>
    </section>
  );
}

/** 2. Interactive Milestone Progress Visualization */
export function MilestoneProgressViz({
  milestones,
}: {
  milestones: { index: number; title: string; amountLabel: string; status: string; deadlineLabel?: string }[];
}) {
  const [selected, setSelected] = useState<number>(milestones[0]?.index ?? 0);
  if (!milestones.length) return null;
  const settledCount = milestones.filter((m) => m.status.toUpperCase() === "SETTLED").length;
  const pct = Math.round((settledCount * 100) / milestones.length);
  const current = milestones.find((m) => m.index === selected) ?? milestones[0];

  return (
    <section className="viz-card" aria-label="Interactive milestone progress">
      <div className="badge-row" style={{ justifyContent: "space-between" }}>
        <div className="eyebrow">
          <span className="signal" aria-hidden="true" />
          Circuit Milestone Progression
        </div>
        <span className="pill lime">
          {settledCount}/{milestones.length} settled ({pct}%)
        </span>
      </div>
      <div className="viz-track" role="progressbar" aria-label="Settled milestones" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="viz-steps" role="group" aria-label="Select a milestone">
        {milestones.map((m) => {
          const isSettled = m.status.toUpperCase() === "SETTLED";
          return (
            <button
              key={m.index}
              type="button"
              className="viz-step"
              style={{ textAlign: "left" }}
              data-state={isSettled ? "pass" : "pending"}
              aria-pressed={current.index === m.index}
              onClick={() => setSelected(m.index)}
            >
              <div className="badge-row">
                <span className="muted">Sector {m.index + 1}</span>
                <span className={`pill ${isSettled ? "lime" : ""}`}>{m.status}</span>
              </div>
              <strong>{m.title}</strong>
              <span className="muted">{m.amountLabel}</span>
            </button>
          );
        })}
      </div>
      {current && (
        <div className="message" role="status">
          <strong>Sector {current.index + 1}: {current.title}</strong> · Allocation: {current.amountLabel} · Status:{" "}
          {current.status}
          {current.deadlineLabel ? ` · Deadline: ${current.deadlineLabel}` : ""}
        </div>
      )}
    </section>
  );
}

/** 3. Reviewer Quorum Progress Visualization */
export function QuorumProgressViz({
  verifiers,
  threshold,
  votes,
  challengeWindowLabel,
}: {
  verifiers: string[];
  threshold: number;
  votes: { verifier: string; verdict: string; weight?: number }[];
  challengeWindowLabel?: string;
}) {
  const voteMap = new Map(votes.filter(v => verifiers.includes(v.verifier)).map(v => [v.verifier, v.verdict]));
  const counts = new Map<string, number>();
  for (const verdict of voteMap.values()) counts.set(verdict, (counts.get(verdict) ?? 0) + 1);
  const agreeing = Math.max(0, ...counts.values());
  const ratio = Math.min(100, Math.round((agreeing * 100) / Math.max(1, threshold)));

  return (
    <section className="viz-card" aria-label="Reviewer quorum progress">
      <div className="badge-row" style={{ justifyContent: "space-between" }}>
        <div className="eyebrow">
          <span className="signal" aria-hidden="true" />
          Independent Verifier Quorum ({agreeing}/{threshold} matching votes)
        </div>
        {challengeWindowLabel && <span className="pill">{challengeWindowLabel}</span>}
      </div>
      <div className="viz-track" role="progressbar" aria-label="Matching votes toward quorum" aria-valuenow={ratio} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${ratio}%` }} />
      </div>
      <div className="viz-steps" role="list">
        {verifiers.map((wallet, idx) => {
          const v = voteMap.get(wallet);
          return (
            <div key={wallet + idx} role="listitem" className="viz-step" data-state={v ? "pass" : "pending"}>
              <div className="badge-row">
                <span className="muted">Verifier {idx + 1}</span>
                <span className={`pill ${v ? "lime" : ""}`}>{v ?? "Awaiting"}</span>
              </div>
              <code>{wallet.slice(0, 14)}…{wallet.slice(-6)}</code>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** 4. Agent Execution Timeline Visualization */
export function AgentTimelineViz({
  executions,
}: {
  executions: { id: string; step_name: string; status: string; duration_ms: number; created_at: number; detail: string }[];
}) {
  if (!executions.length) {
    return (
      <section className="viz-card">
        <div className="eyebrow">
          <span className="signal" aria-hidden="true" />
          Agent Execution Timeline
        </div>
        <p className="muted">No agent pipeline executions recorded yet.</p>
      </section>
    );
  }
  const maxMs = Math.max(1, ...executions.map((e) => e.duration_ms));

  return (
    <section className="viz-card" aria-label="Agent execution timeline">
      <div className="eyebrow">
        <span className="signal" aria-hidden="true" />
        Agent Execution Timeline (Recent Runs)
      </div>
      <div className="report">
        {executions.slice(0, 10).map((ex) => {
          const width = Math.max(4, Math.round((ex.duration_ms * 100) / maxMs));
          return (
            <div key={ex.id} className="queue-row">
              <div className="badge-row" style={{ justifyContent: "space-between" }}>
                <strong>{ex.step_name}</strong>
                <span className={`pill ${ex.status === "success" ? "lime" : "warn"}`}>
                  {ex.status} · {ex.duration_ms} ms
                </span>
              </div>
              <div className="viz-track" aria-hidden="true">
                <span style={{ width: `${width}%`, background: ex.status === "success" ? "var(--lime)" : "#ffa686" }} />
              </div>
              <small>
                {new Date(ex.created_at).toLocaleString()} · {ex.detail}
              </small>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** 5. Evidence Verification Pipeline Visualization */
export function EvidencePipelineViz({
  sha256,
  adapterVersion,
  ocrUsed,
  visionUsed,
  privacy,
  availability,
}: {
  sha256?: string;
  adapterVersion?: string;
  ocrUsed?: boolean;
  visionUsed?: boolean;
  privacy?: string;
  availability?: string;
}) {
  const stages: PipelineStage[] = [
    {
      id: "digest",
      label: "SHA-256 Commitment",
      status: sha256 ? "pass" : "pending",
      detail: sha256 ? `${sha256.slice(0, 12)}…` : "Awaiting artifact",
    },
    {
      id: "adapter",
      label: "Deterministic Adapter",
      status: adapterVersion ? "pass" : "pending",
      detail: adapterVersion ?? "Pending inspection",
    },
    {
      id: "ocr-vision",
      label: "OCR / Consent Vision",
      status: ocrUsed || visionUsed ? "pass" : "uncertain",
      detail: ocrUsed ? "Local Web Worker OCR completed" : visionUsed ? "Gemini Vision advisory note" : "Optional for images",
    },
    {
      id: "replication",
      label: "Availability & Policy",
      status: availability ? "pass" : "pending",
      detail: `${availability ?? "local"} · ${privacy ?? "private"}`,
    },
  ];
  return <MultiAgentPipelineViz stages={stages} title="Evidence Verification Pipeline" />;
}

/** 6. Protocol Health Indicators Pit Board */
export function ProtocolHealthIndicators({
  rpcLatencyMs,
  databaseQueryMs,
  indexLagBlocks,
  activeVerifiers,
  queuedJobs,
  deadJobs,
}: {
  rpcLatencyMs: number | null;
  databaseQueryMs?: number | null;
  indexLagBlocks: number | null;
  activeVerifiers?: number;
  queuedJobs?: number;
  deadJobs?: number;
}) {
  return (
    <section className="viz-card" aria-label="Protocol telemetry health">
      <div className="eyebrow">
        <span className="signal" aria-hidden="true" />
        Protocol Health &amp; Telemetry Indicators
      </div>
      <div className="viz-steps">
        <div className="viz-step" data-state={rpcLatencyMs !== null && rpcLatencyMs < 1500 ? "pass" : "uncertain"}>
          <span className="muted">RPC Latency</span>
          <strong>{rpcLatencyMs === null ? "N/A" : `${rpcLatencyMs} ms`}</strong>
        </div>
        {typeof databaseQueryMs === "number" && (
          <div className="viz-step" data-state={databaseQueryMs < 1500 ? "pass" : "uncertain"}>
            <span className="muted">DB Query</span>
            <strong>{databaseQueryMs} ms</strong>
          </div>
        )}
        <div className="viz-step" data-state={indexLagBlocks !== null && indexLagBlocks <= 50 ? "pass" : "uncertain"}>
          <span className="muted">Chain Index Lag</span>
          <strong>{indexLagBlocks === null ? "N/A" : `${indexLagBlocks} blocks`}</strong>
        </div>
        {typeof activeVerifiers === "number" && (
          <div className="viz-step" data-state={activeVerifiers > 0 ? "pass" : "uncertain"}>
            <span className="muted">Active Verifiers</span>
            <strong>{activeVerifiers}</strong>
          </div>
        )}
        {typeof queuedJobs === "number" && (
          <div className="viz-step" data-state={(deadJobs ?? 0) === 0 ? "pass" : "fail"}>
            <span className="muted">Queue / Dead</span>
            <strong>
              {queuedJobs} / {deadJobs ?? 0}
            </strong>
          </div>
        )}
      </div>
    </section>
  );
}

/** 7. Live Transaction & Escrow Lifecycle Visualization */
export function TransactionLifecycleViz({
  status,
  txHashes,
}: {
  status: string;
  txHashes?: { label: string; hash?: string }[];
}) {
  const ordered = ["OPEN", "SUBMITTED", "HELD", "PROPOSED", "DISPUTED", "SETTLED", "REFUNDED"];
  const rank = ordered.indexOf(status);
  const steps = [
    { key: "SEALED", label: "1. Escrow Sealed", done: true },
    { key: "SUBMITTED", label: "2. Work Committed", done: rank >= 1 },
    { key: "REVIEW", label: "3. AI / Quorum Check", done: rank >= 2 },
    { key: "CHALLENGE", label: "4. Challenge Window", done: rank >= 3 },
    {
      key: "FINAL",
      label: status === "REFUNDED" ? "5. Refunded" : "5. Settled Payout",
      done: status === "SETTLED" || status === "REFUNDED",
    },
  ];
  return (
    <section className="viz-card" aria-label="On-chain escrow lifecycle">
      <div className="badge-row" style={{ justifyContent: "space-between" }}>
        <div className="eyebrow">
          <span className="signal" aria-hidden="true" />
          Live Transaction Lifecycle
        </div>
        <span className="pill lime">{status}</span>
      </div>
      <div className="viz-steps" role="list">
        {steps.map((st) => (
          <div key={st.key} role="listitem" className="viz-step" data-state={st.done ? "pass" : "pending"}>
            <strong>{st.label}</strong>
            <span className="muted">{st.done ? "Confirmed / Reached" : "Pending state"}</span>
          </div>
        ))}
      </div>
      {txHashes && txHashes.length > 0 && (
        <div className="badge-row">
          {txHashes.map((t, i) => (
            <span key={i} className="pill">
              {t.label}: {t.hash ? `${t.hash.slice(0, 10)}…` : "indexed"}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
