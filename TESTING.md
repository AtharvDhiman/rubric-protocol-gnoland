# Testing and reproduction

## Five-minute panel test

Run `RUBRIC_TEST_TIMED_PANEL=1 bash scripts/test-quorum-stack.sh` from the repository root in a Linux shell with Node 22.19+, the web dependencies, Gno v1.8.1 tools and `GNOROOT` set to the corresponding source tree. The script creates an isolated loopback validator and disposable accounts, deploys a local V25 realm and waits for real blocks to cross the 300-second boundary. Allow about six minutes.

The test checks an early reveal attempt, the six-event disputed proof, escrow after the first reveal, the worker balance change and the nine-event final proof. The real-time test is optional. The fast Gno suite checks the 299-second and 300-second boundaries with the VM test clock.

## Test suites

Run the web commands in `web` with Node 22.19 or newer.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run start -- --hostname 127.0.0.1 --port 3100
```

In a second terminal, install the Playwright browsers if required and run:

```sh
npx playwright install chromium firefox
RUBRIC_BROWSER_URL=http://127.0.0.1:3100 npm run test:browser
```

Run `gno lint -root-dir "$GNOROOT" .` and `gno test -root-dir "$GNOROOT" -v .` in `realm`, with GNOROOT set to Gno v1.8.1. The suite executes real candidate transitions through the Gno VM and test banker. It checks conservation, locked disputed funds, early payout prevention, reviewer conflicts, cancellation and proof rendering.

To exercise the release storage tests against PostgreSQL, set `RUBRIC_TEST_POSTGRES=1` and point `DATABASE_URL` to a disposable test database, then run `npx vitest run lib/server/release.test.ts`. The default run uses SQLite. The local validator integration command `npm run test:e2e` accepts only the private development chain.

## Verifier tests

- `npm test` runs the offline checks. Direct instruction overrides, forged verdicts and blank submissions must go to manual review without a provider request.
- With `GEMINI_API_KEY` available in the environment, `npm run test:live` runs the verifier file including five Gemini cases. A Gemini attempt lasts at most 28 seconds. The 65-second default budget fits two stalled calls plus backoff. Faster failures can allow a third attempt. The first ruling or refusal stands. Model fallback is disabled in these tests. A missing key, exhausted quota or absent model ruling fails the live check.
- Run `npx vitest run lib/verifier-gemini-timeout.test.ts lib/server/verification-policy-settlement.test.ts` to exercise cancellation, retry and escrow behavior offline. Circuit requests allow up to 75 seconds from request entry for all model work, including any second opinion. Private draft checks and wallet vote preparation have shorter cutoffs. The verifier keeps a timed-out primary job in the retry queue without signing a decision.
- Run `npm run verify:onyx -- --panel --require-settled` from `web/` to require the historical V24 panel's final settlement, both reveals and both bank transfers. Omit `--require-settled` to inspect a pending dispute without treating it as a payout.
- Set `RUN_JUDGE_TESTS=1` for a full `npm test` run that includes Gemini. Leave it unset for offline CI. To adjust the delay before each provider call, set `JUDGE_TEST_PACE_MS` between 0 and 60000. The default is 4000 ms.

The five live cases check approval of a written handover, a specific failed clause, an appeal for payment, informal wording and a claim about an unavailable report. An offline regression keeps the original photo task. A text-only claim about barcode legibility must trigger manual review before any model call. The rule recognizes common English requests for visual inspection. It cannot identify every phrasing or inspect an image. The separate image analysis endpoint remains advisory.

## Verifier regression run · 14 December 2026

The full suite with `RUN_JUDGE_TESTS=1` passed **275 tests across 19 files** with zero skips, including five live Gemini cases. The offline run passed 270 and skipped those five by design. The three original input checks now run offline. Signed settlement tests in this suite use an isolated signer and an in-memory database. This run sent no blockchain transaction.

## Earlier verification · 14 December 2026

- The default web suite passed 146 tests, with seven environment-gated cases skipped. All 26 verifier tests passed with real Gemini enabled. All 15 release tests passed against scratch PostgreSQL.
- Lint, type checking, production build and desktop Chromium and mobile Firefox smoke tests passed. All six Gno tests passed. The [GitHub Actions verification](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49208907399) passed web and realm jobs.
- Vercel's public **Verify Proof** action displayed confirmation for the Onyx payout and its three receipts. A sorted reward filter returned the paid bounty.
- A fresh Gno v1.8.1 validator accepted the candidate in local block 30. The deploy used 33,371,604 gas units and the expanded package required a larger transaction limit. Local Gnoweb returned HTTP 200 for the overview, list, disputed bounty detail and worker activity pages.
- The end-to-end browser-independent test used a funded local creator, worker and reviewer. It verified exact funding, rejection and refund, real Gemini approval, expiry, challenge authorization, and a challenged payout with a fresh chain reference. The local challenge settled in block 60, hash `fd42a2c2342536ff36471527803f76905c7312a735ebe273c311b335af83c6b1`. The [exported local challenge proof](docs/local-challenge-proof.json) contains all five receipts. Verify its retained evidence offline from `web` with `npm run verify:proof -- ../docs/local-challenge-proof.json`.

## Public Onyx run

A creator and a separate worker used real Adena wallets on `onyx-1`. Vercel published the matching criteria and work in Neon, hosted Gemini evaluated the clauses, and the authorized testnet verifier finalized the task as `SETTLED`. Of the 0.100000 GNOT escrow, 0.098000 went to the worker and 0.002000 went to the fee wallet.

| Event | Confirmed block | Transaction |
| --- | --- | --- |
| Fund and seal | 1,845,272 | [26bd27a2…](https://gno.rpc.testnet.cumulo.me/tx?hash=0x26bd27a28a78fb4a56b1ff79eea7c605f1a0adfcb28f146e6b829c9d4170dd1e) |
| Submit work | 1,845,281 | [9e29bcee…](https://gno.rpc.testnet.cumulo.me/tx?hash=0x9e29bceed3625348f792a7ae9a60a517b3d180fd5431bb33b8b5b832d7f29e51) |
| AI verdict and payout | 1,845,283 | [0bb84b1a…](https://gno.rpc.testnet.cumulo.me/tx?hash=0x0bb84b1ae092782c9b31e653ca724eac6a8033287ac26c50919cc3510dcf7727) |

Open the [published proof](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262). Use **Verify Proof** for the current chain reference. Download the bundle and run `npm run verify:proof -- /path/to/proof.json` to repeat the digest checks offline. For an independent comparison, query the task directly with Gno RPC and check each receipt against its block. The web tests reject tampered archives and report missing confirmed receipts.
