# Architecture

Rubric connects a poster, worker, and independent evaluator around an immutable rubric and a funded Gno.land bounty. The realm stores commitments and authorizes state transitions. The application stores public evidence so third parties can recheck the commitments.

```mermaid
flowchart LR
    A[Adena wallet] -->|Authorized messages| B[Gno.land testnet realm]
    C[Next.js on Vercel] -->|Validated RPC reads| B
    C -->|Evidence and job state| D[(Neon Postgres)]
    C -->|Exact text and public code checks| E[Deterministic checks]
    C -->|Bounded criteria and submission| F[Gemini]
    C -->|Dedicated testnet signer| B
    G[Vercel Cron and GitHub recovery] -->|Authenticated| C
    H[Proof bundle] -->|Offline rehash| I[Independent verifier]
```

## Bounty lifecycle

```mermaid
sequenceDiagram
    participant P as Poster
    participant R as Realm
    participant W as Worker
    participant V as Verifier
    P->>R: Seal rubric digest and exact bounty
    W->>R: Commit submitted work digest
    W->>V: Publish matching evidence
    V->>R: Hold or sign the verdict
    alt Approved
        R->>W: Worker payout after 2 percent fee
    else Rejected or expired
        R->>P: Full refund
    end
```

A durable queue stores ownership, backoff, attempts and dead-letter state. One signer lease per chain and realm guards sequence use. Before sending a saved verdict, the worker re-reads the current commitment. A separate index job pages compact block headers and loads transaction results for nonempty blocks. Every matching receipt is tied to the configured package and a successful blockchain event. Bounded oldest-first task reconciliation populates missing index pages. Task list keys remain stable when new items arrive.

Dashboard filters are database projections. A task detail and write preflight query the chain directly. Index counts may lag authoritative on-chain counts. PostgreSQL and SQLite apply the same idempotent writes and uniqueness rules. Production fails closed if its durable database cannot be opened.

## Versioned extensions

The next realm candidate adds an opt-in challenge period at funding time. An automatic decision moves a participating bounty to `PROPOSED` with a 24-hour window. The losing party can dispute the exact committed proposal. Settlement awaits an independent reviewer for a dispute or permissionless finalization after an unchallenged cutoff. The web reader recognizes both contract versions. Existing Onyx bounties keep their original contract and proof references. [State transitions](SMART_CONTRACTS.md)

Proof verification recomputes evidence digests and uses a fresh RPC reference for the task. The receipt reader checks the transaction bytes, success result and bounty event. It uses the index to find the receipt heights. When an indexed receipt is missing, verification reports incomplete coverage. The PostgreSQL and SQLite tables retain their existing shape and use the same queries for candidate states.

Milestones can be tracked as multiple independently funded bounties with an off-chain grouping. A shared deposit would require new per-milestone locks and conservation rules.
