# Architecture

Rubric connects a poster, worker, and independent evaluator around an immutable rubric and a funded Gno.land bounty. The realm stores commitments and authorizes state transitions. The application stores public evidence so third parties can recheck the commitments.

## Independent verifier path

```mermaid
flowchart TD
    A[Poster funds and seals three addresses] --> B[Worker commits a submission]
    B --> C[Named verifiers check the same criteria and evidence]
    C --> D[Each wallet signs one vote and a report digest]
    D --> E{Matching votes meet the threshold}
    E -->|Agreement| F[Challenge window with escrow locked]
    E -->|Impossible agreement or timeout| G[Independent review]
    F -->|Challenge| G
    F -->|Window closes| H[Permissionless finalization]
    G --> I[Signed independent verdict or eligible expiry]
    H --> J[Payment or refund with receipts]
    I --> J
```

The realm snapshots the authorized roster at funding and binds each vote to the exact submission hash. Registry changes apply to future funding. TypeScript and the command-line runner use the same hybrid evidence policy, while wallets authenticate the individual votes. Neon indexes receipts and stores each published report by its SHA-256 commitment. Read-only clients can retrieve the native quorum state directly through Gno RPC. The existing public realm keeps its original chain path and verification policy.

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

## Verification and independent review

```mermaid
flowchart TD
  S[Read matching criteria and submission] --> D[Run exact and public GitHub checks]
  D --> G[Assess remaining clauses with Gemini]
  G --> C{Complete and grounded?}
  C -->|Uncertain| H[Hold escrow for an independent reviewer]
  C -->|Eligible| A{Challenge enabled?}
  A -->|Legacy| T[Record verdict and pay or refund]
  A -->|Candidate| P[Record proposal and keep funds locked]
  P -->|Losing party challenges| R[Independent reviewer rules]
  P -->|Unchallenged cutoff| T
  H --> T
  R --> T
  T --> E[Pair evidence hashes with successful receipts]
  E --> X[Verify live chain reference or export archive]
```

An expired unresolved bounty follows the realm's reclaim rule. The web verifier checks active state and manages retries. Rechecking proof evidence never changes escrow.


## V2 Subsystems Architecture Summary

The application architecture separates untrusted LLM evaluation, offline evidence processing, and chain custody across modular boundaries:
- **Multi-Provider AI Layer (`web/lib/ai/`)**: Requirement, Evidence, Technical, Security, Critic, and Policy agents orchestrated with circuit breakers, request caching, and mandatory human-review escalation on model disagreement or outage.
- **Verifier Quorum & Scheduler (`web/lib/server/verifiers.ts`, `web/lib/agents/pipeline.ts`)**: Atomic PostgreSQL/SQLite leasing tables (`verifier_jobs`, `agent_jobs`, `agent_executions`) paired with standalone signed CLI runners (`web/scripts/verifier-runner.ts`, `web/scripts/run-agent-pipeline.ts`).
- **Fraud Graph & Reputation (`web/lib/fraud/`, `web/lib/reputation.ts`)**: Bounded component/cycle/HHI graph analytics plus robust statistical rules (`MAD`/`IQR`) and transparent `reputation-v2` metrics surfaced in Safety Car (`/safety-car`), Race Passport (`/passport/[wallet]`), and Podium (`/podium`).
- **Evidence & Replication (`web/lib/ocr-browser.ts`, `web/lib/server/remote-guard.ts`, `web/lib/server/replication.ts`)**: Client-side Web Worker OCR, SSRF/IPv6-hardened remote inspectors, Manifest v2 portable archives, and optional public-only Kubo/IPFS replication.
