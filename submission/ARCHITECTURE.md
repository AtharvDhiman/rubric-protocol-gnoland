# Architecture

```mermaid
flowchart LR
  A[Adena] -->|Signed writes| R[Gno realm]
  A --> U[Proof Circuit]
  U -->|Committed state and receipts| R
  U --> D[(Neon evidence and durable queue)]
  D --> V[Deterministic checks and Gemini]
  V -->|Authorized testnet call| R
  R --> G[Gnoweb]
  D --> P[Proof Explorer]
  R --> P
```

Escrow and authorization live in the realm. The app stores public evidence and queued work, and publishes only material that matches chain commitments. Proof Explorer fetches a fresh chain reference and compares each confirmed receipt. [Engineering architecture](../ARCHITECTURE.md)
