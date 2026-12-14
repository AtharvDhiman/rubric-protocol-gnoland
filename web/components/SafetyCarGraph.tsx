"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { gnot } from "@/lib/circuit";
import { requestJson } from "@/lib/wallet-web";

type GraphNode = {
  id: string;
  roles: string[];
  degree: number;
  fundedCount: number;
  settledCount: number;
  refundedCount: number;
  disputedCount: number;
  reviewedCount: number;
  verifiedCount: number;
  totalEarnedUgnot: number;
  totalFundedUgnot: number;
  componentId: number;
  communityId: number;
  counterpartyHhi: number | null;
  topCounterpartyShare: number | null;
};

type GraphEdge = {
  id: string;
  source: string;
  target: string;
  type: "funding" | "submission" | "payment" | "review" | "verification" | "team";
  bountyId: string;
  amountUgnot: number;
  txHash: string;
  time: number;
};

type RiskObservation = {
  subjectType: string;
  subjectId: string;
  riskCategory: string;
  severity: "info" | "low" | "medium" | "high";
  advisoryScore: number;
  sampleSize: number;
  observations: string[];
  evidenceRefs: string[];
  scoringExplanation: string;
  limitations: string;
};

type RiskPayload = {
  network: { chainId: string; realm: string };
  coverage: {
    indexedTasks: number;
    indexedReceipts: number;
    indexedBlock: number | null;
    headBlock: number | null;
    incompleteCoverage: boolean;
    note: string;
  };
  graph: {
    truncated: boolean;
    nodeCount: number;
    edgeCount: number;
    componentCount: number;
    communityCount: number;
    reciprocityRatio: number;
    cycles: { wallets: string[]; totalAmountUgnot: number; edgeCount: number }[];
    highConcentrationWallets: { wallet: string; hhi: number; topShare: number; sampleSize: number }[];
    repeatedPairs: { a: string; b: string; count: number; totalAmountUgnot: number; bountyIds: string[] }[];
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
  observations: RiskObservation[];
  policy: { advisoryOnly: boolean; mlModelStatus: string };
};

const edgeColors: Record<GraphEdge["type"], string> = {
  payment: "#d5ff38",
  funding: "#79d2ff",
  submission: "#c5b3ff",
  review: "#ffb89e",
  verification: "#7af2b8",
  team: "#ffd770",
};

const allEdgeTypes: GraphEdge["type"][] = ["funding", "submission", "payment", "review", "verification", "team"];

export function SafetyCarGraph() {
  const { api, prefix } = useRealmPaths();
  const [data, setData] = useState<RiskPayload | null>(null);
  const [notice, setNotice] = useState("");
  const [walletFilter, setWalletFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [activeTypes, setActiveTypes] = useState<GraphEdge["type"][]>(allEdgeTypes);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null);

  async function fetchGraph(e?: FormEvent) {
    if (e) e.preventDefault();
    setNotice("");
    try {
      const qs = new URLSearchParams();
      if (walletFilter.trim()) qs.set("wallet", walletFilter.trim());
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      if (activeTypes.length && activeTypes.length < allEdgeTypes.length) qs.set("types", activeTypes.join(","));
      const res = await requestJson<RiskPayload>(api + "/risk?" + qs.toString());
      setData(res);
      setSelectedNodeId(res.graph.nodes[0]?.id ?? null);
      setSelectedEdgeId(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not load wallet graph.");
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    requestJson<RiskPayload>(api + "/risk", { signal: controller.signal })
      .then((res) => {
        setData(res);
        setSelectedNodeId(res.graph.nodes[0]?.id ?? null);
        setSelectedEdgeId(null);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setNotice(err instanceof Error ? err.message : "Could not load wallet graph.");
        }
      });
    return () => controller.abort();
  }, [api]);

  // Deterministic circular force-free layout so identical indexed graphs render reproducibly
  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const nodes = data?.graph.nodes ?? [];
    const n = nodes.length;
    if (!n) return map;
    const cx = 420;
    const cy = 230;
    nodes.forEach((node, idx) => {
      const ring = node.componentId % 2 === 0 ? 155 : 95;
      const angle = (idx * 2 * Math.PI) / n - Math.PI / 2;
      map.set(node.id, {
        x: cx + Math.cos(angle) * ring,
        y: cy + Math.sin(angle) * ring,
      });
    });
    return map;
  }, [data]);

  const selectedNode = data?.graph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = data?.graph.edges.find((e) => e.id === selectedEdgeId) ?? null;
  const cycleWalletSet = useMemo(() => {
    const s = new Set<string>();
    data?.graph.cycles.forEach((c) => c.wallets.forEach((w) => s.add(w)));
    return s;
  }, [data]);

  function toggleType(t: GraphEdge["type"]) {
    setActiveTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  }

  return (
    <div className="dashboard">
      <section className="panel">
        <div className="badge-row">
          <span className="pill lime">Advisory Risk Engine</span>
          {data && (
            <span className={`pill ${data.coverage.incompleteCoverage ? "warn" : "lime"}`}>
              Index Coverage: {data.coverage.indexedBlock ?? "N/A"} / {data.coverage.headBlock ?? "N/A"}
            </span>
          )}
          {data && <span className="pill">Nodes: {data.graph.nodeCount} · Edges: {data.graph.edgeCount}</span>}
          {data && <span className="pill">Cycles detected: {data.graph.cycles.length}</span>}
        </div>
        {data && (
          <p className="muted" style={{ marginTop: 10 }}>
            {data.coverage.note} {data.policy.mlModelStatus}
          </p>
        )}
        <p className="message">
          Advisory notice: Graph metrics and statistical anomalies never autonomously reject payouts or brand a wallet
          fraudulent; reviewers evaluate underlying transaction receipts independently.
        </p>
        {notice && <p className="message fault" role="alert">{notice}</p>}
      </section>

      <section className="panel form">
        <h2>Filter Indexed Interactions</h2>
        <form className="form" onSubmit={(e) => void fetchGraph(e)}>
          <div className="form-row">
            <label>
              Wallet address (g1...)
              <input
                value={walletFilter}
                onChange={(e) => setWalletFilter(e.target.value)}
                placeholder="Filter connected components by wallet"
              />
            </label>
            <div className="form-row">
              <label>
                From date
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </label>
              <label>
                To date
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </label>
            </div>
          </div>
          <div className="badge-row">
            {allEdgeTypes.map((t) => (
              <label key={t} className="check-inline">
                <input type="checkbox" checked={activeTypes.includes(t)} onChange={() => toggleType(t)} />
                <span style={{ color: edgeColors[t] }}>{t}</span>
              </label>
            ))}
          </div>
          <button className="button primary">Apply Graph Filters</button>
        </form>
      </section>

      <section className="panel">
        <div className="badge-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2>Interactive Wallet Relationship Graph</h2>
          <div className="actions">
            <button type="button" className="button outline" onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}>
              Zoom in
            </button>
            <button type="button" className="button outline" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
              Zoom out
            </button>
            <button
              type="button"
              className="button outline"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              Reset view
            </button>
          </div>
        </div>

        <div
          className="graph-wrap"
          onPointerDown={(e) => setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y })}
          onPointerMove={(e) => {
            if (dragOrigin) setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
          }}
          onPointerUp={() => setDragOrigin(null)}
          onPointerLeave={() => setDragOrigin(null)}
        >
          <svg
            className="graph-svg"
            viewBox="0 0 840 460"
            role="group"
            aria-busy={!data && !notice}
            aria-label="Wallet relationship graph showing creators, workers, reviewers, verifiers, and agent transactions"
          >
            <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
              {(data?.graph.edges ?? []).map((edge) => {
                const from = positions.get(edge.source);
                const to = positions.get(edge.target);
                if (!from || !to) return null;
                const active = selectedEdgeId === edge.id;
                return (
                  <g key={edge.id}>
                    <line
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      tabIndex={0}
                      role="button"
                      aria-pressed={active}
                      aria-label={`Inspect ${edge.type} from ${edge.source} to ${edge.target}`}
                      onKeyDown={event => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                      }}
                      stroke={edgeColors[edge.type]}
                      strokeWidth={active ? 3.5 : 1.8}
                      strokeOpacity={active ? 1 : 0.65}
                      onClick={() => {
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                      }}
                      style={{ cursor: "pointer" }}
                    />
                  </g>
                );
              })}

              {(data?.graph.nodes ?? []).map((node) => {
                const pos = positions.get(node.id);
                if (!pos) return null;
                const isSelected = selectedNodeId === node.id;
                const inCycle = cycleWalletSet.has(node.id);
                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x} ${pos.y})`}
                    onClick={() => {
                      setSelectedNodeId(node.id);
                      setSelectedEdgeId(null);
                    }}
                    tabIndex={0}
                    role="button"
                    aria-pressed={isSelected}
                    aria-label={`Inspect wallet ${node.id}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedNodeId(node.id);
                        setSelectedEdgeId(null);
                      }
                    }}
                    style={{ cursor: "pointer" }}
                  >
                    <circle
                      r={isSelected ? 15 : 11}
                      fill={inCycle ? "#ffa686" : "#d5ff38"}
                      stroke={isSelected ? "#f0f1e5" : "#0e1211"}
                      strokeWidth={isSelected ? 3 : 2}
                    />
                    <text y={25} textAnchor="middle" fill="#f0f1e5" fontSize="11" fontFamily="monospace">
                      {node.id.slice(0, 7)}…{node.id.slice(-4)}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {selectedNode && (
          <div className="panel" style={{ marginTop: 16 }}>
            <h3>Selected Wallet: {selectedNode.id}</h3>
            <p className="muted">
              Roles: {selectedNode.roles.join(", ")} · Component #{selectedNode.componentId} · Community #
              {selectedNode.communityId} · Degree {selectedNode.degree}
            </p>
            <p>
              Funded: {selectedNode.fundedCount} ({gnot(selectedNode.totalFundedUgnot)} GNOT) · Settled:{" "}
              {selectedNode.settledCount} ({gnot(selectedNode.totalEarnedUgnot)} GNOT) · Refunded:{" "}
              {selectedNode.refundedCount} · Disputed: {selectedNode.disputedCount} · HHI:{" "}
              {selectedNode.counterpartyHhi !== null ? selectedNode.counterpartyHhi.toFixed(3) : "N/A"}
            </p>
            <Link className="button outline" href={`${prefix}/passport/${selectedNode.id}`}>
              Open Race Passport
            </Link>
          </div>
        )}

        {selectedEdge && (
          <div className="panel" style={{ marginTop: 16 }}>
            <h3>
              Transaction Edge ({selectedEdge.type}) · {gnot(selectedEdge.amountUgnot)} GNOT
            </h3>
            <p>
              From <code>{selectedEdge.source}</code> to <code>{selectedEdge.target}</code>
            </p>
            <p className="muted">
              Bounty <Link href={`${prefix}/proof/${selectedEdge.bountyId}`}>{selectedEdge.bountyId}</Link> ·{" "}
              {new Date(selectedEdge.time).toLocaleString()}
              {selectedEdge.txHash ? ` · Tx ${selectedEdge.txHash}` : ""}
            </p>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Explainable Anomaly &amp; Collusion Observations</h2>
        {data?.observations.length ? (
          <div className="report">
            {data.observations.map((obs, idx) => (
              <article key={idx} className="viz-card">
                <div className="badge-row" style={{ justifyContent: "space-between" }}>
                  <strong>{obs.riskCategory}</strong>
                  <span className={`pill ${obs.severity === "high" || obs.severity === "medium" ? "warn" : "lime"}`}>
                    {obs.severity} · score {obs.advisoryScore}/100 · n={obs.sampleSize}
                  </span>
                </div>
                <p>{obs.scoringExplanation}</p>
                <ul>
                  {obs.observations.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
                <small className="muted">Limitations: {obs.limitations}</small>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted">No elevated collusion or timing anomalies detected across the current indexed filter.</p>
        )}
      </section>

      <section className="panel">
        <h2>Accessible Tabular Graph Edges ({data?.graph.edges.length ?? 0})</h2>
        {data?.graph.edges.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Relationship</th>
                  <th>Source</th>
                  <th>Target</th>
                  <th>Bounty</th>
                  <th>Amount (GNOT)</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {data.graph.edges.slice(0, 60).map((e) => (
                  <tr key={e.id}>
                    <td>{e.type}</td>
                    <td><code>{e.source.slice(0, 12)}…</code></td>
                    <td><code>{e.target.slice(0, 12)}…</code></td>
                    <td><Link href={`${prefix}/proof/${e.bountyId}`}>{e.bountyId.slice(0, 10)}…</Link></td>
                    <td>{gnot(e.amountUgnot)}</td>
                    <td>{new Date(e.time).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No confirmed edges match the current filter.</p>
        )}
      </section>
    </div>
  );
}
