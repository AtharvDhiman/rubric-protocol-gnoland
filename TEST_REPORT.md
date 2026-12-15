# Release validation

## 15 December 2026 (IST) / V24 settlement and Gemini timeouts

The [V24 proof](https://rubric-protocol-gnoland.vercel.app/v24/proof/e9a499ab4a696b75b8ef3d2fb387c47b) covers the original 100,000 ugnot dispute. The two project-controlled gnokey reviewers regained temporary V24 grants after the 22:24:58 IST reveal opening. The first reveal at 22:32:07 IST made no transfer. The [deciding reveal](https://rpc.onyx.testnets.gno.land/tx?hash=0x4f383e52c258386be20d45112e5866cd9ef8c2e146c07d1167fe759bc5b1e992) at 22:32:16 IST recorded the verdict, paid the worker 98,000 ugnot and sent 2,000 ugnot to the fee recipient. At block 1,881,980 all three panel members had inactive reviewer grants, new deposits were paused and the unrelated open task accounted for the remaining 50,000 ugnot.

The strict Onyx check rejected the dispute before settlement and passed after both reveals. It verified nine events in eight transactions. Chrome at 1440 px and Firefox at 390 px both displayed the approved payout, verified it on chain, fetched the PNG badge and exported the settled JSON proof from production.

The Gemini change passed 520 web tests with live model checks enabled, 26 Python tests, three deployment checks, lint, type checking, a production build and [CI](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49587824248). The authenticated production probe returned the expected response in 2.69 seconds. Tests with a stalled provider confirmed that no decision was signed until a grounded retry succeeded. The V24 payout above came from the two reviewer votes.

## 15 December 2026 (IST) / Onyx V25 settlement

The [faucet transfer](https://rpc.onyx.testnets.gno.land/tx?hash=0x3ca96348fa7353b5e5b735691ff5c63e2e963863bdd4fb4b967e8a60d3c3bc5e) credited 100 test GNOT to the deployer. The [upload](https://rpc.onyx.testnets.gno.land/tx?hash=0x1406730ca4d5a4a284549d27782d08645851f6cae213c48b91e0b6b4aa0e1cab) used 10.3198 test GNOT including storage. The realm returned `live` with a 300-second commitment period.

The test used project-controlled gnokey accounts, the local application verifier, an isolated SQLite store and the public Onyx chain. Gemini 3.1 Flash Lite assessed the semantic criterion alongside two literal checks. The creator challenged the positive proposal at 12:22:27 IST. The second commit timed out at the client. The recorded call at block 1,872,070 matched the original commitment, so the runner recovered the transaction without resending it. An early reveal simulation failed with `invalid panel reveal phase`.

Reveals opened at 12:27:27 IST. The first kept 100,000 ugnot in escrow. At 12:28:14 IST [the second reveal](https://rpc.onyx.testnets.gno.land/tx?hash=0x68c167d8b1a666f0a4c9ab9cc70ae3a20bdde00ba5115a2afac3ac38f04c3aee) changed the worker balance from 274,600 to 372,600 ugnot, credited 2,000 ugnot in fees and left zero locked. The [certificate](web/public/proofs/onyx-v25-panel.json) covers nine events across eight transaction hashes. Run `npm run verify:onyx -- --panel-v25` from `web/` for an independent chain read. The operator [paused new QA deposits](https://rpc.onyx.testnets.gno.land/tx?hash=0x6030d0ef1d376565d8cfe428ce7c6763d04c465ce7e6065368e9ef963d989684) and removed the three temporary reviewer permissions after settlement.

## 15 December 2026 (IST) / Five-minute test panel

The V25 candidate ran on an isolated Gno v1.8.1 validator with disposable accounts, real signatures and the validator clock. The test waited five minutes from the dispute. It rejected an early reveal, kept the escrow locked after the first valid reveal, then reached `SETTLED` on the second matching vote. The worker balance increased by 98,000 ugnot from a 100,000 ugnot bounty. All nine events verified. The local deciding transaction was `43bee5936f89a11e2085a1c60039a47f8dc323d344731e650a28b8601b6f35fb`. [Reproduction](TESTING.md#five-minute-panel-test).

The update passed 427 web tests, 25 Python tests, 15 Gno tests, two deployment guard tests, type checking, lint, production build and production dependency audit. Onyx V24 still supplied six verified events and no settlement for the disputed panel at this check. The V25 public preflight found only 4.511208 test GNOT against a 10.4 test GNOT deployment budget. No public package was uploaded.

## 15 December 2026 (IST) / Hosted V24 workflows

The [production app](https://rubric-protocol-gnoland.vercel.app/) uses two Onyx realms. The main entry points select V24 when that deployment is configured. V1 routes, proof IDs and stored evidence retain their original scope. This release required no contract replacement or database reset.

### Live checks

- On production build `6a9c7bf`, two separate Adena 1.24.0 test profiles opened the V24 app on `onyx-1`. The funding form flagged 0.11 against the 0.1 test GNOT limit. The creator funded 0.1 at block 1,869,818. The worker signed the submission at 1,869,832. Gemini 3.1 Flash Lite approved the work. [The settlement](https://rpc.onyx.testnets.gno.land/tx?hash=0x2eae606376365dfd2aab14fb5716431b21aea9b58ac8bede98d4cf204b33dc2c) paid 98,000 ugnot to the worker and 2,000 ugnot to the protocol. [Inspect the certificate](https://rubric-protocol-gnoland.vercel.app/v24/proof/a42395a0b7c94dcd8500fcd9613397c6).
- The other new V24 workflows used project-controlled `gnokey` accounts. [Receipt table](README.md#verified-onyx-testnet-transactions). Two signed agent sessions prepared CSV and JSON submissions. Separate worker wallets signed the matching hashes. Verified all eight recorded agent steps, both milestone payouts, team acceptance and both transfers, the old and revised submissions, and direct invitation through Gemini settlement.
- Two QA verifier keys voted on the same release marker. The creator disputed the proposal. A separate QA reviewer signed the ruling that released payment. All temporary reviewer and verifier grants were revoked and rechecked. These exercises test role separation under one project operator.
- A three-member panel was funded and cancelled before a submission. All 50,000 ugnot returned to the creator. The 12-hour panel voting boundary was tested with the Gno VM clock before the separate public Onyx settlement documented above.
- A separate [V24 reviewer panel](https://rubric-protocol-gnoland.vercel.app/v24/proof/e9a499ab4a696b75b8ef3d2fb387c47b) locked 100,000 ugnot. The creator disputed the rule-based proposal in block 1,870,187. Two project-controlled reviewers committed at blocks 1,870,190 and 1,870,192. At reference block 1,871,319 an isolated receipt database reconstructed and verified six public events. Onyx reported `DISPUTED`, two commitments and zero reveals. The first valid reveal time is 2026-12-15 16:54:58 UTC. Run `npm run verify:onyx -- --panel` from `web/` for the latest result.
- The [open practice task](https://rubric-protocol-gnoland.vercel.app/v24/circuit?id=bcb1b58bdc283410c5f49dc19fb8528f) initially locked 0.05 test GNOT with a 22 December 2026 04:11:20 UTC deadline. Its state can change. The signed examples above can be inspected without claiming it.
- [Recovery logs](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49463692849) reported 366 and 367 blocks remaining on the first pass, then zero for each realm on the second. Coverage can lag again between runs. Immediate verification and scheduled recovery share the provider allowance.

### Regression results

- The panel update passed 423 web tests in 35 files with the five live Gemini tests enabled and 23 Python SDK tests. Lint, type checking, production build, production dependency audit and the staged secret scan passed. Coverage for `panel-proof.ts` reached 100% of lines and 96.42% of branches. The unchanged Gno code previously passed 14 realm tests and nine consumer tests.
- [Signed validator checks](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49463542960) covered the dispute, revision, team split, ordered milestones, refund, expiry and reviewer paths. The isolated local validator used no provider credentials. Gemini was exercised separately against the live service.
- The hosted API and browser suites checked PostgreSQL connectivity, V1/V24 isolation, signed web sessions, logout and replay rejection, navigation and accessible practice controls at 1440 and 390 pixels. Additional browser checks confirmed the Adena, team and revised-work proofs, matching agent submissions and monitor state in Chrome and Firefox.
- From `web/`, `npm run verify:onyx` checked 13 certificates and 16 supporting transactions against the public API and Onyx RPC. The archive covers 52 distinct bounty transactions, with shared milestone funding and a joint vote/proposal counted once. Verify a certificate again to read its current chain state.

All new wallet activity used test GNOT. No mainnet activity or paid services were required.

## 15 December 2026 (IST) / V24 integration audit

- Passed 342 offline web checks, five live Gemini cases and 20 Python checks across the audit. An initial provider timeout was retried. The full live-enabled run passed 346 tests with a 29-second attempt limit. The subsequent search regression adds one offline test. No failure was counted as a successful rejection.
- [GitHub verification for the integration release](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49379800440) passed the signed local validator workflows, Gno checks, security scan and web checks. Live Chrome and Firefox checks passed on Vercel, including cross-realm session isolation using temporary web authentication in Chrome.
- Both hosted receipt indexes reached block 1,862,110 with zero lag at that head. Both GitHub endpoints accepted signed pings with HTTP 202. The V24 endpoint also received a workflow event. Python confirmed chain state and evidence consistency for one V1 and one V24 certificate at RPC block 1,861,500.
- Exercised 14 V24 pages against a local production build on Chrome at 1440 px and Firefox at 390 px, including workflow funding controls, developer sign-in, passport, telemetry and evidence routes. The server read the public Onyx RPC. These checks did not submit transactions.
- Replayed the local wallet-authentication, account ownership, public artifact, accessibility and browser suites. The V24 session has an independent cookie. Cross-site requests and signed webhook replays between realms are rejected.
- Checked category-filtered protocol statistics against SQLite and an isolated PostgreSQL 18 database. Added regression cases for per-task fee rounding and timing windows.
- Checked historical proof exports, required receipt coverage, repeated and reordered events, AI inspection referrals, retry grounding, and separate receipt checkpoints. The Python client checks receipt consistency. Use Proof Explorer for independent transaction lookup.
- The Onyx recheck covered five existing certificates and fourteen supporting transactions. The original index caught up at block 1,861,975. This is a point-in-time measurement. See the [current V24 index](https://rubric-protocol-gnoland.vercel.app/api/v24/metrics?days=7) for the latest lag.
- The [hosted regression](web/scripts/test-hosted-release.mts) uses a temporary key for web authentication only. It checks cookie isolation, logout and replay rejection without giving the test wallet funds or signing an escrow transaction.

## 15 December 2026 (IST) · Onyx V24 visual review

The [homepage screenshot bounty](https://rubric-protocol-gnoland.vercel.app/v24/proof/c71da121c4964185aec5e8afa42cea84) ran on the hosted site using separate creator, worker and reviewer test wallets in Adena 1.24.0. The worker submitted only a digest. The visual input check recorded a [hold at 1,860,741](https://rpc.onyx.testnets.gno.land/tx?hash=0x391df4b642b4c6fc9a9894cbe39eab3b36e9def143fa567e0606e4be31aa89c5) before any model call. The worker had received nothing at this point.

After the hold, the [original PNG](https://raw.githubusercontent.com/AtharvDhiman/rubric-protocol-gnoland/877d7c2e5a8113b67b04833f2e9128321597eadd/docs/screenshots/homepage.png) matched the SHA-256 submission. The owner approved the QA case. The reviewer signed [RecordVerdict at 1,861,043](https://rpc.onyx.testnets.gno.land/tx?hash=0x358abfaa08ea5fb7f174ac5ac1a35bdf5605ea3d5feabdcd2cdfbf1cbf95f3bf). Both transfer events came from the V24 escrow. The balance snapshots corroborated the transfers.

| Account | Before at 1,861,034 | After at 1,861,047 | Change in ugnot |
| --- | ---: | ---: | ---: |
| Worker | 6,026,545 | 6,124,545 | +98,000 |
| Fee recipient | 11,136,801 | 11,138,801 | +2,000 |

The administrator [revoked the reviewer role](https://rpc.onyx.testnets.gno.land/tx?hash=0xad6c03a86506bb615ce68cf359058e9dfc15d72289e174c83b75d1e0cc05274a). The reviewer [returned 4.989907 test GNOT](https://rpc.onyx.testnets.gno.land/tx?hash=0xd3d0f9a82b3a4ea69ebbf3a8f959db26a8c829142e6d69f4a1c3a5bf3f007f3d). At block 1,861,131 the reviewer had zero balance and no reviewer access.

Chrome at 1440 px and Firefox at 390 px verified the live certificate before and after settlement. The local regression uses an in-memory database and simulated chain calls. It checks the visual hold, unauthorized and altered decisions, idempotent publication, all five evidence commitments, and the payout split. The separate live audit runs with `npm run verify:onyx` in `web/` and checks 5 certificates, 17 bounty receipts and 14 supporting transactions.

The full run with `RUN_JUDGE_TESTS=1` passed **279/279 tests in 19 files** with zero skips. All five live Gemini cases returned model rulings. Earlier runs failed on HTTP 503. After enabling the production retry policy in the live checks, the last case received HTTP 503 followed by HTTP 200 from the same model. Another test checks that a refusal ends retries.

Lint, TypeScript, the production build, the two archive routes in Chrome and Firefox, and the local browser suites for navigation, wallet authentication, V2 workflows and document verification passed. The dependency audit reported zero known vulnerabilities.

## Previous release · 14 December 2026

Local candidate based on `ac909cb`. Results below supersede older engineering snapshots for this review. Commands use the checkout root unless a directory is given. On Windows `npm.cmd` and `npx.cmd` are the npm launchers. Node 22.19.0, Next 16.5.1, Gno v1.8.1, WSL and disposable local databases were used. Counts overlap across suites. No public transaction was sent.

## Passed · web, storage and security

Each command in this section exited 0 in `web/`.

| Command | Result |
| --- | --- |
| `npm ci --no-fund --no-audit` in a clean Linux copy | Installed 503 packages from the lockfile. Deprecation warnings for ESLint 9 and node-domexception remain. |
| `npm.cmd run lint` and `npm.cmd run typecheck` | Passed separately. |
| `npm.cmd run test:coverage` | Baseline 186 passed and 7 skipped. Final 17 files, 243 passed and 7 skipped out of 250. Coverage 373/395 lines and 431/522 branches across the five configured hash, proof, quorum, GitHub evidence and verification policy modules only. |
| `npx.cmd vitest run lib/server/release-integrity.test.ts` | 10/10 including concurrent writes, replay, scoped jobs, ownership, tamper checks and publication policy. |
| `npx.cmd vitest run lib/server/release.test.ts lib/server/software-release.test.ts lib/evidence-and-agents.test.ts lib/server/release-integrity.test.ts` | 45/45 with `RUBRIC_TEST_POSTGRES=1` and `DATABASE_URL` set to an isolated PostgreSQL database on localhost port 5433. Temporary database and role removed. No production schema change. |
| `npm.cmd audit --audit-level=high` and `npm.cmd audit --omit=dev --audit-level=high` | Both reported zero known vulnerabilities at check time. |
| `npm.cmd run build` and `npm run build` | Next production builds succeeded on Windows and Linux. The final CSS correction was rebuilt on Windows. |
| `npx.cmd tsx scripts/verify-recovery.ts` | Recovery and AI outage checks succeeded. |
| `npm.cmd run bench:index` and `npx.cmd tsx scripts/bench-performance.ts` | Synthetic SQLite. At 10,000 tasks, p95 query time was 3.786 ms across 75 samples. The 120-task analytics and graph read took 4.48 ms. These measurements do not predict production network latency. |

Each of the following commands exited 0 in `web/`. These check offline commitments. Independent chain reads are listed below.

```sh
npm.cmd run verify:proof -- ../docs/local-proof-example.json
npm.cmd run verify:proof -- ../docs/local-challenge-proof.json
npm.cmd run verify:proof -- public/examples/local-quorum-proof.json
npm.cmd run verify:proof -- public/examples/local-review-proof.json
```

## Passed · signed local validator and consumers

Commands below exited 0. The signed stack ran in an isolated Linux copy with its own dependencies and development keys. See [setup](DEPLOYMENT.md) for tool paths.

```bash
gno fmt -diff -imports=false realm examples/native-consumer
(cd realm && gno lint . && gno test -v .)
bash scripts/test-native-consumer.sh
node --test scripts/mainnet-preflight.test.mjs
(cd sdk/python && python -B -m unittest -v)
RUBRIC_TEST_WEB_PORT=3582 RUBRIC_TEST_RPC_PORT=26782 RUBRIC_TEST_PEER_PORT=26781 bash scripts/test-quorum-stack.sh
```

Gno formatting had no diff. The realm passed 14 tests, the native consumer passed 9, preflight passed 2 and the Python SDK passed 13 on both Windows and Linux. The dev validator exercised staged check, signed simulation, paused v24 upload, bootstrap verification, operator and reviewer configuration, quorum registration, opening, funding, submission, conflict escalation, a challenged payout, assignment and revision, team settlement, milestone order, duplicate funding, holds, rejection and expiry refunds. The deterministic path settled with the fee accounted for. Unavailable AI left work submitted. The final local upload used 79,968,090 gas and 98,790 bytes of storage. Storage of 9,879,000 plus a 100,000 ugnot fee came to 9,979,000 dev ugnot. Mainnet cost can differ.

## Passed · browser and public reads

The four local suites each exited 0 against the Windows production build. From `web/`, set `RUBRIC_CHAIN_ID=dev`, `RUBRIC_RPC=http://127.0.0.1:26758`, `RUBRIC_REALM=gno.land/r/demo/proofcircuit`, `RUBRIC_DB_PATH=../.local/rr-browser.sqlite`, `PLAYWRIGHT_CHROMIUM_CHANNEL=chrome` and `WALLET_WEB_TEST_URL`, `ARTIFACT_BROWSER_URL` and `RUBRIC_BROWSER_URL` to `http://127.0.0.1:3593`. Unset both Postgres URLs. Use a separate terminal for the server with the same environment. Stop it after the tests.

```sh
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3593
```

```sh
node scripts/browser-smoke.mjs
node node_modules/tsx/dist/cli.mjs scripts/test-artifact-browser.mts
node node_modules/tsx/dist/cli.mjs scripts/test-wallet-web.mts
node scripts/browser-v2-smoke.mjs
```

Chrome at 1440 px and Firefox at 390 px covered navigation, retry, demo, proof, wallet absence, role gates, populated graph keyboard access, comparison and mobile layout with automated accessibility checks. Artifact tests read a PDF and workbook locally. Chrome also ran OCR. The local wallet harness used ephemeral secp256k1 keys to exercise session binding, origin checks, replay, profile and scoped activity. Browser consent tests used controlled responses. Storage tests exercised the real authorization logic. The signed validator and browser suites are separate. This is not an end-to-end run with the real Adena extension.

The next three commands exited 0 in `web/` against the **existing** hosted app. The tests confirmed public routes, denial of unauthenticated private reads, connected database status, a callable Onyx realm and the prior proof. Browser inspection of the demo returned 200 with no detected axe violations in that run.

```sh
npx.cmd tsx scripts/test-hosted-release.mts --read-only
npx.cmd tsx scripts/inspect-browser-evidence.mts https://rubric-protocol-gnoland.vercel.app/demo
npx.cmd tsx scripts/inspect-remote-evidence.mts https://rubric-protocol-gnoland.vercel.app/api/circuit/health --mode=json --pointer=/callable --expect=true
```

From the checkout root, the following read returned 0 at Onyx height 1,857,952.

```sh
python -B examples/discover.py --bounty c9290d29d5304349a18bd709e74a9262 --rpc https://rpc.onyx.testnets.gno.land --realm gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
```

Independent RPC reads for the [original proof](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) placed Seal at 1,845,272, SubmitWork at 1,845,281 and RecordVerdict at 1,845,283. The payout split was 98,000 ugnot to the worker and 2,000 ugnot in protocol fees. This confirms a historical testnet settlement only.

## Public preflight · one expected block

Run these WSL checks sequentially from the root using the [documented tool environment](DEPLOYMENT.md). Neither command signs or broadcasts.

```bash
RUBRIC_DEPLOY_KEY_HOME=/home/ayush/rubric-proof-keys bash scripts/deploy-realm.sh gnoland-1 https://rpc.gno.land circuit-deploy g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda --check
RUBRIC_DEPLOY_KEY_HOME=/home/ayush/rubric-proof-keys RUBRIC_ONYX_VERSION=v24 bash scripts/deploy-realm.sh onyx-1 https://rpc.onyx.testnets.gno.land circuit-deploy g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda --check
```

- **Blocked** · mainnet exit 2. At height 2,283,383 the deployment key held 0 ugnot. Package absent.
- **Passed** · Onyx exit 0. At height 1,858,354 the same public address held 27,104,300 test ugnot. Candidate v24 path absent. Neither reading guarantees a later balance.

## Release hygiene

- `git -c core.safecrlf=false diff --check HEAD` exited 0. The per-file review covered 310 paths, including the inventory itself. 93 tracked edits and 21 additions belong to this review. Three local changes predated it. No tracked deletions.
- `gitleaks dir --redact=100 --no-banner` using v8.30.1 exited 0 on a temporary copy selected with `git ls-files --cached --others --exclude-standard`. No detections in the reviewed snapshot. Ignored files and past commits are outside this result.
- The local Markdown check (`python -B .local/verify-docs.py --all`, a temporary review helper) exited 0 across 87 Markdown files and 265 local references, including headings. No broken local destinations. Forty public destinations returned HTTP 200. A separate unauthenticated GET check returned 200 for seven historical workflow URLs and two Vercel dashboard URLs. A dashboard response does not verify access to its private data or the deployment details.

## Failed runs and retests

The focused test initially failed to resolve the application alias. Adding a matching Vitest alias fixed the import. Concurrent preflight processes contended for the encrypted key store. Running them sequentially resolved the lock. Browser v2 exited 1 for 430 px Pit Wall overflow at 390 px, then flagged nested graph controls and 480 px overflow with a selected address. The fixes allow wrapping, keyboard access and correct graph semantics. Assertions now wait for loaded data. All four suites subsequently exited 0. No unresolved local failure in these suites.

## Not executed and dependency limits

Seven live judge tests in `lib/verifier.test.ts` were skipped because `RUN_JUDGE_TESTS` was not enabled. The separate Postgres run is reported above. No fresh live Gemini assessment, real Adena extension signing, hosted CI execution, public signed simulation, mainnet transfer, public candidate rollout or privileged database inspection was performed. Prior live results below belong to earlier revisions. See [review scope](docs/FINAL_AUDIT_REPORT.md) and [remaining gates](docs/FINAL_RELEASE_CHECKLIST.md).

---

# Engineering verification

These are historical release runs. The live Onyx payout and the subsequent candidate dispute supersede the original activation blocker. See [current testing and receipts](TESTING.md) and the [hackathon report](HACKATHON_SUBMISSION.md).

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
