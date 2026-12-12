# Engineering verification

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
