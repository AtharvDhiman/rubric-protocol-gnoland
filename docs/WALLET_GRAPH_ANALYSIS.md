# Wallet Relationship Graph Analysis

Safety Car (`/safety-car`, `/api/v2/risk`, `web/lib/fraud/graph.ts`, `web/components/SafetyCarGraph.tsx`) constructs a bounded interaction graph exclusively from confirmed indexed chain records and explicitly scoped tables.

## Graph Data Model

- **Nodes (`WalletRole`)**: `creator`, `worker`, `reviewer`, `verifier`, `agent`.
- **Directed Edges (`GraphEdgeType`)**: `funding`, `submission`, `payment`, `review`, `verification`, `team`.
- **Bounding Guarantees**: Reads at most 240 recent indexed tasks cleanly bounded against DoS / memory spikes.

## Implemented Graph Algorithms

1. **Connected Components**: Union-Find / BFS traversal identifying isolated collaboration clusters (`componentId`).
2. **Community Grouping**: Bounded neighborhood label-propagation / modularity grouping (`communityId`).
3. **Directed Payment Cycle Detection**: Depth-limited DFS (`length 2..4`) spotting circular fund flows (`creator -> worker -> ... -> creator`).
4. **Counterparty Concentration (HHI & Top Share)**: Herfindahl-Hirschman Index measuring whether a wallet transacts almost exclusively with a single counterparty.
5. **Reciprocity Ratio & Repeated Interaction Pairs**: Measures mutual bi-directional funding/work relationships and repeated pair counts.

## Interactive & Accessible Frontend

- **SVG Pan & Zoom Canvas**: Click nodes to inspect role breakdown, settled/refunded/disputed counts, HHI concentration, and Race Passport links; click edges to inspect transaction hashes, GNOT amounts, and Proof Explorer links.
- **Accessible Alternative**: Full tabular ledger mirroring every visible edge + explicit incomplete index coverage warning banner when database sync lags chain head.
