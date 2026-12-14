# Rubric production audit

This page records the original engineering audit. The active Onyx status and subsequent release verification are recorded in [HACKATHON_EXECUTION_STATUS.md](HACKATHON_EXECUTION_STATUS.md) and [TESTING.md](TESTING.md).

Baseline commit `bf8cc8a`. The workspace was clean before changes. The original CoinGecko repository is a read-only source reference and push to its remote is disabled.

## Baseline observations

- Production Chrome opened the homepage, grid, My Work, Telemetry, Monitor, Create and guided demo without page or HTTP errors. Each live circuit view reported pending approval. Transaction controls require a callable realm.
- The official Onyx RPC and the configured Cumulo RPC both reported `onyx-1` and the same inert package at height 1,808,246. The original upload is at block 1,801,428. Vercel health reported connected Postgres and configured Gemini and signer. Package activation is an external governance decision.
- The existing local validator and Next.js app returned readable realm state. The dependency audit reported zero findings at the baseline lockfile.
- This is a focused engineering audit of the tracked source, local fixtures, and deployed testnet surfaces. See [TEST_REPORT.md](TEST_REPORT.md) for executed verification and [SECURITY.md](SECURITY.md) for protocol trust assumptions.

## Findings

| ID | Severity | Location | Reproduction and root cause | Disposition |
|---|---|---|---|---|
| R01 | High | `chain.ts`, circuit API | A node outage causes all reads to fail. Receipt lookups bypass the chain check used by other reads. Metadata assumes a pending field that Onyx omits for callable and absent packages. | Validate trusted RPCs and distinguish package states. |
| R02 | High | `monitor.ts`, `verify.ts`, `storage.ts` | Stop the function after publishing a submission. Recovery sees at most one due item per day. There is no durable job ownership, retry budget or dead-letter state. | Persist queue state and recover through an authenticated worker. |
| R03 | High | `proofcircuit.gno` | A verifier who is a party to a task can place it on hold. Role checks prevent the same party from settling it. | Reject conflicts on holds in the candidate realm. Preserve the deployed package and document migration. |
| R04 | Medium | `receipts.ts`, `dashboard.ts` | The daily public block scanner can process 12 blocks. The dashboard fetches every task before filtering. Cost grows with the full chain history. | Independent indexing, bounded reads and server-side pagination. |
| R05 | Medium | `Circuit.tsx`, `adena.ts` | Reload during confirmation and the in-memory recovery object is lost. Status is inferred from the mutation response. | Preserve recovery information and reconcile confirmed receipts. |
| R06 | High | `verifier.ts` | Existing per-clause findings do not tie model evidence to exact submitted text. A single global verdict confidence can conceal a weak criterion. | Validate attributed evidence, expose criterion metadata and escalate disagreement. |
| R07 | Medium | `/circuit` | Public verification requires app access and there is no independent export validator. Missing evidence looks similar to verification failure. | Add portable proof and explicit verification states. |
| R08 | Medium | `storage.ts`, API routes | Persistent Postgres is connected, but reads and evidence lookups scale with the full task list. | Add indexed projections, migrations and storage tests. |
| R09 | Medium | Public API and links | Oversized bodies are bounded, but anonymous repeat polling and evidence writes are not throttled. Public claims about linked artifacts cannot be confirmed. | Bound requests and restrict any integration fetch to an allowlisted provider. |
| R10 | Medium | Test and release pipeline | Unit and local integration suites exist. There is no checked-in browser/accessibility check, Gno suite, public export test, or performance report. | Expand tests and record actual results. |
| R11 | Low | Operator documentation | README lacks separate architecture, security, API, deployment and hackathon guides. | Document deploy and verification evidence, including limitations. |
| R12 | Medium | `RaceGuide.tsx` | Change pages with the racing guide in view on Firefox. A pending animation frame can outlive React's element refs and throw. | Cancel animation and observer work on teardown. Skip frames after detachment. |
| R13 | Medium | `circuit.ts` | Browse the CSP-enabled site in Firefox. Zod tests dynamic code generation and the browser reports violations before Zod falls back. | Select Zod's interpreter in the browser and keep the policy enforced. |

R01 and R02 are implemented and exercised with wrong-chain failover, durable queue claims, retries and concurrent ownership checks. R03 is fixed and tested in the next realm candidate. Its deployment needs a separate migration decision. R04–R09 are implemented and covered by local integration, database, proof and request-policy tests. R10 and R11 are covered by the test and documentation package. R12 reproduced on Firefox before the fix and passed the subsequent navigation test. Public Onyx calls, Adena settlements and the live production index remain gated by package approval.

## Governance status

Onyx package upload and activation are separate. An authorized package approver must enable this exact parked package. Follow the official [Gno network documentation](https://docs.gno.land/resources/gnoland-networks/) and the [Onyx package status page](https://gpas.onyx.testnets.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit). The site must keep write actions unavailable while the package remains inert.
