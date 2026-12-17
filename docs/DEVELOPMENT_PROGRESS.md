# Mainnet standard bounties · 17 December 2026 IST

Added explicit mainnet routes for Adena escrow, submissions, expiry refunds, evidence recovery and proof lookup. The service checks the dedicated verifier, its reserve and the contract settings before allowing a new deposit. The first rollout allows three automatic settlement attempts in total with one attempt per bounty, including holds and uncertain broadcasts. A new database constraint enforces both limits across deployments. Onyx V25 keeps its existing routes and signer.

# Mainnet dashboard · 17 December 2026 IST

Added the [mainnet dashboard](https://rubric-protocol-gnoland.vercel.app/mainnet) and [overview endpoint](../API.md#mainnet-overview). The website retains Onyx V25 for bounty transactions. The new view requires no wallet and reports the existing deposit pause. Local Chrome and Firefox checks confirmed both deployment receipts, zero funded bounties at mainnet block 2,339,467, responsive layouts and recovery after a simulated RPC outage. No mainnet transaction was required.

# Mainnet deployment · 17 December 2026 IST

The original Onyx deployer uploaded the paused Proof Circuit package to mainnet at [block 2,331,374](https://rpc.gno.land/block?height=2331374). GPAS passed the package and the [activation transaction](https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D) succeeded at block 2,332,292. The [deployment record](../MAINNET_READINESS.md) documents the initial pause, storage and remaining controls for accepting funds.

Proof Explorer and the CLI verify both receipts and the storage event against the official RPC without a wallet. The hosted bounty flow stays on Onyx V25. Release checks included 520 offline web tests, five opt-in Gemini tests and eleven deployment checks. The [first production release](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49876953156) passed hosted CI, Chrome and Firefox smoke checks and a read-only proof search across all three Onyx releases.

# Release review · 14 December 2026

Baseline `ac909cb` on `main`. Existing user edits in AUDIT_REPORT.md and HACKATHON.md and the untracked HACKATHON_EXECUTION_STATUS.md were preserved. No remote push, public transaction, submission, production configuration change or production database migration occurred in this review.

| Phase | Completed work and evidence |
| --- | --- |
| 1 · Repository review | Enumerated 288 tracked paths plus new files. Reviewed instructions, code, configuration and prior reports. See the [inventory](RELEASE_INVENTORY.csv) and [findings](FINAL_AUDIT_REPORT.md) for scope. |
| 2 · Gno | Restricted roles, confidence and cross-realm delivery binding. 14 realm and 9 consumer tests passed. Signed dev workflows confirmed escrow, disputes, fees, payout and refunds. |
| 3 · AI | Bound assessment retries and votes to the task, rubric, evidence, chain and authorized role. Added adversarial, parser, failure and retry checks. Live provider tests remain opt-in. |
| 4 · API and storage | Corrected archive privacy, ownership, recovery integrity, subscription edits, expiring leases and job identifiers. SQLite suite and 45 isolated Postgres tests passed. |
| 5–6 · App and wallet | Added recovery, explicit consent, mode labels and duplicate-send guards. Fixed long comparison labels and wallet addresses at 390 px and graph keyboard and screen reader behavior. Production-build browser suites passed in Chrome and Firefox. A fresh extension transaction remains untested. |
| 7 · Deployment | Repaired public preflight exit codes and fee, pause and version gates. Validated bootstrap, roles and opening on dev. Final local upload used 79,968,090 gas and 9,879,000 ugnot of storage. Public mainnet check correctly blocked at zero balance. |
| 8 · Security | Tightened pinned HTTPS reads, session and ownership checks, signing policy and consent. Both dependency audits passed. Historical credential status remains unknown. |
| 9 · Tests | Baseline 186 passed, then 236 and finally 243 passed with 7 opt-in skips. Browser, build, signed validator, SDK, recovery and read-only production checks passed. See [commands and limitations](../TEST_REPORT.md). |
| 10 · Performance | Removed per-vote evidence queries, reduced repeated task reads and bounded agent retries. Recorded local synthetic benchmarks. |
| 11 · CI | Clean Linux install from lockfile passed. Workflow checks include signed validator, browser, preflight and formatting. Hosted workflow was not triggered. |
| 12–14 · Documentation | Reconciled deployment and security boundaries, event requirements, submission draft, recording sequence and judge quick start. No confirmation of selection, final video or submission. |
| 15 · Release | Rechecked corrected builds and tests, original Onyx proof and candidate deployment constraints. [Release checklist](FINAL_RELEASE_CHECKLIST.md) separates local results from outstanding public gates. |
