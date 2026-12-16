# Historical release checklist · 14 December 2026

For the 17 December mainnet deployment and current deposit controls, see the [release record](../MAINNET_READINESS.md). The following checklist records the earlier local review.

**Local candidate reviewed. Public rollout blocked.** The previous Onyx contract remains active at its original path. A successful local v24 test does not upgrade that contract. Keep the production proof URL and its database scope intact.

## Release notes

- The candidate enforces stricter adjudication roles and confidence limits. A consuming realm can check the actual worker with the task and evidence commitments.
- Signed sessions, evidence recovery, model comparison, verifier retries, agent job leases and subscription updates now check the relevant owner or authorization. Only a matching confirmed chain decision can establish settlement.
- Both storage engines add a nullable manifest owner. Legacy private rows remain restricted when ownership is unknown. Old unbound, unsigned verification jobs require manual review. Do not rewrite signed proof history.
- The racing UI now surfaces wallet rejection, network changes, consent, simulated results and recovery. Long model names and wallet identifiers wrap on phones. Graph controls support keyboard inspection.
- The public deployment script defaults to a non-spending check, protects the original Onyx namespace, verifies chain, key, gas and storage constraints and starts public packages paused. Mainnet web writes remain disabled.
- The [file inventory](RELEASE_INVENTORY.csv) distinguishes changes from the three pre-existing local files. No tracked file was removed. Inventory checks cover paths, text markers and review surfaces. Assertions and limitations are in the [audit](FINAL_AUDIT_REPORT.md).

## Local gates

- [x] Escrow accounting, role restrictions, conflict review, release, refund, recovery and consumer regression tests.
- [x] AI advisory, retry, injection, schema and unavailable-provider handling with controlled inputs.
- [x] Clean install, lint, type check, unit tests, isolated Postgres, Python SDK, Gno format and lint, signed dev workflow and production builds.
- [x] Desktop and mobile browser runs, accessibility checks, artifact inspection and signed API challenges. Verified historical Onyx proof through public reads.
- [x] Checked all local Markdown references, HTTP reachability, diff whitespace and the non-ignored snapshot for credential signatures.
- [x] Public preflight ran on both networks. Mainnet produced the expected insufficient-funds block.
- [x] Reviewed [security boundaries](../SECURITY.md), [release tests](../TEST_REPORT.md), [progress](DEVELOPMENT_PROGRESS.md) and the [mainnet runbook](../DEPLOYMENT.md).

## Public release gates

- [ ] Establish whether the old credential-like example was ever valid and verify revocation where applicable. Obtain a separate review before entrusting real assets.
- [ ] Recheck operator custody and independent role addresses. Before claiming new live behavior, run a separately authorized v24 testnet deployment, genuine Adena transaction flow and provider-backed adjudication within authorized free quota. Capture receipts at each step.
- [ ] Follow the [mainnet checklist](../MAINNET_READINESS.md). Recheck the same deployer balance after funding. Simulation requires the owner. Each broadcast requires explicit authorization. Maintain the pause until bootstrap, operators, reviewer, verifier availability and safe limits are verified.
- [ ] Before an authorized web rollout, back up the database, verify the target configuration, review the exact staged changes, run hosted CI and validate the deployed revision and original proof. Preserve a rollback path.
- [ ] Verify private eligibility and submission state separately. The [submission packet](../HACKATHON_SUBMISSION.md), [DoraHacks copy](../submission/DORAHACKS_SUBMISSION.md), [demo script](../DEMO_SCRIPT.md) and [judge quick start](../HACKATHON_DEMO.md) are local drafts. Use only actual deployment and recording links once they exist.

## Recommended commits

Review and stage only intended paths. Keep the existing AUDIT_REPORT.md, HACKATHON.md and HACKATHON_EXECUTION_STATUS.md changes separate.

1. `fix(realm): bind consumer payouts and enforce adjudication roles`
2. `fix(server): protect evidence, leases and signer decisions`
3. `fix(web): guard Adena sessions and make review tools accessible`
4. `test(release): verify signed workflows, SDK proofs and deployment gates`
5. `docs: record release evidence, deployment steps and submission drafts`

For a squash commit use `fix: harden Proof Circuit escrow, evidence, wallet and deployment checks`.
