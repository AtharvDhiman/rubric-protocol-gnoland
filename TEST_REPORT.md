# Engineering verification

These are historical release runs. The live Onyx payout and the subsequent candidate dispute supersede the original activation blocker. See [current testing and receipts](TESTING.md) and the [hackathon report](FINAL_HACKATHON_REPORT.md).

Release verification ran on 12 December 2026. Test transactions used a local development validator or the existing Onyx testnet upload. No mainnet transactions ran.

| Check | Outcome | Notes |
|---|---|---|
| Baseline production browse | Passed | Homepage, grid, My Work, Telemetry, Monitor, Create and guided demo opened in Chrome. The app reported that package approval was pending. |
| `npm run lint`, `npm run typecheck`, `npm run build` | Passed locally | Next.js built the site and all route handlers. |
| `npm test` | 139 passed, 7 skipped locally | The dedicated provider run below includes all seven credential-gated tests. |
| `npm run test:live` | 26 passed | Authorized Gemini calls, exact rubric coverage, adversarial submissions, provider behavior and hash consistency. |
| PostgreSQL release suite | 7 passed | Migrations, immutable evidence, concurrent claims, retry and dead-letter transitions, and filtered pagination. Used an isolated database and role. |
| `gno test .` in `realm/` | Passed | Candidate tests exercised authorization, minimum funding, candidate hold conflicts, payout and 2% fee, rejection, expiry, and conservation of escrow. |
| `npm run test:e2e` | Passed on the local validator | Exact funding, duplicate prevention, unauthorized writes, hash checks, review signature and replay protection, hold, independent rejection, Gemini approval, public evidence, and expiry refund. |
| `npm run test:browser` | Passed locally | Chrome at 1440 px and Firefox at 390 px checked car movement, navigation, missing-wallet handling, proof, demo and no horizontal overflow. Axe checked the demo for WCAG 2.0/2.1 A and AA rules. Firefox originally reproduced an animation error during navigation. Both browsers passed after the fix. |
| `npm audit` | Zero known vulnerabilities reported | Production and development dependency tree. |
| Local proof rehash | Passed | Rubric, submission and verdict commitments matched, with three validator receipts. [Exported proof and transaction references](docs/local-proof-example.json) |
| Clean Linux install and build | Passed | GitHub Actions ran `npm ci`, lint, typecheck, unit tests and build. [CI run](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/48989054319) |
| Hosted dependency probes | Passed with chain authorization pending | Neon connected. The operator-only probe used the funded dedicated verifier and Gemini without broadcasting. The signer cannot be confirmed as realm-authorized while the package is inert. |
| Hosted HTTP and security headers | Passed | Production routes returned HTTP 200 and served the CSP. The proof API returned 503 during package approval. The monitor denied an unauthenticated call with 401 and the authorized call reported pending approval. |
| Firefox with production CSP | Failed on the first deployed build, passed locally after the fix | Firefox reported Zod's dynamic code probe. The browser now uses Zod's interpreter. Chrome and Firefox both passed against the local production build with the original CSP enforced. |
| GitHub recovery dispatch | Passed its pending-realm check | The recovery job exited safely while the chain was unavailable for writes. [Dispatch run](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/48989154887) |
| Live Onyx Adena lifecycle | Externally blocked | The package is parked pending approval. Creation, wallet broadcast, verifier settlement or a refund on that realm require activation. |

## Local index benchmark

`npm run bench:index` executed 75 warm samples per dataset against an in-memory SQLite database. It measured indexed, filtered page queries in milliseconds.

| Synthetic tasks | p50 | p95 |
|---:|---:|---:|
| 10 | 0.074 | 0.151 |
| 100 | 0.099 | 0.143 |
| 1,000 | 0.186 | 0.220 |
| 10,000 | 1.295 | 2.085 |

These samples measure the local query. Network latency and production throughput require separate measurements.

A sample of 600 recent Onyx blocks implied roughly 1,015 blocks per hour. The index now permits up to 1,800 per pass with a second bounded pass for backlog. Verify sustained hosted catch-up from Telemetry after activation.

## Proof and demo follow-up

- **142 default tests passed.** Seven credential-gated tests are exercised separately. New regressions cover bounded review history, the binding of signed disputes, and timing derived from matched receipt pairs.
- **11 PostgreSQL tests passed.** A separate custom-format `pg_dump` and `pg_restore` into an isolated database reproduced all three test review records.
- **Local chain verification passed.** The app rejected tampered rubric recovery, restored matching evidence, and exported a human refund with four matching commitments and a verified hold signature. Changing the archived reason invalidated the signature. [Signed local refund bundle](web/public/examples/local-review-proof.json)
- **Chrome desktop and Firefox mobile passed.** The expanded browser suite checks proof loading, JSON download, a tampered signature, and all seven guided scenarios. The demo passed its axe accessibility check.
- **Indexed verdict timing verified.** The local telemetry API measured 18,955 ms across 17 paired submission and verdict receipts. The dashboard identifies this as elapsed time and reports the sample size.

## 13 December 2026 release verification

The local production build passed browser smoke tests in desktop Chrome and mobile Firefox. The suite injected a temporary HTTP 502 into Race Control and Proof Explorer and recovered both views using their Retry controls. It also checked the static homepage artwork, decoded the garage image, and verified the signed proof export and seven guided scenarios.

Lint, type checking, the production build and dependency audit passed. Vitest reported 142 passed and seven credential-gated tests skipped in the default run. Gno v1.8.1 lint and all four contract tests passed. The offline proof verifier matched four commitments and the signed review note in the bundled example.

The mainnet deployment candidate passed Gno v1.8.1 lint at the deployer namespace. The live preflight verified `gnoland-1`, an available package path and an unfunded deployer. The script rejected a testnet RPC and stopped the unfunded simulation before loading the key. Mocked RPC checks passed for sufficient funding, an occupied path, insufficient funding and an increased gas floor. Mainnet transaction simulation and broadcast remain pending funding.

## 14 December 2026 quorum release

The Gno v1.8.1 suite passed 12 tests. The signed validator integration made real local transactions for independent quorum, disputes, exact payouts, an expired bounty refund, ordinary cancellation, revision, team split and milestones. A separate signed run used the actual GitHub API to check a pinned public PR and confirmed that two approvals kept escrow locked in the challenge window.

Vitest passed 172 default tests. All 26 tests in the opt-in Gemini suite passed, including the seven skipped by the default run. The five-file V8 report measured 95.75% line, 91.40% statement and 82.13% branch coverage. Signed validator accounting checks run separately.

PostgreSQL passed 31 focused tests and reproduced six core tables from the encrypted production backup in isolation. Four Python tests passed, and a direct loopback RPC check matched the saved terminal state. Reproduce the release checks with `npm run test:coverage` and `bash scripts/test-quorum-stack.sh`. [Development report](DEVELOPMENT_REPORT.md)

### Production verification

Chrome at 1440 px and Firefox at 390 px passed navigation, private API access controls and local quorum proof import on Vercel. The production signer health check matched the configured Onyx realm and returned a positive Gemini probe. The Python SDK independently confirmed the old payout’s terminal state and evidence against the official Onyx RPC. The signed receipts also verified through the Proof Explorer reference.


## Final Production Engineering Upgrade Verification

- **Gno v1.8.1 Core Contract (`realm/`)**: `gno lint .` and `gno test -v .` passed (**12/12** tests, `1.58s`).
- **Native Gno Consumer (`examples/native-consumer/`)**: `scripts/test-native-consumer.sh` `gno lint` and `gno test -v` passed (**2/2** tests, `1.33s`).
- **Gno Local Validator E2E (`scripts/test-quorum-stack.sh` in WSL)**: Deployed `proofcircuit/v2` (`79,673,326` gas used, `98,508` bytes storage, `10,050,800 ugnot` tx cost); passed `e2e-quorum.ts`, `e2e-workflows.ts`, and `e2e.ts` (live Gemini settle reported unavailable safely without API key in isolated test shell).
- **Web Test Suite (`web/`)**: `npm run lint` (0 errors), `npm run typecheck` (0 errors), `npm run test:coverage` (**186 passed | 7 skipped** across **13/13** files; **94.44%** line coverage / **81.69%** branch coverage across the 5 core files), `npm audit --omit=dev --audit-level=high` (**0 vulnerabilities**).
- **Isolated PostgreSQL (`127.0.0.1:5433`)**: **35/35** Vitest integration tests passed (`release.test.ts` 22, `software-release.test.ts` 9, `evidence-and-agents.test.ts` 4); `pg_dump` -> clean restore verified **29 public tables**.
- **Python SDK (`sdk/python/`)**: `python -B -m unittest -v` passed (**5/5** tests, `0.099s`).
- **Disaster Recovery & Perf Rehearsals**: `verify-recovery.ts` passed (`128.02 ms` verifier lease, `7.12 ms` agent lease, `238.11 ms` AI outage fallback, `11.04 ms` archive restore); `bench-performance.ts` completed 120-task benchmark (`347.88 ms` index, `8.11 ms` graph/anomalies, `27.35 ms` 1,500-row CSV, `95.9 MB` RSS); `scripts/evaluate-isolation-forest.py` synthetic fixture benchmark (`195` samples, `103.25 ms`, synthetic only, no ONNX deployed).
- **Live Vercel Production & Browser Checks (`https://rubric-protocol-gnoland.vercel.app`, `dpl_33ACg7kmn8oawieqFuH7fN3qLroT`)**: 10/10 public & v2 API endpoints HTTP 200; historical payout `c9290d29d5304349a18bd709e74a9262` verified; Playwright Chrome 1440px & Firefox 390px passed all 3 suites (`browser-smoke.mjs`, `test-artifact-browser.mts`, `browser-v2-smoke.mjs` including Web Worker OCR & WCAG A/AA); `inspect-remote-evidence.mts` & `inspect-browser-evidence.mts` passed live.
- **Secret Scanning**: `gitleaks dir --redact=100` across `9.23 MB` clean tracked/new files reported **0 leaks**.
