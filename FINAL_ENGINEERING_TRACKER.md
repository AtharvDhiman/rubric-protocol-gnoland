# Rubric Protocol — Final Engineering Completion & Production Upgrade Tracker

## 17 December 2026 (IST) / Mainnet operations and proof walkthrough

- [x] Reconcile the three [standard escrow transactions](https://rubric-protocol-gnoland.vercel.app/mainnet/proof/702d950439034efc8ab51faa09479b03) and both bank transfers. Reproduce with `node scripts/verify-mainnet-payout.mjs`.
- [x] Confirm [1.9 GNOT of verifier funding](https://rpc.gno.land/tx?hash=0x66C09250EC981DFFC4AC37EB3D769613C237594B03725B80D24DAC799ABC5513) and an unchanged fee recipient. The [live health check](https://rubric-protocol-gnoland.vercel.app/api/mainnet/circuit/health) reported 10 funded attempts left out of 11 lifetime signatures. One earlier settlement remains counted.
- [x] Migrate the signing ledger, enforce one signature per task, check funding headroom and resume budget-blocked jobs only if they never reached signing.
- [x] Ship the [independent review queue](https://rubric-protocol-gnoland.vercel.app/mainnet/circuit?view=review) and [advanced workflows](https://rubric-protocol-gnoland.vercel.app/mainnet/workflows). Test role revocation, approval, return of funds and proof verification with isolated wallets. Production smoke checks used read-only requests. No new reviewer was appointed.
- [x] Verify 581 offline tests plus the five opt-in live Gemini cases, TypeScript, lint, production build, desktop Chromium, mobile Firefox and the [CI run](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49991890104).
- [x] Export a 203.5-second [project film](https://rubric-protocol-gnoland.vercel.app/showcase) with 12,210 frames, bilingual timed text and links to the four proof records. Check video byte ranges and chapter seeking. See the [submission checklist](submission/FINAL_SUBMISSION_CHECKLIST.md) for portal status.
- [x] Update the [video on Build 55093](https://dorahacks.io/build/55093), reload the public page, and open its [MP4](https://rubric-protocol-gnoland.vercel.app/showcase/proof-circuit.mp4?v=58fb0efd) with audio. The event dashboard still showed **Under Review**. [Release checks passed](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/50012724312).
- [x] Compare the deployed MP4 with the local export. Both contain 41,187,022 bytes with SHA-256 `58fb0efdecaba9304419295e681ee2b7463cd4db0a262ba8d006079b3ed8dc75`. The largest encoded frame decreased from 55,602 to 40,472 bytes. The new export retains the master audio and 22 chapters. All 12,210 frames decoded with exact 1/60 second timestamp steps.
- [x] Run the full 203.5 seconds at 1× with unchanged Chrome settings. The previous hosted release reported 4 and 22 fullscreen drops and zero windowed drops. On the updated release, the [live player](https://rubric-protocol-gnoland.vercel.app/showcase) reported 4 drops using **Play fullscreen** and 7 via Chrome's fullscreen icon. Both runs reported zero waits, stalls, pauses, seeks and hidden periods. Chrome's presentation counts varied, so zero-drop fullscreen playback remains unverified.

- [x] Follow up on the 4 and 7 dropped frames with the same MP4 on the [live player](https://rubric-protocol-gnoland.vercel.app/showcase). Both buttons now use the native video fullscreen surface. The stats panel keeps Chrome's cumulative counters and shows approximate drop times and exits during playback. Frame times are sampled only during launch. During playback, the player records increases in the drop count from existing media events.
- [x] Verify a complete zero-drop run in the existing desktop Chrome profile at 1× without changing settings. With [the native player](https://github.com/AtharvDhiman/rubric-protocol-gnoland/commit/b2fccc4), entering fullscreen before pressing Play gave 203.50 s, 1920 × 1080, zero drops, waits, stalls, pauses, seeks, hidden periods or fullscreen exits. Chrome counted four frames before Play and 12,214 at the end. The one-click path on that revision reported 16 drops in its first 3.53 seconds. The desktop button now allows the native poster to settle before starting automatically. Play, seek and exit override the pending start.

- [x] Compare alternatives in normal desktop Chrome. A repeat with native controls recorded 7 drops in the first 0.51 seconds. Delaying the one-click start by 3.5 seconds still produced 13 and 15 drops. A local four-slice H.264 export with a smaller peak frame recorded 26 drops. Retain the original video, remove the added delay and stop sampling refresh intervals during playback. A single zero-drop run does not establish repeatability.
- [x] Verify [release 90edc1d](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/50042182075) in normal desktop Chrome with the original settings. Both live runs finished at 203.50 seconds, 1920 × 1080, 60 fps, 1×. Chrome reported 12,210 total frames in each case, with no waits, stalls, pauses, seeks, hidden periods or exits during playback. On 17 December at 17:03 IST, using the video fullscreen icon followed by Play about five seconds later recorded **0 dropped frames**. The site's Play fullscreen button recorded **8 dropped frames**, detected at 1.89–2.95 seconds. The exact cause remains unconfirmed. Retain both measurements when evaluating future playback changes.

The automated wallet signs standard escrow only. The [operator guide](docs/mainnet-workflows.md) covers manual and quorum requirements. A confirmed mainnet reviewer and a genuine held escrow are prerequisites for a public reviewer settlement. The manual and panel examples in the film use Onyx.

## 15 December 2026 (IST) / Gemini deadlines and V24 review

- [x] Cap each Gemini attempt at 28 seconds. Apply the same deadline to the SDK and the request controller. Keep retries and the optional second opinion inside the caller's time limit. Test that an unanswered job makes no payment, then settles once on a grounded retry.
- [x] Pass all 520 web tests, including live Gemini with the default timeouts, plus 26 Python checks, three deployment checks, lint, TypeScript and a production build.
- [x] Verify the deployed Gemini health check with a live model response in 2.69 seconds. Confirm the [release checks](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49587824248) passed.
- [x] Compare both V24 ballot commitments with their confirmed transactions and simulate both reviewer grants without reopening deposits. Confirm the strict check rejected the pending V24 panel before settlement and accepted the earlier V25 payout.
- [x] Restore only the two committed V24 reviewers, reveal both matching votes and verify the [payout at block 1,881,976](https://rpc.onyx.testnets.gno.land/tx?hash=0x4f383e52c258386be20d45112e5866cd9ef8c2e146c07d1167fe759bc5b1e992). Revoke both grants and confirm all three panel wallets are inactive at block 1,881,980.
- [x] Pass strict verification of the V24 panel after settlement. Check the live proof, badge and JSON export in Chrome at 1440 px and Firefox at 390 px.

## 15 December 2026 (IST) / V25 cutover recheck

- [x] Compare the deployed V25 source with the current realm and V24 with its original release. Verify the three operator and deposit transactions with `npm run verify:onyx -- --release`. Read all eight receipts for the earlier V25 panel payout, including the 98,000 ugnot worker payment and 2,000 ugnot fee.
- [x] Fix the archived V25 payout badge. Require a fresh chain reference before rendering the PNG. Test missing transfers, archive isolation and the 320 × 68 image in the browser.
- [x] Route new Workbench drafts and creation links to V25 while keeping old work in its original realm. Send proof searches to the live explorer. Test the transition with funding paused.
- [x] Use the realm's commit duration for late verdicts, retain the 12-hour minimum reveal opportunity and test the signing margin on both versions. Include authenticated panel members' own votes in My Activity and show the decisive transaction only once.
- [x] Keep V25 scheduled recovery available when the original realm reports an outage. Test the chain and realm checks, partial outcomes and receipt checkpoints.
- [x] Pass 508 web tests with live Gemini enabled, 26 Python tests and three deployment checks. Two earlier live test runs each encountered one provider failure. The complete rerun passed without skipping any tests.
- [x] Verify the production build at `196dc85` on Vercel. Pass lint, TypeScript, the production build, Chrome and Firefox checks, 15 mobile routes and the live funding and draft checks. Confirm that the archived payout badge now returns HTTP 200 and a valid PNG.
- [x] Add an explicit `index` workload for manual receipt catch-up without invoking the verifier. Preserve the existing `both` default and the hourly verifier schedule. All 19 recovery tests pass, including the three-realm catch-up test.
- [x] Confirm [receipt recovery](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49578893771) finished with the verifier disabled and zero blocks remaining on all three indexes at that checkpoint. Run all 509 web tests, including live Gemini.
- [x] Reproduce early typing on a slow V24 Workbench page. Disable inputs until their handlers are ready. Test the HTML without scripts, delayed JavaScript on all three Workbench routes, and both historical draft transfers on the local production build.
- [x] The read-only recheck preceded the two authorized V24 reveals. The later settlement used the original bounty and commitments.

## 15 December 2026 (IST) / Onyx V25 funding

- [x] Match V24's verifier and fee recipient at block 1,879,658. Open V25 at 1,879,766. Verify the staged production build and public funding checks before pausing V24 deposits at 1,879,796. [Admin receipts](README.md#verified-onyx-testnet-transactions)
- [x] Keep old work on its own realm. Separate V25 wallet sessions, evidence, proof search, API routes and receipt indexing. Check the exact operator, cap, fee, voting interval and verifier gas before a new escrow. Validate V25 panel grants before requesting funding in Adena.
- [x] Pass 486 web tests with live judge tests enabled, three deployment checks, 26 Python tests, lint, type checking and the production build. Pass the live desktop and mobile browser suites, verify the V25 archived payout against Onyx and confirm the V24 proof remains disputed.
- [x] Reconcile the 0.15 test GNOT in V24 at cutover. The panel settled 0.10 and the separate open bounty still held 0.05 at block 1,881,980. No escrow moved to V25.

## 15 December 2026 (IST) / One-click Formula launch

- [x] Replace the reaction drill with a single Launch button at `/#lights-out`. The five red lights go out after a 1.5-second sequence and Auto drive starts without another press. With reduced motion, Launch skips the light sequence and scroll transition.
- [x] Ignore repeated taps during launch. Keep Escape, scrolling, tab changes, pause, resume and direct Auto drive available. Remove engine playback, the audio file and both speaker buttons.
- [x] Verify the moving car after one click in Chrome and one tap in a touchscreen Firefox viewport. Check repeated input, keyboard activation, cancellation, the complete seven-sector lap in Chrome, parking and replay. Pass 447 tests, lint, type checks and the production build.

The following three entries describe earlier versions of the launch flow.

## 15 December 2026 (IST) / Formula One engine audio

- [x] Play a [CC0 field recording by Ears68](https://freesound.org/people/Ears68/sounds/150337/) from the 2012 Australian Grand Prix on a clean launch or an explicit Auto drive. Serve the edited 30.29-second stereo loop locally and keep the countdown silent.
- [x] Sync the speaker buttons on the grid and track, remember mute locally and fade out on interruption, pause or parking. Reduced motion requires a manual drive. Audio failure leaves the car controls usable.
- [x] Measure browser audio output in Chrome and a touchscreen Firefox viewport. Check all seven sectors and parking in Chrome, delayed loading, cancellation, file retry, saved mute, keyboard controls and 15 layout sizes. Pass 447 tests, lint, type checking, the production build and both browser smoke checks.

## 15 December 2026 (IST) / Launch to track

- [x] Show the clean start result for 0.9 seconds, then bring the animated Formula car into view and drive through the seven sectors. Jump starts, cancellations and timeouts leave the track idle.
- [x] Keep Auto drive available without a practice run. Pause and resume in place, park at the last sector and start a fresh run from the grid after parking.
- [x] Cancel automatic playback on direct input, tab switches and loss of window focus. Respect reduced motion by requiring explicit Auto drive in that mode.
- [x] Check car movement after a launch and a manual start in Chrome and touchscreen Firefox. Verify a full lap, parking and restart in Chrome. Pass 447 tests, lint, type checks and the production build.

## 15 December 2026 (IST) / Formula car start practice

- [x] Add the number 07 car and a five-light reaction drill at `/#lights-out`. The browser measures the time from lights out to the press and stores the personal best locally. A jump start, tab change or timeout leaves the best unchanged. No wallet is needed.
- [x] Add starting positions, timing gates, kerbs and pit tyres to the guide. Match the chequered line to Sector 06 and the parking bay to Sector 07.
- [x] Connect pit wall reports, lap timing CSVs and steward reviews to editable drafts. Leave amount and deadline to the creator and protect custom drafts when switching templates.
- [x] Check 447 tests, production build, lint, types, browser accessibility, practice with device storage disabled and 19 layout sizes in each of Chrome and Firefox.

<details>
<summary>Formula car artwork</summary>

The built-in ImageGen tool created the original transparent render. The website serves [formula-07.webp](web/public/formula-07.webp). The generation prompt was

> Create a wide-format transparent-background photoreal product shot of a single original full-size modern open-wheel Formula racing CAR for an elite car racing website. Front three-quarter view, slightly elevated camera to see the entire vehicle, with nose and very broad sculptural multi-element front wing facing the right foreground, tail wing at upper left. Four massive exposed slick tyres with fine lime sidewall rings, low open single-seat cockpit with halo and no driver, aerodynamic sidepods, tall wide rear wing. Exquisite glossy black carbon fibre with bold electric acid-lime racing livery and thin white pinstripes, a white number 07 on the nose. Intense cool-white studio highlights on the black bodywork, subtle cyan glints to stand out against a dark background. Ultra-realistic automotive photography. Whole car fully in frame from front wing to rear wing with 5 percent transparent margin, landscape composition. No other objects, no helmets, no people, no bikes, no floor or fake checkerboard, no logos or text except 07.

</details>

## 15 December 2026 (IST) / Interactive Onyx replay and racing interface

- [x] Link the three controls above the stationary car to the archived Seal, SubmitWork and RecordVerdict receipts. Add overlay visibility, pause and step controls. The home replay advances every 2.4 seconds for presentation.
- [x] Show elapsed time from recorded timestamps in Race Replay and keep the evidence links with their events.
- [x] Refresh navigation, keyboard search, bounty cards and filters, race guide and footer. Keep the existing logo and proof routes.
- [x] Pass lint, type checks, production build, 441 tests and browser accessibility checks. Check for clipped buttons, overflow and collisions with the car overlay at 16 sizes each in Chrome and Firefox.

## 15 December 2026 (IST) / Race guide and settlement comparison

- [x] Use plain E in Sector 07 (Parc ferme). Add keyboard navigation, direct tool links for each sector, and compact landscape playback controls.
- [x] Refresh the homepage, group the Onyx replay controls and keep the static garage car clear of wallet actions and archive links.
- [x] Compare a V24 AI payout, reviewer payout and refund using recorded Onyx verdicts. Derive the fee and destination amounts from the existing transfer calculation. Retain the V1 proof on the original route.
- [x] Run the production build, lint, type checks, 441 tests including the live verifier, and Chrome and Firefox browser and accessibility checks. Check the circuit layout at nine viewport sizes in each browser.

## 15 December 2026 (IST) / Website controls and replay

- [x] Show the three recorded V24 Adena transactions on the homepage. Keep the V25 panel in a separate read-only archive.
- [x] Add keyboard search for tools and proofs, a responsive navigation row, editable criteria checks and a fee breakdown in the draft form.
- [x] Tie each replay step to its evidence and receipt. Keep superseded evidence out of earlier submissions and show the payout only at settlement.
- [x] Check the production build on desktop Chrome and mobile Firefox with accessibility checks. Run `npm run test:ui` in `web` with `RUBRIC_BROWSER_URL` pointing to an Onyx-configured build. The walkthrough does not sign transactions.

## 15 December 2026 (IST) / V24 workflow and proof checks

- [x] Route landing and practice links to the configured realm, preserve V1 deep links and distinguish local practice from a signed transaction.
- [x] Display the realm cap, fee, storage reserve and inspection requirements. Preserve drafts and hash images locally.
- [x] Keep revision history in task and certificate APIs and avoid new automatic jobs for held or final work.
- [x] Check transfers, quorum events, reviewer decisions, revisions and team shares in portable proofs and replay.
- [x] Run two signed QA agent jobs. Compare content and wallet identity separately.
- [x] Test two milestones, team acceptance, selection, revision, invitation, verifier votes, dispute and reviewer settlement on Onyx. [Receipts](README.md#verified-onyx-testnet-transactions).
- [x] Confirm a full pre-submission panel cancellation refund on Onyx and remove temporary QA privileges.
- [x] Open a separate [timed panel dispute](https://rubric-protocol-gnoland.vercel.app/v24/proof/e9a499ab4a696b75b8ef3d2fb387c47b) on Onyx and verify funding, work, proposal, challenge and both commitments against the public RPC.
- [x] Show panel membership, a chain-based countdown and vote receipts in the explorer. Check the quorum, decision and receipt history in TypeScript and Python. Recover earlier reveals near settlement and check Onyx bank transfers before verifying a payout.
- [x] Verify both live reveals after the 12-hour commit window, the decision transcript and both transfers. The worker received 98,000 ugnot and the fee recipient received 2,000 ugnot.
- [x] Use a five-minute commit phase in the V25 test build. Read the terms before funding, recheck chain time before signing and preserve older panel proofs.
- [x] Run the real five-minute clock with signed calls on a local validator, reject early reveal and verify majority settlement, all nine events and the worker balance. [Results](TEST_REPORT.md#15-december-2026-ist--five-minute-test-panel).
- [x] Deploy V25 separately at Onyx block 1,871,960, verify the 300-second window, Gemini proposal, two votes and [payout at block 1,872,153](https://rpc.onyx.testnets.gno.land/tx?hash=0x68c167d8b1a666f0a4c9ab9cc70ae3a20bdde00ba5115a2afac3ac38f04c3aee). V24 stays on its original terms.
- [x] Separate receipt lag from verifier heartbeat and bound scheduled recovery on both realms.
- [x] Confirm the [recovery run](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49463692849) reached both chain heads and link telemetry directly to the monitor.
- [x] Run the hosted V24 flow using two dedicated Adena QA profiles. Verify the [Gemini payout](https://rubric-protocol-gnoland.vercel.app/v24/proof/a42395a0b7c94dcd8500fcd9613397c6) and use it as the live example on the homepage and practice page.
- [x] Recheck the V1 and V24 proof archive and the desktop and mobile verification controls. [Development report](TEST_REPORT.md#15-december-2026-ist--hosted-v24-workflows).

## 15 December 2026 (IST) / Dual-realm engineering audit

- [x] Connect V24 workflows, milestones, revisions, quorum, evidence recovery, teams, agent jobs, the developer tools and wallet-bound activity to the deployed realm.
- [x] Keep profiles, session cookies, evidence, receipts and webhooks separate. Test cross-realm replay rejection.
- [x] Add opt-in V24 routes to the TypeScript and Python clients. Retain original public endpoints and historical receipts.
- [x] Reject incomplete exports and duplicate receipt entries. Preserve multiple distinct events in one transaction.
- [x] Route inspection requests to manual review when required evidence cannot be evaluated. Recheck saved verdicts before retries.
- [x] Add independent V24 receipt indexing and bounded optional queue recovery. Keep the shared verifier budget.
- [x] Verify public GitHub delivery for both realms, wire issue tracking, respect event preferences and provide notification pause and resume controls.
- [x] Restore shared search terms and transaction hashes after reload, carry the circuit title search into Proof Explorer and test both routes.
- [x] Apply category filters consistently to protocol aggregates and timing. Check micro-GNOT rounding on SQLite and PostgreSQL.

The deployed V24 contract remains unchanged. [API configuration and boundaries](API.md#selecting-an-onyx-realm) cover scheduled retries and optional GitHub deliveries.

## 15 December 2026 (IST) · V24 follow-up

- [x] Confirm the digest-only visual submission enters manual review without an automatic payment.
- [x] Match the original image, record the owner-approved Adena ruling and verify both transfers on Onyx.
- [x] Disable the temporary reviewer, return the unused test balance, and verify the account and role.
- [x] Include the fifth proof in both archive views and check the held and settled receipts in Chrome and Firefox.
- [x] Test authorization, evidence replay and settlement accounting in the offline regression suite.

See the [Onyx test results](TEST_REPORT.md) and [full transaction index](README.md#verified-onyx-testnet-transactions). The candidate and deployment entries below describe the earlier release.

## 14 December baseline

> Historical snapshot. See [current validation](TEST_REPORT.md) and [deployment procedure](DEPLOYMENT.md) for the current measurements, flags and authorization gates. Public uploads now default to read-only checks and start paused.

Started: 2026-12-14
Completed (Engineering Release): 2026-12-14
Baseline commit: `5f3cb99d3b8c39c2a77644fdf8175c41696b64c5`
Target Production URL: https://rubric-protocol-gnoland.vercel.app/ (Deployment `dpl_33ACg7kmn8oawieqFuH7fN3qLroT`)
Approved Legacy Onyx Realm: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit`
Public Candidate Namespace: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v24`

## Phase & Task Tracker

| Phase / Workstream | Existing Implementation | Implemented Upgrades | Status | Key Modified / Created Files | Integration Status | Test Results | Deployment Status | Acceptance Evidence | Remaining Blockers |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P0-1 · Phase 1 Audit | Baseline audited | Audited all modules, APIs, contracts, DB, live endpoints | Completed | `FINAL_ENGINEERING_TRACKER.md` | Verified | 12 Gno, 172→186 TS, 4→5 Py | Baseline active | Health + RPC verified | None |
| P0-2 · Phase 2 Onyx V24 Deployment | `--check` only | Verified balance (`27.1043 GNOT`), `v24` absent, local candidate cost (`10.0508 GNOT`), dynamic version detection | Preflight & Local Verified / Public Broadcast Deferred | `scripts/deploy-realm.sh`, `web/lib/server/chain.ts` | Local validator live | `test-quorum-stack.sh` exit 0 | `v24` absent on `onyx-1`; legacy active on Vercel | Live Onyx RPC & local deploy | Owner passphrase / signed tx approval |
| P0-3 · Phase 3 Contract Workflows | All 20 in `proofcircuit.gno` | Verified all 20 primitives, escrow invariants & signed validator flows | Completed | `realm/proofcircuit.gno`, `web/components/BountyWorkflows.tsx` | Full local validator E2E | `gno test` 12/12; `test-quorum-stack.sh` exit 0 | Local `proofcircuit/v2` | Signed E2E outputs | V24 public activation |
| P0-4 · Phase 4 Verifier Network | `/api/v2/quorum` read | `verifier_profiles`, `verifier_jobs`, `/api/v2/verifiers`, `/verifiers` UI, `verifier-runner.ts` | Completed | `web/lib/server/verifiers.ts`, `web/app/api/v2/verifiers/route.ts`, `web/components/VerifierControlCenter.tsx`, `web/app/verifiers/page.tsx`, `web/scripts/verifier-runner.ts` | End-to-end API + UI | Vitest + Playwright Chrome/FX | Live on Vercel (`/verifiers`) | HTTP 200 + lease recovery | Genuine multi-operator keys in prod |
| P1-5 · Phase 5 Multi-Provider AI | Gemini + Anthropic | Unified `AIProviderAdapter` + Ollama + OpenAI-compat + Deterministic + Circuit Breakers + Cache + Pit Wall Lab | Completed | `web/lib/ai/*`, `web/app/api/v2/ai/providers/route.ts`, `web/app/pit-wall/page.tsx` | Pit Wall + API | `orchestrator.test.ts` 6/6 + Playwright | Live on Vercel (`/pit-wall`) | Agreement & outage tests | Low local RAM (`~716 MB`) keeps Ollama opt-in |
| P1-6 · Phase 6 Fraud & Collusion Engine | Basic overlap count | Components, communities, cycles (2..4), HHI, reciprocity, 3-shingle Jaccard, MAD/IQR/robust z-score, `/api/v2/risk` | Completed | `web/lib/fraud/*`, `web/app/api/v2/risk/route.ts`, `scripts/evaluate-isolation-forest.py` | Safety Car + Telemetry | `fraud-and-reputation.test.ts` 4/4 + synthetic IF | Live on Vercel (`/api/v2/risk`) | Cycle & z-score tests | Insufficient real fraud corpus (no ONNX in prod) |
| P1-7 · Phase 7 Wallet Relationship Graph | None | Interactive SVG zoom/pan graph, node/edge inspection, filters, coverage warnings, accessible table | Completed | `web/components/SafetyCarGraph.tsx`, `web/app/safety-car/page.tsx` | Connected to `/api/v2/risk` | Playwright Chrome/FX WCAG A/AA | Live on Vercel (`/safety-car`) | SVG + accessible table pass | None |
| P1-8 · Phase 8 Universal Evidence v2 | Partial inspectors | Canonical Manifest v2 across CSV, XLSX (no macros/external links), JSON, PDF (scanned detect), Notebooks | Completed | `web/lib/artifact-data.ts`, `web/lib/pdf-artifact.ts`, `web/lib/workbook-artifact.ts`, `web/lib/v2-evidence.ts`, `web/app/workbench/page.tsx` | Evidence Lab + Workbench | `evidence-and-agents.test.ts` + `test-artifact-browser.mts` | Live on Vercel (`/evidence`) | PDF/XLSX/CSV/JSON checks | None |
| P1-9 · Phase 9 Browser OCR & Vision | Windows-only PS1 | Offline `tesseract.js@7.0.0` Web Worker OCR + `/api/v2/vision` consent-gated Gemini Vision | Completed | `web/lib/ocr-browser.ts`, `web/public/ocr/worker.min.js`, `web/app/api/v2/vision/route.ts`, `web/next.config.ts` | Evidence Lab (`/evidence`) | `browser-v2-smoke.mjs` Chrome OCR | Live on Vercel (`/evidence`) | Real Web Worker OCR + 0 CSP errors | Free daily quota for Gemini Vision |
| P1-10 · Phase 10 Safe Website / REST / Browser | Basic HTTP check | `remote-guard.ts` IPv4/IPv6 SSRF + DNS checks, `inspect-remote-evidence.mts`, `inspect-browser-evidence.mts` | Completed | `web/lib/server/remote-guard.ts`, `web/scripts/inspect-remote-evidence.mts`, `web/scripts/inspect-browser-evidence.mts` | Local CLI + Evidence Lab docs | Verified live against Vercel prod | Local isolated runner (`₹0` policy) | Pinned TLS & Chromium axe pass | Serverless Chromium sandbox omitted on Hobby tier |
| P1-11 · Phase 11 Advanced GitHub Integration | Public webhook & issue | Subscriptions table + `/api/v2/github/subscriptions` + evidence snapshot refresh + notifications + health UI | Completed | `web/lib/server/github-evidence.ts`, `web/app/api/v2/github/subscriptions/route.ts`, `web/app/api/v2/github/events/route.ts`, `web/components/GitHubActivity.tsx` | Developer Hub + API | `publicRepoSnapshot` + HMAC webhook tests | Live on Vercel | HTTP 200 + private status shown | Private GitHub App credentials externally blocked |
| P1-12 · Phase 12 Autonomous Agent Automation | Basic directory | 6 reference agents, 4-stage unsigned pipeline, `agent_jobs`/`agent_executions`, `/api/v2/agents/jobs`, `run-agent-pipeline.ts` | Completed | `web/lib/agents/pipeline.ts`, `web/app/api/v2/agents/jobs/route.ts`, `web/app/garage/page.tsx`, `web/scripts/run-agent-pipeline.ts` | Agent Garage (`/garage`) | `evidence-and-agents.test.ts` + Playwright | Live on Vercel (`/garage`) | Queue leases & timeline | None |
| P2-13 · Phase 13 Evidence Availability & Replication | Basic recovery | `evidence_manifests`, hash-verified archive export/import, `IpfsStorageAdapter` (public-only) | Completed | `web/lib/server/replication.ts`, `web/app/api/v2/evidence/manifests/route.ts` | Evidence Lab + API | Archive tamper & private checks pass | Live on Vercel (`/api/v2/evidence/manifests`) | Integrity + privacy checks pass | External Kubo/IPFS daemon optional local node |
| P2-14 · Phase 14 Advanced Reputation | Simple counts | `reputation-v2` (diversity + Laplace low-sample neutrality + reviewer objective/subjective reliability) | Completed | `web/lib/reputation.ts`, `web/lib/server/passport.ts`, `web/app/api/v2/podium/route.ts`, `web/app/passport/[wallet]/page.tsx`, `web/app/podium/page.tsx` | Passport + Podium + API | `fraud-and-reputation.test.ts` + HTTP 200 | Live on Vercel | Verified APIs & pages | None |
| P2-15 · Phase 15 Advanced Analytics | Simple summary | 5-pillar Telemetry (Protocol, AI, Agents, Risk, Infra latency) with date & category filters | Completed | `web/app/api/v2/metrics/route.ts`, `web/app/telemetry/page.tsx` | Telemetry (`/telemetry`) | HTTP 200 + Postgres queries + Playwright | Live on Vercel (`/telemetry`) | Live Onyx analytics JSON | None |
| P2-16 · Phase 16 Frontend Polish | 16 existing pages | 7 racing telemetry visualizations + Safety Car SVG graph (`Visualizations.tsx`), navigation & unified search links | Completed | `web/components/Visualizations.tsx`, `web/app/circuit-ui.css`, `web/app/layout.tsx`, `web/components/Circuit.tsx` | Across all modules | Chrome 1440px + Firefox 390px WCAG A/AA | Live on Vercel | 0 overflow + 0 axe violations | None |
| P3-17 · Phase 17 DB & Backend Reliability | Core schema | 9 additive tables + indexes + atomic transactions + leases (`storage-ops.ts`) under advisory lock | Completed | `web/lib/server/storage.ts`, `web/lib/server/storage-ops.ts` | Neon Prod + Local Postgres | 35/35 Postgres tests + `pg_dump` 29 tables | Migrated safely on Neon | Zero data loss | None |
| P3-18 · Phase 18 Security Hardening | Baseline CSP/auth | IPv4/IPv6 SSRF, CSP WASM OCR worker scoped, prompt-injection agent, timing-safe HMAC, 0 audit vulns | Completed | `web/lib/server/remote-guard.ts`, `web/next.config.ts`, `web/lib/ai/agents.ts` | Runtime + CI | `npm audit` 0 high; `gitleaks` 0 leaks | Live on Vercel | Verified scans + headers | Historical CoinGecko token revocation requires owner |
| P3-19 · Phase 19 Disaster Recovery | Neon backup script | Rehearsed verifier/agent lease loss, AI outage fallback, archive restore & `DISASTER_RECOVERY.md` | Completed | `web/scripts/verify-recovery.ts`, `docs/DISASTER_RECOVERY.md` | Isolated SQLite/Postgres | All 4 DR drills passed (`<250ms`) | Documented | Drill JSON output | None |
| P3-20 · Phase 20 Performance Benchmarks | `bench-index.ts` | 120-task indexing/analytics/graph/CSV benchmark + dynamic worker lazy-loading | Completed | `web/scripts/bench-performance.ts`, `docs/PERFORMANCE_BENCHMARKS.md` | Isolated Node | `bench-performance.ts` exit 0 | Bundled & measured | Timings & memory footprint | None |
| P3-21 · Phase 21 SDKs & Native Gno | Basic TS/Py/Gno | Retry/timeout TS+Py SDKs covering all v2 endpoints + 4-scenario native Gno consumer + Gno test | Completed | `web/lib/agent-sdk.ts`, `sdk/python/rubric_client.py`, `sdk/python/test_rubric_client.py`, `examples/native-consumer/*`, `scripts/test-native-consumer.sh` | Compiled & tested | Python 5/5; Gno consumer 2/2 | Repo ready | `gno test` + `unittest` | Public consumer deployment awaits V24 Onyx |
| P3-22 · Phase 22 Comprehensive Testing | 172 TS, 12 Gno, 4 Py | Added 14 new Vitest tests, 1 Python test, 2 Gno consumer tests, OCR + v2 Playwright suite | Completed | `web/lib/ai/orchestrator.test.ts`, `web/lib/fraud/fraud-and-reputation.test.ts`, `web/lib/evidence-and-agents.test.ts`, `web/scripts/browser-v2-smoke.mjs` | CI + Local + Live | 186/186 TS (+7 skipped), 12+2 Gno, 5 Py, 35 PG, 5/5 browser | Verified | Exit 0 on all runs | None |
| P3-23 · Phase 23 Production Integration | Existing deploy | Upgraded Vercel deployment preserving Neon records, legacy Onyx & historical payout | Completed | Vercel production build (`web/`) | Live Neon + Onyx RPC | 10/10 HTTP 200; 5/5 Chrome/FX suites | Live `https://rubric-protocol-gnoland.vercel.app` | Live headers, DB, browser pass | Legacy realm active until V24 deploy |
| P3-24 · Phase 24 Technical Docs | Existing docs | Created 10 deep docs + updated root docs, `API.md`, `SECURITY.md`, reports | Completed | `docs/*.md`, `README.md`, `ARCHITECTURE.md`, `API.md`, `SECURITY.md`, `TESTNET_DEPLOYMENT.md`, `DEVELOPMENT_REPORT.md`, `TEST_REPORT.md` | Cross-linked | Markdown accurate & verified | Repository docs | Inspected file paths | None |
| P3-25 · Phase 25 GitHub Release | `5f3cb99` | Gitleaks verified, incremental commits & push to `AtharvDhiman/rubric-protocol-gnoland`, CI check | Pending Final Step | — | GitHub `main` | Clean `gitleaks` 0 leaks | Pending push | — | Complete right after Phase 27 file |
| P3-26 · Phase 26 Acceptance Criteria | — | All 38 criteria audited honestly (`local` vs `public` vs `externally blocked`) | Completed | `FINAL_ENGINEERING_REPORT.md` | Audited | Backed by concrete tool output | Live Vercel + Repo | Listed in report | Public Onyx V24 + Private GH + CoinGecko revoke |
| P3-27 · Phase 27 Final Engineering Report | — | Complete 21-section engineering release report written & checked | Completed | `FINAL_ENGINEERING_REPORT.md` | Complete | Matches observed outputs verbatim | Repository root | Report created | Commit & push in Step 25 |
