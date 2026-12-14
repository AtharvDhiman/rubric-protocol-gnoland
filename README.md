# Rubric / Proof Circuit

Rubric seals the acceptance criteria for a bounty and locks its GNOT in a Gno.land realm. A worker commits the submission. The verifier returns a ruling for every clause. Approval pays the worker after a 2% fee. Rejection returns the full bounty to the poster. Open tasks can be reclaimed after the deadline. Submitted or held tasks have seven more days for a ruling.

The app displays the rubric, work, review reason and verdict only after their canonical hashes match the realm. Low-confidence or inconsistent output goes to independent review. Provider outages leave escrow awaiting a decision, with a retry delay. An authorized reviewer can sign a hold and rule on every clause using Adena.

Funded work can stall when the parties disagree about the criteria or who controls payment. Gno.land puts the escrow and state transitions in a public realm. Its native Gnoweb interface can display the commitments and balances directly from the chain. Next.js and Vercel provide the web app, Neon stores public evidence and the job queue, and Gemini handles criteria that require judgment.

```mermaid
flowchart LR
  Adena -->|Signed calls| Gno[Gno.land escrow realm]
  App[Next.js on Vercel] -->|Chain and receipt reads| Gno
  App --> DB[(Neon evidence and queue)]
  App --> Checks[Deterministic checks and Gemini]
  App --> Proof[Public proof and export]
```

## Release state · 14 December 2026

A client could change an editable brief after delivery. Rubric binds the criteria, escrow and decision together in Gno. Other realms can query the result. Editing a database row cannot create a matching blockchain receipt.

[Live website](https://rubric-protocol-gnoland.vercel.app/) · [Interactive simulation](https://rubric-protocol-gnoland.vercel.app/demo) · [Historical payout](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262)

The hosted payout uses the original Onyx package. Versioned workflows, verifier voting, panels, native delivery checks and milestone escrow require the newer realm. The public v24 upload and mainnet deployment remain outstanding. Review the [audit](docs/FINAL_AUDIT_REPORT.md), [test results](TEST_REPORT.md), [release gates](docs/FINAL_RELEASE_CHECKLIST.md) and [mainnet checklist](MAINNET_READINESS.md).

| Directory | Purpose |
| --- | --- |
| `realm/` and `examples/native-consumer/` | Gno contract, financial invariants and cross-realm tests |
| `web/app/` and `web/components/` | Next.js, React screens and API routes |
| `web/lib/` and `web/scripts/` | Verification, Adena, storage, TypeScript SDK, tests and workers |
| `sdk/python/` and `examples/` | Python client and proof verification |
| `scripts/` and `.github/workflows/` | Deployment, validator and CI |
| `docs/` and `submission/` | Technical guides, evidence and submission drafts |

## Engineering guides

[Implementation status](IMPLEMENTATION_STATUS.md) · [Architecture](ARCHITECTURE.md) · [Smart contracts](SMART_CONTRACTS.md) · [Security](SECURITY.md) · [API and SDK](API.md) · [Deployment and backups](DEPLOYMENT.md) · [Testing and receipts](TESTING.md) · [Hackathon](HACKATHON.md) · [Demo script](DEMO_SCRIPT.md) · [Roadmap](ROADMAP.md)

[Production app](https://rubric-protocol-gnoland.vercel.app/) · [Guided demo](https://rubric-protocol-gnoland.vercel.app/demo) · [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof)

[Hackathon submission packet](submission/DORAHACKS_SUBMISSION.md) · [Captioned walkthrough](submission/demo-video.mp4) · [Execution status](HACKATHON_EXECUTION_STATUS.md)

Use **Verify Proof** to recheck the current task and successful transaction receipts against trusted RPC reads. Download a bundle to rehash its criteria, submission and verdict offline with `npm run verify:proof -- path/to/proof.json` from `web`. The explorer also checks signatures on hold notes and public review requests. Proof verification establishes integrity and settlement. It relies on the chain RPC and authorized decision makers. The [local settlement example](docs/local-proof-example.json) came from a completed payout on the development validator. Select **Load a local validator example** in [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof) to verify a separate [signed refund proof](web/public/examples/local-review-proof.json).

## Screenshots

![Proof Circuit homepage](docs/screenshots/homepage.png)

![Public proof from the local development validator](docs/screenshots/local-proof.png)

## Run the web app

Requires Node.js 22.19 or later and a writable disk for SQLite. The verifier also needs the Gno v1.8.1 CLI and a funded testnet key in an encrypted `gnokey` key store. The development app uses local SQLite. The production Vercel app uses durable Neon Postgres.

```sh
cd web
npm ci
test -e .env.local || cp .env.example .env.local
# Choose the exact Onyx realm below for connected reads.
npm run dev
```

Visit `http://localhost:3000`. Configure Adena for the same chain ID and RPC as the app, and get free test GNOT from the faucet. The circuit displays an unavailable state until it can read a realm. [Adena](https://adena.app/) · [Gno.land faucet](https://faucet.gno.land/) · [Gno network documentation](https://docs.gno.land/resources/gnoland-networks/)

For the automatic verifier, configure a Gemini free-tier key, a funded verifier key, and a random operator token. Set the realm's verifier address using the admin's `SetOperators` action and optionally authorize independent reviewers with `SetReviewer`. Keep the admin separate from the runtime verifier. Run `npm run monitor -- --watch` beside the web process to pick up confirmed submissions and retry recoverable failures. The local monitor uses the same operator token as the web process. Production uses a durable queue, authenticated recovery runs, and a dedicated funded Onyx signer. The server signs only against the verifier address reported by the configured realm. Gemini receives public rubric and submission text. Deterministic checks handle sealed literals and supported public GitHub facts. The model receives no external browsing or transaction authority. Policy `rubric-hybrid-v2.2` binds retries to chain, realm, bounty and evidence. Pit Wall comparisons are advisory. Decisive votes require confidence of at least 70. Review [the trust model](SECURITY.md) before using the system. Never publish secrets in evidence.

On Windows with WSL, set `RUBRIC_GNOKEY_WSL=1` and set `RUBRIC_GNOKEY_BIN` and `RUBRIC_GNOKEY_HOME` to their Linux paths. Back up the evidence database with SQLite's backup mechanism. The chain holds digests and escrow state. Evidence text is stored by the web instance.

## Drive and inspect the circuit

Use the sector navigation to explore the bounty lifecycle. The guided demo at `/demo` simulates funding, checking text, manual review, payout and refund locally.

New rubrics include the category in a version 2 commitment. Older tasks retain their version 1 digest and appear under Uncategorized. My Work filters the full grid before pagination and includes signed activity from the receipt index. Telemetry reports realm totals, signer configuration, gas reserves and daily request usage. The monitor screen shows queue entries, retry timing, the last heartbeat and block coverage.

The monitor reads successful realm events from blocks and hashes the transaction bytes. On a fresh database it starts at block 1 for dev or the latest 21 blocks on other networks. Set `RUBRIC_FIRST_BLOCK` to the realm deployment height before starting it for full history. Transaction details link to the configured node. The wallet preflight budgets 12 million gas at the current chain rate with a 0.02 GNOT reserve floor and a 5 GNOT storage cap. Adena displays the final fees.

The first hold is a realm transaction. While held, authorized independent reviewers can sign public notes using [Adena SignArbitrary](https://docs.adena.app/integrations/transactions/sign-arbitrary-data). The poster and worker can sign a dispute during the same review window. Pin `RUBRIC_ORIGIN` to the exact public origin. Signed notes and disputes use unique nonces and the configured evidence database. The existing chain deadline and settlement authority apply.

## Onyx testnet

The Onyx realm is active. The prior run records separate wallets, a Gemini verdict and a confirmed payout from 0.1 testnet GNOT escrow at block **1,845,283**. The new challenge window, cancellation and expanded native interface are tested in the next realm candidate. Mainnet preflight is ready and funding is pending. [Active realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) · [Onyx upload receipt](https://gno.rpc.testnet.cumulo.me/tx?hash=0x8746ED4139B7348681F0C3D37069A46CEEE0A50168E78CFECE5A88BB2BFF41D1) · [Public payout proof](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262)

```dotenv
RUBRIC_CHAIN_ID=onyx-1
RUBRIC_FIRST_BLOCK=1801428
RUBRIC_RPC=https://rpc.onyx.testnets.gno.land
RUBRIC_REALM=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
RUBRIC_EXPLORER=https://onyx.testnets.gno.land
```

Start with [read-only Onyx preflight](DEPLOYMENT.md#onyx-approval). Both public networks default to check mode and public packages bootstrap paused. To use a local validator, use chain ID `dev` and its local RPC. The script inserts the wallet address in the realm path and bootstrap admin. The address in the source realm is Gno's known development fixture.

For the hackathon's mainnet deployment, use the [mainnet preflight, simulation and approval checklist](DEPLOYMENT.md#mainnet-deployment-checklist).

## Verification

```sh
cd web
npm run lint
npm run typecheck
npm test
npm run build
```

For provider tests, export `RUN_JUDGE_TESTS=1` and a free-tier Gemini key, then run `npm run test:live`. For escrow integration, deploy the realm to a funded local Gno validator, configure the app with the local admin fixture key, and run `npm run test:e2e` with the same key settings and operator token. The integration script refuses public networks.

Proof Circuit was adapted from the supplied HTML sketch and the pacing of the Superteam winter challenge reference. Racing photography was generated for this project. Protocol source was adapted from the original Rubric repository. [Source lineage](https://github.com/AtharvDhiman/rubric-protocol-coingecko/tree/2c1116e) · [Winter Challenge](https://vn.superteam.fun/winter-challenge/)

## Rubric Protocol 2.0

[Circuit Workbench](https://rubric-protocol-gnoland.vercel.app/workbench) prepares editable acceptance criteria and privately audits worker drafts. [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof) shows the receipt timeline, chain verification and public wallet profiles.

[V2 architecture](docs/V2_ARCHITECTURE.md) · [Evidence adapters](docs/EVIDENCE_ENGINE.md) · [Native integration](docs/GNO_SDK.md) · [Feature matrix](docs/HACKATHON_FEATURE_MATRIX.md) · [Development report](RUBRIC_V2_FINAL_REPORT.md)

### Independent verifier release

The candidate realm supports three sealed verifier wallets and a 2-of-3 or 3-of-3 voting threshold. Verifiers discover their jobs in Developer Hub, prepare a report and sign the resulting vote with their own wallet. A matching verdict starts a challenge window. Split votes or a voting timeout route the bounty to independent review.

Run the signed validator suite from the repository root after building `web` and installing Gno v1.8.1. Set `GNOROOT` to the matching source tree and put `gno`, `gnokey` and `gnoland` on `PATH`. The suite creates its own local wallets, validator and SQLite database.

```sh
bash scripts/test-quorum-stack.sh
```

[Development report](DEVELOPMENT_REPORT.md) · [Public API](API.md) · [Testnet deployment](TESTNET_DEPLOYMENT.md) · [Technical demo](HACKATHON_DEMO.md)


## V2 Engineering Completion Documentation & Architecture Guides

- [Multi-Provider AI Architecture](docs/MULTI_PROVIDER_AI.md) · [Optional Local Model Integration](docs/LOCAL_MODEL_INTEGRATION.md)
- [Independent Verifier Quorum Network](docs/VERIFIER_NETWORK.md) · [Autonomous Agent Automation](docs/AGENT_AUTOMATION.md)
- [Wallet Relationship Graph Analysis](docs/WALLET_GRAPH_ANALYSIS.md) · [Advanced Risk Engine](docs/ADVANCED_RISK_ENGINE.md)
- [Evidence Availability & Replication](docs/EVIDENCE_AVAILABILITY.md) · [Remote Verification Security](docs/REMOTE_VERIFICATION_SECURITY.md)
- [Operator Disaster Recovery Runbook](docs/DISASTER_RECOVERY.md) · [Performance & Resource Benchmarks](docs/PERFORMANCE_BENCHMARKS.md)
- [Final Engineering Tracker](FINAL_ENGINEERING_TRACKER.md) · [Final Engineering Report](FINAL_ENGINEERING_REPORT.md)
