# RUBRIC PROTOCOL — FINAL ENGINEERING REPORT

> Historical snapshot. See [current validation](TEST_REPORT.md) and [deployment procedure](DEPLOYMENT.md) for the current measurements, flags and authorization gates. Public uploads now default to read-only checks and start paused.

## 1. Initial Repository Baseline
- **Repository**: `https://github.com/AtharvDhiman/rubric-protocol-gnoland` (audited starting commit `5f3cb99d3b8c39c2a77644fdf8175c41696b64c5`)
- **Production URL**: `https://rubric-protocol-gnoland.vercel.app/`
- **Legacy Active Onyx Realm**: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit` (historical payout `c9290d29d5304349a18bd709e74a9262` intact at HTTP 200)
- **Candidate Namespace (`onyx-1`)**: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v24` (preflight confirmed `status: "absent"`, deployer balance `27.1043 test GNOT`)
- **Initial Verified Test Baseline**: 12 Gno contract tests, 172 TypeScript Vitest tests (7 live Gemini tests skipped), 4 Python SDK tests, 31 PostgreSQL tests.

## 2. Completed Features (Phases 3–27)
1. **Verifier Network & Control Center (`/verifiers`, `/api/v2/verifiers`, `web/scripts/verifier-runner.ts`)**: Verifier profile registration, capabilities, heartbeats, atomic UUID job claims (`180s` lease), stale timeout recovery, interested-party conflict blocking, and standalone per-verifier CLI runner supporting `deterministic`, `gemini`, `ollama`, and `openai-compatible`.
2. **Multi-Provider AI Architecture (`web/lib/ai/*`, `/api/v2/ai/providers`, Pit Wall Comparison UI)**: Pluggable adapters (`gemini`, `anthropic`, `ollama`, `openai-compatible`, `deterministic`), `ProviderCircuitBreaker`, `MemoryRequestCache` + `ai_cache`, 6 specialized agents (`Requirement`, `Security`, `Technical`, `Evidence`, `Critic`, `Policy`), disagreement escalation to `needs_manual_review`, and explicit separation between `independent-providers` and `same-provider-corroboration`.
3. **Fraud & Collusion Analysis Engine (`web/lib/fraud/*`, `/api/v2/risk`)**: Bounded interaction graph (`creator`, `worker`, `reviewer`, `verifier`, `agent` nodes; `funding`, `submission`, `payment`, `review`, `verification`, `team` edges), connected components, communities, 2..4-hop cycle detection, HHI concentration, reciprocity, 3-shingle Jaccard (`>= 0.80`) near-duplicate checks, MAD/IQR/robust z-score statistical outlier checks, and incomplete index coverage notices. All findings are strictly advisory.
4. **Interactive Safety Car Wallet Graph (`/safety-car`, `web/components/SafetyCarGraph.tsx`)**: Zoomable/pannable SVG relationship graph, node and edge inspection drawers, wallet/date/edge-type filtering, cycle node highlighting, and accessible tabular fallback.
5. **Universal Evidence Manifest v2 & Adapters (`web/lib/artifact-data.ts`, `pdf-artifact.ts`, `workbook-artifact.ts`, `v2-evidence.ts`)**: Version 2 manifest schema across CSV, XLSX (ignores macros & external workbook links; inspects cached formula values), JSON (nested schema & type rules), PDF (multi-term checks + scanned-document density detection), Notebooks (kernel/reproducibility metadata, zero code execution), and images.
6. **Cross-Platform Browser OCR & Consent Gemini Vision (`/evidence`, `web/lib/ocr-browser.ts`, `/api/v2/vision`)**: Offline `tesseract.js@7.0.0` Web Worker OCR (`1 MB` / `16 MP` / `4096px` bounds, progress bar, abort controller) paired with optional wallet-signed, consent-gated Gemini Vision separated strictly from OCR text and structural verification.
7. **Safe Website, REST API & Isolated Browser Runners (`web/lib/server/remote-guard.ts`, `web/scripts/inspect-remote-evidence.mts`, `web/scripts/inspect-browser-evidence.mts`)**: Public-DNS pre-check blocking loopback, RFC1918, CGNAT, cloud metadata (`169.254.169.254`), private IPv6 (`::1`, `::ffff:*`, `fc00::/7`, `fe80::/10`), redirects, and credentialed URLs; isolated ephemeral Chromium verification checking HTTP status, console errors, responsive overflow, visible text, CSS selectors, and WCAG A/AA (`axe-core`).
8. **Advanced GitHub Integration (`/api/v2/github/subscriptions`, `/api/v2/github/events`, `GitHubActivity.tsx`)**: Public repository subscription management, live issue/PR/workflow snapshots, evidence refresh digests, delivery notifications, and explicit fail-closed `externally_blocked` status for unconfigured private GitHub App access.
9. **Autonomous Agent Automation (`/garage`, `web/lib/agents/pipeline.ts`, `/api/v2/agents/jobs`, `web/scripts/run-agent-pipeline.ts`)**: 6 bounded reference agents (`data-analysis`, `csv-validation`, `json-schema`, `documentation`, `public-github`, `gno-evidence`), 4-stage pipeline returning unsigned `SubmitWork` tx parameters (`walletApprovalRequired: true`), idempotent job scheduling, atomic DB leases, stale worker recovery, and `AgentTimelineViz`.
10. **Evidence Availability & Replication (`web/lib/server/replication.ts`, `/api/v2/evidence/manifests`)**: Canonical SHA-256 `archiveDigest` portable export/import restoration and optional public-only `IpfsStorageAdapter` (`RUBRIC_IPFS_API_URL`) refusing private/restricted data (`HTTP 403`).
11. **Transparent Reputation v2 & 5-Pillar Telemetry (`web/lib/reputation.ts`, `passport/[wallet]`, `/podium`, `/telemetry`, `/api/v2/metrics`)**: Volume-independent `reputation-v2` with Laplace low-sample neutrality (`50` baseline), reviewer reliability separating objective stability from subjective agreement, and Protocol/AI/Agent/Risk/Infrastructure analytics.
12. **Visualizations & Frontend Polish (`web/components/Visualizations.tsx`)**: Added `MultiAgentPipelineViz`, `QuorumProgressViz`, `MilestoneProgressViz`, `AgentTimelineViz`, `EvidencePipelineViz`, `ProtocolHealthIndicators`, and `TransactionLifecycleViz` alongside unified search links and responsive mobile styles.
13. **Database Reliability (`web/lib/server/storage.ts`, `web/lib/server/storage-ops.ts`)**: Added 9 additive SQLite/Postgres tables under advisory locking (`pg_advisory_xact_lock`), composite indexes, foreign keys, `withDbTransaction`, and full `pg_dump` backup/restore check across all 29 Postgres tables.
14. **Expanded SDKs & Native Gno Consumer (`web/lib/agent-sdk.ts`, `sdk/python/rubric_client.py`, `examples/native-consumer/`)**: Added retries/timeouts and v2 endpoint clients across TS/Python, plus DAO, developer bounty, verified agent work, and community reward eligibility in Gno.

## 3. Existing Features Improved
- `web/lib/verifier.ts` & `web/lib/server/verify.ts` (exported shared schema/helpers, telemetry logging)
- `web/app/pit-wall/page.tsx`, `web/app/evidence/page.tsx`, `web/app/garage/page.tsx`, `web/app/telemetry/page.tsx`, `web/app/podium/page.tsx`, `web/app/passport/[wallet]/page.tsx`, `web/app/workbench/page.tsx`, `web/app/developers/page.tsx`
- `web/components/BountyWorkflows.tsx`, `web/components/ProofExplorer.tsx`, `web/components/GitHubActivity.tsx`, `web/components/Circuit.tsx`
- `web/next.config.ts` CSP updated for Web Worker Tesseract OCR without opening unsafe cross-origin execution.

## 4. Source Files Created & Modified
- **Created Backend/Lib**: `web/lib/server/storage-ops.ts`, `web/lib/server/verifiers.ts`, `web/lib/server/remote-guard.ts`, `web/lib/server/replication.ts`, `web/lib/ai/{providers,resilience,agents,orchestrator}.ts`, `web/lib/fraud/{graph,anomalies,engine}.ts`, `web/lib/agents/pipeline.ts`, `web/lib/ocr-browser.ts`, `web/lib/reputation.ts`, `web/public/ocr/worker.min.js`.
- **Created API Routes**: `web/app/api/v2/{verifiers,ai/providers,risk,github/subscriptions,agents/jobs,evidence/manifests,vision}/route.ts`.
- **Created Pages/Components**: `web/components/{Visualizations,VerifierControlCenter,SafetyCarGraph}.tsx`, `web/app/{verifiers,safety-car}/page.tsx`.
- **Created Runners/Tests/Docs**: `web/scripts/{verifier-runner,run-agent-pipeline,verify-recovery,bench-performance}.ts`, `web/scripts/{inspect-browser-evidence.mts,browser-v2-smoke.mjs}`, `scripts/{test-native-consumer.sh,evaluate-isolation-forest.py}`, `examples/native-consumer/contract_test.gno`, `web/lib/{ai/orchestrator,fraud/fraud-and-reputation,evidence-and-agents}.test.ts`, and 10 new technical documents in `docs/`.

## 5. Architecture Decisions
- Blockchain remains the sole authority for escrow custody, commitments, and settlement; off-chain DB tables serve strictly as indexed projections, queues, and evidence caches.
- Remote verification and Playwright browser runners run in bounded isolated processes (`scripts/`) rather than unrestricted public serverless routes.
- Ollama/local LLM execution remains optional via environment configuration (`OLLAMA_BASE_URL`) due to hardware memory constraints (`7.5 GB` total RAM, ~`716 MB` free, no dedicated GPU) and serverless portability.

## 6. AI Provider Capabilities
- Active/configured in Vercel production: Gemini (`gemini-2.5-flash` + fallback + Vision under consent/daily quota) and `deterministic` offline adapters.
- Supported & unit-tested via clean HTTP mocks: `anthropic`, local `ollama`, and `openai-compatible` endpoints.

## 7. ML Evaluation Results
- Evaluated `IsolationForest` (`scikit-learn`, `64` estimators) in Python (`scripts/evaluate-isolation-forest.py`) on `195` **labeled synthetic regression vectors** (`180` normal + `15` outlier fixtures): fit/predict latency `103.25 ms`, synthetic fixture precision `1.0000`, recall `1.0000`.
- **ONNX Production Decision**: **Not deployed (`onnxExportDeployed: false`)**. Public Onyx lacks sufficient real-world labeled fraud corpus to train a generalizable production classifier; explainable graph analytics + MAD/IQR statistical checks remain authoritative and advisory.

## 8. Contract Changes
- `realm/proofcircuit.gno` required zero breaking protocol changes and already implements all 20 workflow primitives (`Seal`, `SealWithChallenge`, `SealWorkflow`, `SealWithQuorum`, `SealProject`, applications, assignments, reservations, revisions, team splits, panels, commit-reveal voting, verifier quorum, challenges, disputes, cancellations, expiry reclaims).
- `examples/native-consumer/contract.gno` extended with `VerifyDeveloperBounty`, `RecordVerifiedAgentWork`, and `EligibleCommunityReward` alongside `contract_test.gno`.

## 9. Security Findings & Fixed Vulnerabilities
- **SSRF / DNS Rebinding Hardening**: Consolidated IPv4/IPv6/IPv4-mapped (`::ffff:127.0.0.1`) filtering + pinned socket lookup into `web/lib/server/remote-guard.ts` shared by both remote HTTP and isolated browser runners.
- **Tesseract CSP / Privacy Boundary**: Scoped `worker-src 'self' blob:`, `'wasm-unsafe-eval'`, and CDN fetch sources cleanly in `web/next.config.ts` while keeping image processing local in Web Workers and gating Gemini Vision on wallet session + explicit user consent + daily quota.
- **Webhook & Replication Isolation**: Enforced `private: false` public-only constraints on GitHub webhook payloads and Kubo/IPFS external replication (`HTTP 403` on private/restricted evidence).
- **Zero Dependency / Secret Leaks**: `npm audit --omit=dev --audit-level=high` reported `0` vulnerabilities; `gitleaks dir --redact=100` across `9.23 MB` clean repository files found `0` secrets.

## 10. Actual Observed Test Results (Re-run After Final Code Edits)
| Check Suite | Scope & Environment | Result |
| --- | --- | --- |
| Gno Contract Lint & Unit Tests (`realm/`) | WSL Gno v1.8.1 | `gno lint` exit 0; **12/12 tests passed** (`1.58s`) |
| Native Gno Consumer (`examples/native-consumer/`) | WSL Gno v1.8.1 (`test-native-consumer.sh`) | `gno lint` exit 0; **2/2 tests passed** (`1.33s`) |
| Signed Validator E2E Stack (`test-quorum-stack.sh`) | WSL `gnoland` dev validator + Next start | Exit 0 (`e2e-quorum.ts`, `e2e-workflows.ts`, `e2e.ts` passed; live Gemini skipped without key) |
| Web Lint & Typecheck (`web/`) | Local Node v22.19 | `eslint .` 0 errors; `tsc --noEmit` 0 errors |
| Web Unit & Integration Suite (`npm run test:coverage`) | Local Node v22.19 SQLite | **13/13 files**, **186 passed \| 7 skipped** (live Gemini tests); **94.44% line / 81.69% branch** core coverage |
| PostgreSQL Integration & Restore | WSL PostgreSQL (`127.0.0.1:5433`) | **35/35 Postgres tests passed**; `pg_dump` -> secondary DB restore verified **29 tables** |
| Python SDK (`sdk/python/`) | Python unittest | **5/5 tests passed** (`0.099s`) |
| Dependency Audit (`web/`) | `npm audit --omit=dev --audit-level=high` | **0 vulnerabilities** |
| Playwright Chrome & Firefox Suites | Live `https://rubric-protocol-gnoland.vercel.app` | **5/5 suites passed** (`browser-smoke`, `test-artifact-browser`, `browser-v2-smoke` incl. Browser OCR + `axe-core` WCAG A/AA) |
| Remote HTTPS & Browser Runners | Live Vercel URL via `tsx` | `inspect-remote-evidence.mts` & `inspect-browser-evidence.mts` exit 0 |
| Secret Scan | Gitleaks v8.30.1 | `0 leaks found` across `9.23 MB` |

## 11. Performance & Disaster Recovery Measurements (Isolated Local Benchmarks)
- **Disaster Recovery (`web/scripts/verify-recovery.ts`)**: Verifier stale lease recovery `128.02 ms`; agent stale lease recovery `7.12 ms`; AI outage fallback `238.11 ms`; portable archive export/digest-verified restore `11.04 ms`.
- **Benchmarks (`web/scripts/bench-performance.ts`)**: Index 120 synthetic tasks `347.88 ms`; aggregate DB analytics query `2.90 ms`; wallet graph & MAD/IQR anomaly pass (25 nodes, 345 edges) `8.11 ms`; 1,500-row CSV validation `27.35 ms`; process RSS `95.9 MB`, heap `15.0 MB`.

## 12. Production Deployment Status
- **Vercel Production**: Deployed and live at `https://rubric-protocol-gnoland.vercel.app` (immutable deployment `https://rubric-protocol-gnoland-3e4gue5md.vercel.app`, ID `dpl_33ACg7kmn8oawieqFuH7fN3qLroT`, status `READY`).
- **Live Endpoint Checks**: HTTP 200 confirmed across `/api/circuit/health`, historical payout `/api/proof?id=c9290d29d5304349a18bd709e74a9262&verify=1`, and all new `/api/v2/*` endpoints against Neon PostgreSQL.

## 13. Public Onyx Deployment, Activation & Transactions
- **Legacy Realm Preserved**: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit` remains `live` and callable on `onyx-1` (`c9290d29d5304349a18bd709e74a9262` verified).
- **V24 Candidate (`.../proofcircuit/v24`) Status**: Verified `status: "absent"`, deployer balance `27,104,300 ugnot` (`27.1043 test GNOT`), recalculated candidate deployment requirement `79,673,326` gas used / `98,508` bytes storage (`10.0508 test GNOT` total tx cost). **Broadcast deferred** pending explicit owner transaction authorization (`Circuit-Deploy` keystore passphrase).
- **Local Validator Verified Deploy Reference**: `proofcircuit/v2` deployed during `test-quorum-stack.sh` at height 9 (`TX HASH: UzpYwrAl3JHOoIWWhG9eHdkZsQaPQ1roaEtZ+xMHll4=`).

## 14. GitHub Release & Expenditure
- **Repository**: `https://github.com/AtharvDhiman/rubric-protocol-gnoland` (see commit output following push).
- **Total Additional Expenditure**: **₹0** (Vercel Hobby, Neon Free, GitHub Free, Gemini Free Tier, official Gno testnet / local validator, open-source OSS).

## 15. Known Limitations & Remaining External Blockers (Exact Owner Actions)
1. **Public Onyx V24 Deployment**: Deferred by owner choice. To deploy `v24`, owner executes in local WSL terminal with `circuit-deploy` passphrase:
   `GNOROOT=/home/ayush/gno-1.8.1 RUBRIC_DEPLOY_KEY_HOME=/home/ayush/rubric-proof-keys RUBRIC_ONYX_VERSION=v24 bash scripts/deploy-realm.sh onyx-1 https://rpc.onyx.testnets.gno.land circuit-deploy g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda`
   and verifies GPAS status + sets `RUBRIC_REALM` if switching scopes.
2. **Private GitHub Repository Evidence**: Marked `externally_blocked` until owner supplies a least-privilege GitHub App ID and private key + private evidence ACL policy.
3. **Historical CoinGecko Token-Like Value**: Documented in `SECURITY.md` from prior repo history; owner must confirm external token revocation with CoinGecko if that historical token was ever live.
4. **Opt-In Infrastructure**: Local Ollama models and Kubo/IPFS external pinning remain optional self-hosted extensions outside Vercel Hobby serverless execution limits.
