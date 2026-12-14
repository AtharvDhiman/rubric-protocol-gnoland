import type { Receipt, Task } from "../circuit";

export type WalletRole = "creator" | "worker" | "reviewer" | "verifier" | "agent";
export type GraphEdgeType = "funding" | "submission" | "payment" | "review" | "verification" | "team";

export type GraphNode = {
  id: string;
  roles: WalletRole[];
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

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  type: GraphEdgeType;
  bountyId: string;
  amountUgnot: number;
  txHash: string;
  time: number;
};

export type PaymentCycle = {
  wallets: string[];
  totalAmountUgnot: number;
  edgeCount: number;
};

export type WalletGraphAnalysis = {
  truncated: boolean;
  nodeCount: number;
  edgeCount: number;
  componentCount: number;
  communityCount: number;
  reciprocityRatio: number;
  cycles: PaymentCycle[];
  highConcentrationWallets: { wallet: string; hhi: number; topShare: number; sampleSize: number }[];
  repeatedPairs: { a: string; b: string; count: number; totalAmountUgnot: number; bountyIds: string[] }[];
  reviewerOverlapPairs: { reviewer: string; counterparty: string; count: number; bountyIds: string[] }[];
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type GraphFilter = {
  wallet?: string;
  types?: GraphEdgeType[];
  fromMs?: number;
  toMs?: number;
  maxNodes?: number;
  maxEdges?: number;
};

const FEE_BPS = 200;

export function buildWalletGraph(
  tasks: Task[],
  receipts: Receipt[],
  agentWallets: string[] = [],
  filter: GraphFilter = {},
): WalletGraphAnalysis {
  const maxNodes = Math.min(250, filter.maxNodes ?? 200);
  const maxEdges = Math.min(800, filter.maxEdges ?? 600);
  const allowedTypes = filter.types?.length ? new Set(filter.types) : null;

  const receiptMap = new Map<string, Receipt[]>();
  for (const r of receipts) {
    const list = receiptMap.get(r.task) ?? [];
    list.push(r);
    receiptMap.set(r.task, list);
  }

  type MutableNode = {
    id: string;
    roles: Set<WalletRole>;
    fundedCount: number;
    settledCount: number;
    refundedCount: number;
    disputedCount: number;
    reviewedCount: number;
    verifiedCount: number;
    totalEarnedUgnot: number;
    totalFundedUgnot: number;
  };

  const nodeMap = new Map<string, MutableNode>();
  const ensureNode = (wallet: string, role?: WalletRole) => {
    let n = nodeMap.get(wallet);
    if (!n) {
      n = {
        id: wallet,
        roles: new Set(),
        fundedCount: 0,
        settledCount: 0,
        refundedCount: 0,
        disputedCount: 0,
        reviewedCount: 0,
        verifiedCount: 0,
        totalEarnedUgnot: 0,
        totalFundedUgnot: 0,
      };
      nodeMap.set(wallet, n);
    }
    if (role) n.roles.add(role);
    return n;
  };

  for (const w of agentWallets) {
    if (w) ensureNode(w, "agent");
  }

  const rawEdges: GraphEdge[] = [];
  const addEdge = (edge: Omit<GraphEdge, "id">) => {
    if (!edge.source || !edge.target) return;
    if (allowedTypes && !allowedTypes.has(edge.type)) return;
    if (filter.fromMs && edge.time > 0 && edge.time < filter.fromMs) return;
    if (filter.toMs && edge.time > 0 && edge.time > filter.toMs) return;
    rawEdges.push({
      ...edge,
      id: `${edge.type}:${edge.bountyId}:${edge.source}:${edge.target}:${rawEdges.length}`,
    });
  };

  for (const task of tasks) {
    const taskReceipts = receiptMap.get(task.id) ?? [];
    const txTime = (method: string) => {
      const r = taskReceipts.find((item) => item.method === method);
      return r ? { hash: r.hash, time: Number(r.time) } : { hash: "", time: (task.decidedAt || task.deadline) * 1000 };
    };

    const poster = ensureNode(task.poster, "creator");
    poster.fundedCount++;
    poster.totalFundedUgnot += task.amount;

    const sealInfo = txTime("Seal");
    addEdge({
      source: task.poster,
      target: task.poster,
      type: "funding",
      bountyId: task.id,
      amountUgnot: task.amount,
      txHash: sealInfo.hash,
      time: sealInfo.time,
    });

    if (task.worker) {
      const worker = ensureNode(task.worker, "worker");
      const subInfo = txTime("SubmitWork");
      addEdge({
        source: task.worker,
        target: task.poster,
        type: "submission",
        bountyId: task.id,
        amountUgnot: task.amount,
        txHash: subInfo.hash,
        time: subInfo.time,
      });

      if (task.status === "SETTLED") {
        const fee = Math.floor((task.amount * FEE_BPS) / 10000);
        const payout = task.amount - fee;
        const verdictInfo = txTime("RecordVerdict");
        if (task.teamShares?.length) {
          for (const share of task.teamShares) {
            const member = ensureNode(share.wallet, "worker");
            member.settledCount++;
            member.totalEarnedUgnot += share.amount;
            addEdge({
              source: task.poster,
              target: share.wallet,
              type: "team",
              bountyId: task.id,
              amountUgnot: share.amount,
              txHash: verdictInfo.hash,
              time: verdictInfo.time,
            });
          }
        } else {
          worker.settledCount++;
          worker.totalEarnedUgnot += payout;
          addEdge({
            source: task.poster,
            target: task.worker,
            type: "payment",
            bountyId: task.id,
            amountUgnot: payout,
            txHash: verdictInfo.hash,
            time: verdictInfo.time,
          });
        }
      } else if (task.status === "REFUNDED") {
        poster.refundedCount++;
      }
    } else if (task.status === "REFUNDED") {
      poster.refundedCount++;
    }

    if (task.disputeHash) {
      poster.disputedCount++;
    }

    if (task.signer && task.method === "human") {
      const rev = ensureNode(task.signer, "reviewer");
      rev.reviewedCount++;
      const revInfo = txTime("RecordVerdict");
      addEdge({
        source: task.signer,
        target: task.worker || task.poster,
        type: "review",
        bountyId: task.id,
        amountUgnot: task.amount,
        txHash: revInfo.hash,
        time: revInfo.time,
      });
    }

    for (const r of taskReceipts) {
      if (r.method === "CastVerifierVote" && r.signer) {
        const ver = ensureNode(r.signer, "verifier");
        ver.verifiedCount++;
        addEdge({
          source: r.signer,
          target: task.worker || task.poster,
          type: "verification",
          bountyId: task.id,
          amountUgnot: task.amount,
          txHash: r.hash,
          time: Number(r.time),
        });
      }
      if (r.method === "RecordHold" && r.signer) {
        const holder = ensureNode(r.signer, "reviewer");
        holder.reviewedCount++;
        addEdge({
          source: r.signer,
          target: task.worker || task.poster,
          type: "review",
          bountyId: task.id,
          amountUgnot: task.amount,
          txHash: r.hash,
          time: Number(r.time),
        });
      }
    }
  }

  let filteredEdges = rawEdges;
  if (filter.wallet) {
    filteredEdges = rawEdges.filter((e) => e.source === filter.wallet || e.target === filter.wallet);
  }
  const truncated = filteredEdges.length > maxEdges;
  const edges = filteredEdges.slice(0, maxEdges);

  const activeWalletIds = new Set<string>();
  if (filter.wallet) activeWalletIds.add(filter.wallet);
  for (const e of edges) {
    activeWalletIds.add(e.source);
    activeWalletIds.add(e.target);
  }
  if (!filter.wallet && edges.length === 0) {
    for (const w of Array.from(nodeMap.keys()).slice(0, maxNodes)) activeWalletIds.add(w);
  }

  const nodeIds = Array.from(activeWalletIds).slice(0, maxNodes);
  const nodeIdSet = new Set(nodeIds);
  const boundedEdges = edges.filter((e) => nodeIdSet.has(e.source) && nodeIdSet.has(e.target));

  // Adjacency for undirected connected components & community detection
  const neighbors = new Map<string, Set<string>>();
  const degree = new Map<string, number>();
  for (const id of nodeIds) {
    neighbors.set(id, new Set());
    degree.set(id, 0);
  }
  for (const e of boundedEdges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    if (e.source !== e.target) {
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
      neighbors.get(e.source)?.add(e.target);
      neighbors.get(e.target)?.add(e.source);
    }
  }

  // Connected components
  const componentId = new Map<string, number>();
  let compCounter = 0;
  for (const id of nodeIds) {
    if (componentId.has(id)) continue;
    compCounter++;
    const queue = [id];
    componentId.set(id, compCounter);
    while (queue.length) {
      const curr = queue.shift()!;
      for (const next of neighbors.get(curr) ?? []) {
        if (!componentId.has(next)) {
          componentId.set(next, compCounter);
          queue.push(next);
        }
      }
    }
  }

  // Deterministic bounded label propagation for community grouping
  const labels = new Map<string, number>();
  nodeIds.forEach((id, idx) => labels.set(id, idx + 1));
  for (let iter = 0; iter < 12; iter++) {
    let changed = false;
    for (const id of nodeIds) {
      const nbrs = Array.from(neighbors.get(id) ?? []);
      if (!nbrs.length) continue;
      const counts = new Map<number, number>();
      for (const n of nbrs) {
        const lbl = labels.get(n)!;
        counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
      }
      let best = labels.get(id)!;
      let bestCount = -1;
      for (const [lbl, cnt] of Array.from(counts.entries()).sort((a, b) => a[0] - b[0])) {
        if (cnt > bestCount) {
          best = lbl;
          bestCount = cnt;
        }
      }
      if (best !== labels.get(id)) {
        labels.set(id, best);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Payment graph analysis: reciprocity, cycles, concentration, repeated pairs
  const paymentEdges = boundedEdges.filter((e) => (e.type === "payment" || e.type === "team") && e.source !== e.target);
  const directedPay = new Map<string, Map<string, number>>();
  const pairBounties = new Map<string, { a: string; b: string; count: number; total: number; ids: Set<string> }>();
  const walletCounterparties = new Map<string, Map<string, number>>();
  const reviewerOverlaps = new Map<string, { reviewer: string; counterparty: string; ids: Set<string> }>();

  for (const e of paymentEdges) {
    const out = directedPay.get(e.source) ?? new Map<string, number>();
    out.set(e.target, (out.get(e.target) ?? 0) + e.amountUgnot);
    directedPay.set(e.source, out);

    const [a, b] = e.source < e.target ? [e.source, e.target] : [e.target, e.source];
    const pk = `${a}|${b}`;
    const entry = pairBounties.get(pk) ?? { a, b, count: 0, total: 0, ids: new Set() };
    if (!entry.ids.has(e.bountyId)) {
      entry.ids.add(e.bountyId);
      entry.count++;
    }
    entry.total += e.amountUgnot;
    pairBounties.set(pk, entry);

    for (const [self, other] of [[e.source, e.target], [e.target, e.source]]) {
      const cp = walletCounterparties.get(self) ?? new Map<string, number>();
      cp.set(other, (cp.get(other) ?? 0) + 1);
      walletCounterparties.set(self, cp);
    }
  }

  for (const e of boundedEdges) {
    if ((e.type === "review" || e.type === "verification") && e.source !== e.target) {
      const rk = `${e.source}|${e.target}`;
      const rev = reviewerOverlaps.get(rk) ?? { reviewer: e.source, counterparty: e.target, ids: new Set() };
      rev.ids.add(e.bountyId);
      reviewerOverlaps.set(rk, rev);
    }
  }

  // Reciprocity over directed payment pairs
  let directedPairCount = 0;
  let reciprocalPairs = 0;
  for (const [src, targets] of directedPay.entries()) {
    for (const tgt of targets.keys()) {
      directedPairCount++;
      if (directedPay.get(tgt)?.has(src)) reciprocalPairs++;
    }
  }
  const reciprocityRatio = directedPairCount ? Number((reciprocalPairs / directedPairCount).toFixed(3)) : 0;

  // Bounded simple cycle detection (length 2..4) on directed payment graph
  const cycles: PaymentCycle[] = [];
  const seenCycles = new Set<string>();
  const payNodes = Array.from(directedPay.keys()).sort();
  for (const start of payNodes) {
    const stack: { node: string; path: string[]; sum: number }[] = [{ node: start, path: [start], sum: 0 }];
    while (stack.length && cycles.length < 25) {
      const curr = stack.pop()!;
      const nextMap = directedPay.get(curr.node);
      if (!nextMap) continue;
      for (const [nxt, amt] of nextMap.entries()) {
        if (nxt === start && curr.path.length >= 2) {
          const canonical = [...curr.path].sort().join(",");
          if (!seenCycles.has(canonical)) {
            seenCycles.add(canonical);
            cycles.push({
              wallets: [...curr.path, start],
              totalAmountUgnot: curr.sum + amt,
              edgeCount: curr.path.length,
            });
          }
        } else if (curr.path.length < 4 && !curr.path.includes(nxt) && nxt > start) {
          stack.push({ node: nxt, path: [...curr.path, nxt], sum: curr.sum + amt });
        }
      }
    }
  }

  const highConcentrationWallets: WalletGraphAnalysis["highConcentrationWallets"] = [];
  const nodes: GraphNode[] = nodeIds.map((id) => {
    const m = ensureNode(id);
    const cp = walletCounterparties.get(id);
    let hhi: number | null = null;
    let topShare: number | null = null;
    if (cp && cp.size > 0) {
      const totalInteractions = Array.from(cp.values()).reduce((s, v) => s + v, 0);
      const shares = Array.from(cp.values()).map((c) => c / totalInteractions);
      hhi = Number(shares.reduce((s, p) => s + p * p, 0).toFixed(3));
      topShare = Number(Math.max(...shares).toFixed(3));
      if (totalInteractions >= 3 && hhi >= 0.6) {
        highConcentrationWallets.push({ wallet: id, hhi, topShare, sampleSize: totalInteractions });
      }
    }
    return {
      id,
      roles: Array.from(m.roles).sort(),
      degree: degree.get(id) ?? 0,
      fundedCount: m.fundedCount,
      settledCount: m.settledCount,
      refundedCount: m.refundedCount,
      disputedCount: m.disputedCount,
      reviewedCount: m.reviewedCount,
      verifiedCount: m.verifiedCount,
      totalEarnedUgnot: m.totalEarnedUgnot,
      totalFundedUgnot: m.totalFundedUgnot,
      componentId: componentId.get(id) ?? 0,
      communityId: labels.get(id) ?? 0,
      counterpartyHhi: hhi,
      topCounterpartyShare: topShare,
    };
  });

  const repeatedPairs = Array.from(pairBounties.values())
    .filter((p) => p.count >= 2)
    .sort((x, y) => y.count - x.count || y.total - x.total)
    .slice(0, 20)
    .map((p) => ({ a: p.a, b: p.b, count: p.count, totalAmountUgnot: p.total, bountyIds: Array.from(p.ids).slice(0, 10) }));

  const reviewerOverlapPairs = Array.from(reviewerOverlaps.values())
    .filter((r) => r.ids.size >= 2)
    .sort((x, y) => y.ids.size - x.ids.size)
    .slice(0, 20)
    .map((r) => ({ reviewer: r.reviewer, counterparty: r.counterparty, count: r.ids.size, bountyIds: Array.from(r.ids).slice(0, 10) }));

  return {
    truncated,
    nodeCount: nodes.length,
    edgeCount: boundedEdges.length,
    componentCount: compCounter,
    communityCount: new Set(nodes.map((n) => n.communityId)).size,
    reciprocityRatio,
    cycles,
    highConcentrationWallets: highConcentrationWallets.sort((x, y) => y.hhi - x.hhi).slice(0, 20),
    repeatedPairs,
    reviewerOverlapPairs,
    nodes,
    edges: boundedEdges,
  };
}
