# Rubric Protocol architecture

Rubric binds a bounty to its acceptance criteria, submitted work and final decision through SHA-256 commitments. The [Gno realm](realm/proofcircuit.gno) holds escrow and checks who can move funds. The web app stores evidence, schedules evaluation and helps readers compare proofs against chain state.

The existing Onyx path ends in `/proofcircuit`. Its historical receipts belong to that exact chain and realm. The repository also contains a candidate with workflow, project, panel and quorum support. Check the configured realm's capabilities before enabling a candidate action. A local validator run establishes behavior only for the tested source and configuration.

## Components and authority

```mermaid
flowchart LR
    U[Browser and Adena] -->|Signed calls| R[Gno realm]
    U -->|Public evidence and wallet sessions| A[Next.js routes]
    A -->|Trusted RPC reads| R
    A -->|Evidence, jobs, leases and receipt index| DB[(PostgreSQL or local SQLite)]
    A -->|Eligible single-verifier tasks| V[Verification worker]
    V -->|Exact, JSON, CSV, GitHub and Gno checks| D[Evidence adapters]
    V -->|Semantic criteria| M[Configured model provider]
    V -->|Validated decision| S[Separate verifier signer]
    S -->|RecordHold or RecordVerdict| R
    Q[Independent quorum operator] -->|CastVerifierVote| R
    Q -->|Retrieve work and publish vote report| A
    A --> X[Proof Explorer and archive export]
```

- [Adena](web/lib/adena.ts) checks the selected chain, wallet, realm and funding before requesting a wallet transaction. An [eight-hour web session](web/lib/server/session.ts) grants access to wallet-specific routes. Every blockchain call remains subject to the realm's authorization rules.
- The [chain client](web/lib/server/chain.ts) validates typed realm responses. The [RPC client](web/lib/server/rpc.ts) checks network and sync status, limits wait times and supports a second Onyx origin. The task list, leaderboard and telemetry are projections and may lag. Task details and signing checks use the chain.
- [Storage](web/lib/server/storage.ts) uses PostgreSQL when configured and SQLite for local development. Vercel requires a durable database. The deployment scope combines chain ID and realm so identical task IDs across deployments keep separate records.
- [Receipt indexing](web/lib/server/receipts.ts) matches the transaction bytes, block, successful event, realm, task and commitment. Reconciliation can fill gaps after an RPC or index delay. A successful broadcast alone leaves the decision pending until the matching chain state is visible.

## Escrow lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN: Fund and seal
    OPEN --> SUBMITTED: Commit work
    OPEN --> REFUNDED: Eligible cancellation or expiry
    SUBMITTED --> HELD: Referral
    SUBMITTED --> PROPOSED: Challenge mode or matching quorum
    SUBMITTED --> SETTLED: Direct approval
    SUBMITTED --> REFUNDED: Direct rejection or eligible expiry
    PROPOSED --> DISPUTED: Losing party challenges
    PROPOSED --> SETTLED: Finalize unchallenged approval
    PROPOSED --> REFUNDED: Finalize unchallenged rejection
    HELD --> HELD: Request or submit an eligible revision
    HELD --> SETTLED: Independent approval
    HELD --> REFUNDED: Independent rejection or eligible expiry
    DISPUTED --> SETTLED: Reviewer or panel approves
    DISPUTED --> REFUNDED: Rejection or eligible expiry
```

The diagram combines the candidate's available paths. Each funding method seals a particular set of rules. The legacy Onyx deployment supports the direct decision and hold paths.

| Candidate entry point | Escrow behavior |
| --- | --- |
| `Seal` | The authorized verifier can issue a direct decision or place a hold. |
| `SealWithChallenge` | A proposal keeps funds locked for 24 hours. The poster can challenge an approval and the worker can challenge a rejection. Anyone may finalize an unchallenged proposal after the cutoff. |
| `SealWithPanel` | On dispute, reviewers have five minutes to commit on the new test build and twelve hours on the deployed V24 realm. Only eligible, matching reveals after that cutoff count toward the sealed majority. |
| `SealWithQuorum` | Three eligible wallets get one vote each. Two or three matching votes, as sealed, start a 6–48 hour challenge period. A timed-out or impossible agreement can be referred for independent review. |
| `SealWorkflow` | Supports open participation, selection, invitation or a fixed team split. Enabling revisions requires human review. A revised submission remains on hold and retains a revision history. |
| `SealProject` | One exact deposit funds two to six individually tracked milestones. In sequential mode, the preceding milestone must reach `SETTLED` before the next accepts work. |

An approval pays the worker or sealed team shares plus a 2% protocol fee rounded down to whole `ugnot`. Rejection, eligible cancellation and eligible expiry return the bounty to the poster. A proposed verdict must be challenged or finalized. The poster cannot reclaim a proposed bounty through the ordinary expiry path. See the [contract reference](SMART_CONTRACTS.md).

## Verification and custody

[Hybrid evaluation](web/lib/server/verification-policy.ts) routes each criterion to its evidence adapter. Unsupported or unconfirmed external evidence remains uncertain. Literal, JSON and CSV checks run locally. Public repository checks and chain queries use bounded adapters. Semantic evaluation sends the rubric and submission text to a configured model, omitting the worker address field. A deterministic-only configuration leaves semantic criteria for review.

The [judgment policy](web/lib/verifier.ts) validates a strict response, checks every criterion index, recomputes approval and requires grounded excerpts for passing semantic claims. Confidence must reach the configured floor, at least 70. A suspected instruction override, refusal, inconclusive result or failed required corroboration goes to review. A provider outage leaves the job pending for bounded retries. The [comparison API](web/app/api/v2/ai/providers/route.ts) is advisory. Repeated deterministic checks count as one evaluation. [Provider behavior](docs/MULTI_PROVIDER_AI.md)

The [single-verifier worker](web/lib/server/verify.ts) uses a durable job and a signer lease per scope. It binds the assessment to the bounty, scope and both evidence hashes, stores it before signing, validates saved retry arguments and checks the current task, authority and deadline again. It records a returned transaction hash before another state lookup. A known broadcast awaiting confirmation is reconciled without signing again. The realm independently rejects repeat decisions.

Quorum tasks use a separate [verifier network](docs/VERIFIER_NETWORK.md). The roster and votes live on-chain. Web job leases coordinate operator work. Each authorized signer submits a report digest. A quorum proposal commits the vote transcript. Independent operators control their own keys and judge configuration.

## Evidence, recovery and extensions

- [Portable archives](web/lib/server/replication.ts) combine manifests with eligible evidence records. Import checks the archive digest and reconciles included evidence against the current task, revision, dispute or quorum commitments before a database transaction. Restored manifests start with database availability. Replication requires a separate public upload and readback check.
- [Proof verification](web/lib/proof.ts) recomputes evidence digests. Live checks add a fresh RPC reference and confirmed receipts. An offline archive alone cannot establish chain inclusion.
- The [TypeScript client](web/lib/agent-sdk.ts) can prepare a submission, delegate `SubmitWork` to a caller-provided wallet and publish matching evidence. The [Python client](sdk/python/rubric_client.py) is read-only. The [native consumer](examples/native-consumer/README.md) queries settlement and submitter attribution directly from the candidate realm.
- [Agent jobs](web/lib/agents/pipeline.ts) have their own work leases, deadlines and execution history. An agent's output requires the appropriate wallet and contract action to affect escrow. Reputation and fraud signals help prioritize review and grant no signing rights.

See [security assumptions](SECURITY.md) for operational limits and [testing](TESTING.md) for reproduction.
