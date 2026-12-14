# Software release tests

Tests exercise the built application, local chain and PostgreSQL separately. Local test GNOT is fixture currency. Public chain observations refer only to the existing approved Onyx release.

| Check | Evidence |
| --- | --- |
| Gno unit and policy tests | Ten passed on Gno v1.8.1. Covers normal escrow, refund, challenge, panel majority, sequential milestones, revisions, exclusivity and exact team shares. |
| Signed local validator E2E | `web/scripts/e2e-workflows.ts` exercises signed wallet actions, evidence API, revision commitments, native payouts, negative authorization paths and project funding. |
| Browser session and privacy | `web/scripts/test-wallet-web.mts` uses valid signed local fixture messages, rejects wrong origin and nonce replay, and verifies private notes, teams and public profile boundaries. |
| Browser PDF and XLSX | `web/scripts/test-artifact-browser.mts` verifies text-layer PDF extraction, cached workbook data and private manifest export without uploading the file. |
| Python | Two baseline client checks passed. The native consumer independently imports and reads Rubric state on the local validator. |
| Backup and migration | An encrypted, transaction-consistent Neon snapshot was restored against all six original core table definitions in isolated PostgreSQL. The app's schema migrations are additive. |
| External document read | Isolated program verified the IANA reserved domains page with an HTTPS 200 response, matched text and computed content digest. |
| Native OCR | Windows OCR inspected a 390×844 local PNG and matched “Proof” in the 361-character OCR result. |
| Dependencies | Production npm audit reported zero vulnerabilities. |
| JavaScript checks | 162 passed, seven provider-dependent cases skipped in the default suite. Lint, TypeScript checks and Next.js production build passed. |
| Dedicated Gemini suite | All 26 tests passed, including the seven opt-in live API cases. |
| Postgres | 25 focused tests passed across guarded storage, provider control, proof, replay, team ownership and notification behavior. |
| Real local settlement | Local original-flow end-to-end test exercised live Gemini with the configured free key, signed the verdict, verified the payout, and covered recovery, expiry and an independent dispute decision. |
| Public Vercel | Live Chrome at 1440 px and Firefox at 390 px passed public route and API checks. A generated test wallet proved signing, replay rejection, secure cookie and sign-out. Private bounty run history was denied to the unrelated wallet. No wallet transaction was created on public Onyx. |
| Live webhook | The public Rubric GitHub repository delivered a signed ping and completed workflow event. Vercel accepted both with HTTP 202, and the public read route returned the stored workflow. |
| Native committee | On a separate local package importing Rubric v23, wrong commitments, outsiders and duplicate votes were rejected. Two signing wallets approved the confirmed bounty. |

Three observed production requests each returned HTTP 200 for health, Podium and historical metrics. Elapsed client round trips were 672–1,759 ms for health, 323–1,352 ms for Podium and 94–510 ms for metrics. These observations include client network overhead and possible cold starts.
