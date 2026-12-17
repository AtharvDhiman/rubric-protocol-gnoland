# Public API and SDK

The active deployment uses Onyx. Public bounty reads require no wallet. Private activity and writes to a wallet profile require an authenticated web session. Evidence publishing checks commitments on-chain. A web session cannot authorize an escrow transfer.

## Mainnet overview

`GET /api/mainnet/overview` serves the [read-only dashboard](https://rubric-protocol-gnoland.vercel.app/mainnet). It accepts no parameters and uses the public `gnoland-1` RPC independently of the Onyx app, database and wallet. It verifies the deployment receipts and reads `config`, `stats` and up to 12 recent `tasks` at `observedHeight`. The pause flag is also available as `paused`. Monetary totals in `stats` are integers in ugnot. The activation storage deposit is a separate string including its denomination.

Concurrent requests share verification and a successful result can be reused for ten seconds per server instance. HTTP 400 rejects parameters, 429 limits frequent refreshes and 503 signals missing, stale or inconsistent data. Treat a failed check as unavailable and discard previous balances.

## Mainnet deployment proof

`GET /api/mainnet/deployment` checks the [pinned package upload](MAINNET_READINESS.md) against the official `gnoland-1` RPC. The endpoint accepts no parameters. It never connects a wallet or changes the active Onyx scope.

The response includes `chain`, `realm`, `observedHeight`, `upload`, `activation`, `callable` and `paused`. While activation is `pending` or `rejected`, `callable` is false and `paused` is null. A `live` response adds `enablement` with the activation transaction hash, block height, index, time, verification flag, storage bytes and deposit in ugnot. The endpoint checks the storage event against both the transaction receipt and block results. Only a callable realm with a valid configuration returns a boolean pause state. HTTP 400 rejects parameters, 429 limits repeated requests and 503 means verification was inconclusive. The CLI uses the same checks.

## Selecting an Onyx realm

Unversioned routes serve the original deployment. The hosted V24 and V25 endpoints each use a fixed Onyx realm and reject unsupported configurations with HTTP 503. No URL parameter selects an RPC or changes the configured realm.

| Original path | V24 | V25 |
| --- | --- | --- |
| /api/circuit | /api/v24/circuit | /api/v25/circuit |
| /api/circuit/health | /api/v24/circuit/health | /api/v25/circuit/health |
| /api/proof | /api/v24/proof | /api/v25/proof |
| /api/v2/{resource} | /api/v24/{resource} | /api/v25/{resource} |

Use V25 for new deposits. GET /api/v25/circuit?funds=1&viewer=<wallet>&funding=1 checks admission for a new escrow. The same check returns HTTP 409 on retired realms. Omit funding=1 for fee checks on existing work. A ready realm can serve existing bounties even when fundingError blocks new deposits. The website preserves /v25/proof as the original panel payout. Use /v25/proof?search= for the live list.

Shared resource names include workflows, quorum, verifiers, agents, agents/jobs, session, activity, teams, passport, podium, proof-badge, recommendations, risk, metrics, runs, ai/providers, evidence/manifests, audit, vision, github/subscriptions and github/events. Public issue import and rubric drafting continue to use their original URLs. Sign in separately for each realm. Production cookies use the suffix `_v24` or `_v25` on the respective versioned routes. Sign-out affects only that realm.

In TypeScript use `new RubricClient(origin, fetch, { version: "V25" })`. In [Python](sdk/python/README.md) use `RubricClient(origin, version="V25")`. Omitting the option preserves the original endpoints. Use `--v25` for the current circuit or `--v24` for older bounties in the agent, discovery and verifier CLIs. The verifier also checks its independently configured network and realm. The flag never enables voting. Public GitHub subscriptions share the repository allowlist. Supported events are issues, pull_request and workflow_run. Subscription owners can pause notifications or select individual event types. Configure a distinct `RUBRIC_GITHUB_WEBHOOK_SECRET_V24` for deliveries to /api/v24/github/events. V25 deliveries use /api/v25/github/events and require `RUBRIC_GITHUB_WEBHOOK_SECRET_V25` distinct from both earlier webhook secrets. Public snapshots and subscription management work independently of webhook configuration.

## Running the Onyx monitor

Authenticated GET /api/circuit/monitor?work=index advances receipt checkpoints without running the verifier. Use the existing scheduler credential only on the server. Hosted Onyx with the original pinned realm enables V24 indexing by default. `RUBRIC_MONITOR_V24` accepts off, index or both. Only both enables scheduled V24 verification retries. The work query can narrow the enabled operations. The production V25 release uses `RUBRIC_MONITOR_V25=both` for indexing and retries. All queues share one verifier and daily provider budget. Jobs and evidence remain separate.

The original response stays at the top level. Secondary runs add a v24 or v25 object for each enabled realm. Look at index.remaining and deferred for each realm. HTTP 503 can indicate a partial failure. Resume from the durable checkpoints after the service recovers. A receipt checkpoint measures indexed blocks. A verifier heartbeat records queue health separately.

The [GitHub recovery workflow](.github/workflows/monitor.yml) schedules receipt checks at minutes 08, 23, 38 and 53 of each hour. Each run allows up to seven index passes within four minutes. It stops once each enabled index is within 50 blocks of its sampled head. The hourly slot at minute 23 and manual runs can each request verification once. The [Vercel schedule](web/vercel.json) also requests a daily monitor cycle. All verification work uses the existing queue leases and shared quota.

Read `health` in `GET /api/circuit?view=monitor` or the matching versioned endpoint such as `GET /api/v25/circuit?view=monitor`. The same fields appear with `view=stats`.

| Field | Interpretation |
| --- | --- |
| `height`, `indexed`, `lagBlocks` | The sampled chain head, last saved receipt checkpoint and their difference. A missing checkpoint uses `indexed=0`. Missing data or a checkpoint ahead of the sampled head yields `lagBlocks=null`. Only zero lag means caught up at that head. |
| `monitor`, `lastRun`, `lastWork` | Heartbeat state and timestamps in Unix milliseconds. Immediate verification can also record a heartbeat. A successful index scan alone leaves the heartbeat unchanged. |
| `scheduledRetries` | `off` for a disabled policy, `unavailable` when prerequisites cannot be confirmed, or `configured` when the policy, scheduler credential, signer, fee reserve and monitor sources allow retries. Actual runs still depend on scheduler delivery, due work and any required model quota. |
| `jobs` | Counts by queue state. Active jobs include queued, running and retry entries. A retry time indicates the earliest next attempt. |

## Searching proofs

Use the search parameter on /proof or /v24/proof to share a filtered view. Bounty titles, IDs, wallets and transaction hashes are supported. At the API, use q for IDs, addresses or hashes. For a case-insensitive title match use title instead, with at most 120 characters. This searches the rubric that matches the indexed bounty commitment. The cursor is scoped to the current results.

## Original endpoints

| Request | Result |
| --- | --- |
| `GET /api/circuit` | Bounty marketplace, network and availability |
| `GET /api/circuit?id=<id>` | Direct realm state and checked evidence for one bounty |
| `GET /api/circuit?view=stats` | Realm totals and application availability |
| `GET /api/circuit/health` | Public configuration and service readiness |
| `GET /api/proof?id=<id>` | Portable proof bundle |
| `GET /api/proof?id=<id>&verify=1` | Fresh chain reference with height, state and confirmed receipts for independent bundle comparison |
| `GET /api/proof?q=<wallet>` | Indexed wallet activity and qualifying bounty records |
| `GET /api/proof?q=<hash>` | Indexed transaction and commitment matches |
| `POST /api/circuit` | JSON evidence publication or an authenticated operator action |

For V24 reviewer bounties, `GET /api/v24/proof?id=<id>` includes `panel` with quorum, member wallets, participation flags, `commitUntil` and `revealUntil`. Both deadlines and `observedAt` use Unix seconds. The latter samples chain time and may include a fractional second. Receipt times use milliseconds. A local countdown estimates the boundary. Refresh the snapshot before acting.

The Onyx V25 realm exposes `config.panelCommitSeconds` before funding and `panel.commitSeconds` on each panel. A value of 300 gives reviewers five minutes from the successful `OpenDispute` block. Older contracts omit these fields and use 43,200 seconds. The original Onyx and V24 realms always use that longer interval. A commit must land strictly before `commitUntil`. A reveal may land at or after `commitUntil` and strictly before `revealUntil`. Each validator evaluates the signed call using chain time.

Each `CommitPanelVote` receipt carries the committing wallet and a hash. A `RevealPanelVote` receipt carries the revealed evidence digest. Submit only the public transaction hash with `{"action":"receipt","id":"<id>","tx":"<hash>"}` to `POST /api/v24/circuit` to recover a missing event. The server checks the successful transaction, realm, member and bounty against Onyx. It also looks for missing reveals in the settlement block and up to eight prior blocks. Earlier history can be recovered by hash or by the indexer.

The `verify=1` response independently reads the panel and rechecks transaction events. The deciding reveal and `RecordVerdict` share one hash. Keep both events. A panel settlement on the pinned Onyx V24 realm requires matching escrow transfers. Imported proofs retain their recorded time and need a fresh reference to establish current status.

Marketplace filters include `q` for title or ID, `minimum` for minimum reward in GNOT, `due` for an inclusive UTC date in `YYYY-MM-DD`, and `sort=reward` or `sort=deadline`. Use `page` for sorted queries and the returned cursor for default ordering. Search and wallet results reflect the indexed scope. Read the exact bounty endpoint for confirmed state. The fresh proof endpoint returns an error if the required services are unavailable. A confirmed chain match still requires the verifier to check the returned state and evidence against the bundle.

### Independent verifier endpoints

| Request | Behavior |
| --- | --- |
| `GET /api/v2/quorum` | Chain and realm capability. `version: null` indicates no enabled quorum on the configured realm. |
| `GET /api/v2/quorum?id=<bounty>` | Sealed roster, threshold, recorded votes, deadlines and available committed reports. |
| `GET /api/v2/quorum?wallet=<address>` | Verifier registry status, vote totals, decisive votes and last activity. |
| `GET /api/v2/quorum?wallet=<address>&jobs=1` | Indexed uncast assignments. Use `cursor=<nextCursor>` to continue through the bounded result pages. Each returned task is checked against current realm state. |
| `POST /api/v2/quorum` | Publish `{ "assessment": {...}, "tx": "<optional-confirmed-transaction-hash>" }` once the matching wallet vote appears. No server signer is called. The chain commitment authenticates the report. |

POST requests require same-site JSON and a valid report body of at most 24,000 bytes. A commitment or actor mismatch returns 409, invalid data returns 400 and throttling returns 429. The optional transaction hash is a receipt indexing hint. A response with `receiptIndexed: false` still confirms that the matching report was stored.

Operators can prepare a report with `npx tsx scripts/prepare-verifier-vote.ts <app-origin> <bounty-id> <verifier-wallet> <new-report.json>` from `web`. Configure the same chain and realm as the application. The command prints the unsigned `CastVerifierVote` arguments. Sign in the [Workflow tools](https://rubric-protocol-gnoland.vercel.app/workflows) on a compatible realm.

The source [TypeScript SDK](web/lib/agent-sdk.ts) is reusable within the project:

```ts
const client = new RubricClient("https://rubric-protocol-gnoland.vercel.app");
const { tasks } = await client.listBounties({ status: "OPEN", minimum: 0.1 });
const id = "c9290d29d5304349a18bd709e74a9262";
const { bundle } = await client.proof(id);
const result = await client.verifyProof(bundle);
```

Use `getBounty`, `getProtocolStats`, `getSettlementStatus` and `getReputation` for read integrations. Reputation returns the wallet's earnings in the `gnot` field in micro-GNOT, the realm's integer accounting unit. `prepareAgentSubmission` derives the canonical work hash locally. `submit` requires a caller-supplied testnet wallet adapter. `publish` can be retried safely after confirmation. The SDK source is included in the repository.

See the [endpoint and operator reference](API_DOCUMENTATION.md) for existing payloads and worker recovery.


## V2 Upgrade Endpoints (Phases 4–17)

All new endpoints enforce strict Zod validation, bounded request sizes, rate limiting (`throttle`), same-origin/session CSRF checks on state-changing mutations (`sessionMutationError`), and scope isolation (`scope()`).

| Endpoint | Methods | Purpose |
| --- | --- | --- |
| `/api/v2/verifiers` | `GET`, `POST` | Independent verifier registration, availability heartbeat, job claiming, lease timeout recovery, interested-party guards, and unsigned `CastVerifierVote` preparation. |
| `/api/v2/ai/providers` | `GET`, `POST` | Multi-provider AI adapter health, circuit breaker states, latency telemetry, and consent-gated model comparison reports (`gemini`, `anthropic`, `ollama`, `openai-compatible`, `deterministic`). |
| `/api/v2/risk` | `GET` | Wallet interaction graph (`funding`, `submission`, `payment`, `review`, `verification`, `team`), circular flow detection, HHI concentration, and explainable advisory MAD/IQR/Jaccard anomalies. |
| `/api/v2/github/subscriptions` | `GET`, `POST` | Public repository subscription management, live issue/PR/workflow snapshots, evidence digest refresh, integration health, and private-repo external blocker status. |
| `/api/v2/agents/jobs` | `GET`, `POST` | Capability-matched open bounties, idempotent job queueing, atomic lease claim/recovery, bounded 4-stage pipeline execution, and real execution analytics. |
| `/api/v2/evidence/manifests` | `GET`, `POST` | Version 2 evidence manifest persistence, availability indicators, canonical SHA-256 portable archive export/import, and public-only external Kubo/IPFS replication. |
| `/api/v2/vision` | `POST` | Signed-in wallet + explicit consent-gated Gemini Vision advisory image analysis (1 MB PNG/JPEG header verified). |
| `/api/v2/metrics` | `GET` | 5-pillar analytics (`protocol`, `ai`, `agents`, `risk`, `infrastructure`) supporting `days` (`1|7|30|90`) and `category` filters. |
| `/api/v2/podium` | `GET` | Transparent `reputation-v2` leaderboard weighted by counterparty diversity rather than raw GNOT volume. |
| `/api/v2/passport` | `GET` | Wallet-level `reputation-v2` breakdowns, category experience, dispute outcomes, and reviewer reliability (objective stability vs subjective agreement). |
