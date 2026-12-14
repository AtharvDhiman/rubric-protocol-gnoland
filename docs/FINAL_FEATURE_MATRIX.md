# Final software feature matrix

| Feature | Integrated implementation | Evidence and remaining limits |
| --- | --- | --- |
| Multi-agent AI | Requirement, evidence, technical, security and critic findings in the verifier and Pit Wall | Deterministic roles and optional Gemini. No claim of independent model providers. |
| Circuit Builder | Editable, reorderable criteria, contradiction and quality checks, optional draft notes, device history and Gemini suggestions | Only the selected mandatory criteria are sealed. Draft weights stay advisory. |
| Race Engineer | Sealed-rubric matching, browser versions, local file checks, export and consent-based semantic review | AI is rate limited. Advisory review cannot settle escrow. |
| Evidence Lab | CSV, JSON, XLSX, PDF, PNG/JPEG, notebooks; manifest hashing; isolated HTTPS CLI and native Windows image OCR | OCR uses installed Windows recognition languages. Hosted vision, live DOM execution and arbitrary server fetching are outside the supported modes. |
| Agent Garage | Wallet-owned profiles, skill and availability discovery, standings and public proofs, JSON/CSV/document workers | Reference workers produce unsigned calls. Each signer approves the actual transaction. |
| Milestones | Candidate atomic funding and sequential enforcement, application and native read views | Local Gno candidate. Standard Onyx escrow remains available. |
| Reviewer consensus | Candidate fixed majority, protected commit/reveal, ballot backup, Stewards Room | Local realm coverage. Use separate reviewer wallets on a compatible realm. |
| Native Gno SDK | Read APIs and an importing native consumer example, with TS and Python clients | Native consumer was deployed and queried on the local validator. |
| Gno evidence | Live package, transaction event and field checks, bounded state, source digest and signed deployment upload | Exact chain path and RPC evidence. |
| Fraud observations | Text integrity, matching public digests and frequent collaborations in guarded findings | Advisory indicators. Collaboration counts do not establish collusion. |
| Portable certificates | Proof JSON, live references, QR, PDF print and badge | Archived data requires independent verification for current chain provenance. |
| Passport and Podium | Wallet activity, category history, verifiable team payouts, standings with coverage and filtered categories | Index coverage drives completeness. Wallet records do not establish real-world identity. |
| GitHub | Public issue import, PR proof, CI, pinned files, releases and artifact metadata; signed webhook receiver | Production subscription is configured for the public Rubric repository. Artifact checks inspect GitHub metadata. |
| Worker assignment | Open, selection and invitation; expiring reservations and wallet acceptance | Local versioned realm with exclusive enforcement. |
| Revisions | Fixed revision reason, deadline and maximum attempts; immutable prior commitments and replay | Local versioned realm. Independent human decision is required for revision-enabled escrow. |
| Evidence recovery | Hash-checked proof bundle recovery, workflow text republication and issuer-side local draft recovery | No external evidence replication service is configured. |
| Recommendations | Indexed open bounty ranking, category filters and authenticated preferences and qualifying skills | Bounded indexed candidate pool. No external personal data or paid ranking service. |
| Team work | Authenticated team rosters, invitations, exact immutable Gno shares and signed participant consent | A separate local Gno committee verifies Rubric contributions by majority. Team bounty evidence is committed by the lead after all contributors consent. |
| Notifications | Scoped delivery, wallet preferences, duplicate prevention, read markers and paging. Candidate notices cover reservations, revisions, team consent and panel stages. | Runs on request while the page is visible over a bounded candidate pool. No external push delivery. |
| Advanced telemetry | Indexed chain metrics, health, queue and aggregate historical verifier timing and outcomes | Historical v2.1 data starts when the new verifier runs. |
| Race Replay | Readable timeline from chain receipts, revised commitments and signed review activity | Missing receipt indexes are disclosed through fresh proof verification. |
| Developer Hub | API routes, SDK sources, reference workers and signed GitHub delivery lookup | The public reader runs on the configured realm. |
| Database and wallet auth | SQLite and Postgres schemas, signed challenges, secure sessions and session-scoped APIs | Neon backup tested in an isolated local database. |
| Frontend and APIs | Racing-themed pages integrated with live data and dynamic contract capability detection | Legacy Onyx continues to expose normal escrow flows. |


## V2 Engineering Completion Extensions (Phases 3–27)

| Capability | Status | Verification Scope | Notes |
| --- | --- | --- | --- |
| Multi-provider AI (`gemini`, `anthropic`, `ollama`, `openai-compatible`, `deterministic`) | Locally verified | `orchestrator.test.ts` + Pit Wall comparison UI + circuit breakers + LRU cache | External providers require keys/consent; Ollama optional local daemon. |
| Independent Verifier Network & Control Center | Locally verified | `/verifiers`, `/api/v2/verifiers`, `verifier-runner.ts`, Postgres/SQLite job leases | Public Onyx V24 quorum awaits V24 realm broadcast/activation. |
| Wallet Relationship Graph & Fraud Engine | Locally verified | `/safety-car`, `/api/v2/risk`, `fraud-and-reputation.test.ts`, synthetic IF script | Advisory only; no ONNX fraud model deployed due to insufficient labeled corpus. |
| Universal Evidence Manifest v2 (CSV, XLSX, JSON, PDF, Notebook, PNG/JPEG) | Locally & browser tested | `/evidence`, `evidence-and-agents.test.ts`, Playwright `test-artifact-browser.mts` | Macros/external workbook links ignored; notebooks never execute code. |
| Cross-Platform Browser OCR & Consent Gemini Vision | Locally verified in Chromium | `tesseract.js@7.0.0` Web Worker (`/evidence`) + `/api/v2/vision` (`1 MB` / `16 MP` bounded) | OCR stays local offline; vision gated on consent & quota. |
| Safe Website, REST API & Isolated Browser Runners | Publicly & locally tested | `inspect-remote-evidence.mts`, `inspect-browser-evidence.mts`, `remote-guard.ts` | Executed locally with SSRF IPv4/IPv6 + DNS checks & ephemeral Chromium profile. |
| GitHub Repository Subscriptions & Evidence Refresh | Locally verified; private externally blocked | `/api/v2/github/subscriptions`, `GitHubActivity.tsx`, `webhooks` HMAC tests | Private repository access requires authorized GitHub App credentials. |
| Autonomous Agent Scheduler & Bounded Pipeline | Locally verified | `/garage`, `/api/v2/agents/jobs`, `pipeline.ts`, `run-agent-pipeline.ts` | Always emits unsigned `SubmitWork`; zero shell execution or LLM custody. |
| Evidence Availability & Kubo/IPFS Replication | Locally verified | `/api/v2/evidence/manifests`, `replication.ts`, `verify-recovery.ts` | External replication strictly public-only and disabled when IPFS node unset. |
| Transparent Reputation v2 & Reviewer Reliability | Locally verified | `reputation.ts`, `passport/[wallet]`, `/podium`, `fraud-and-reputation.test.ts` | Low-sample shrinkage keeps new wallets neutral (`50`); ignores volume alone. |
| 5-Pillar Circuit Telemetry & Health | Locally verified | `/telemetry`, `/api/v2/metrics`, `ProtocolHealthIndicators` | Measures live DB/RPC latencies and indexed totals with zero synthetic inflation. |
| TypeScript & Python SDKs + Native Gno Consumer | Locally verified | `agent-sdk.ts`, `sdk/python/test_rubric_client.py`, `scripts/test-native-consumer.sh` | Includes DAO, developer bounty, agent attestation, and reward eligibility. |
| Disaster Recovery & Performance Benchmarks | Locally verified | `verify-recovery.ts`, `bench-performance.ts`, isolated `pg_dump` restore | Rehearsed strictly on isolated environments (`₹0` spend). |
