# Mainnet readiness · 14 December 2026

The [runbook](DEPLOYMENT.md) is the current procedure. The public application serves the [original Onyx package](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit). Review the [test evidence](TEST_REPORT.md) and [security boundaries](SECURITY.md) before release.

## Verified without public spending

- [x] Gno CLI v1.8.1 and synced official RPCs. Encrypted deployer key name matches `g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda`. No passphrase was read.
- [x] Mainnet read at height 2,283,383 reported 0 ugnot and an absent path. Exit 2 correctly blocks upload. The current cap plus fee reserves 10.1 GNOT before separate management calls.
- [x] Onyx read at height 1,858,354 reported 27,104,300 test ugnot and an absent `proofcircuit/v24`. Exit 0 establishes read-only readiness. Test coins cannot satisfy the mainnet check.
- [x] Local signed package simulation, deployment, paused startup, admin initialization, independent reviewer and quorum registration, contract queries and escrow workflows. Storage on the local v24 upload was 9,879,000 ugnot. Public cost must be simulated afresh.
- [x] Build-time public configuration checks, read-only mainnet app guard, signed local test suite and an independently rehashed historical Onyx payout.

## Pending gates

- [ ] Verify the handling and revocation of the historical credential-like item documented in [security notes](SECURITY.md). Rehearse operator recovery and review the final exact diff.
- [ ] Confirm authorized testnet deployment, activation, fresh separate-account Adena signing and semantic-provider verification for the candidate if this path is used.
- [ ] Obtain sufficient authorized mainnet resources for upload, storage and role calls. Recheck live fees, balance, exact package path, simulation, code revision and operator approval.
- [ ] Confirm real upload receipt, callable package and paused bootstrap. Confirm distinct operators, reviewer custody, fee recipient, incident response and verifier availability before accepting escrow.
- [ ] Keep hosted mainnet writes off. Confirm any separately approved web deployment, database backup and first-block indexing. Verify the old proof and all new receipts on their respective networks.
- [ ] Before relying on real funds, obtain independent review. The internal review cannot certify unrestricted production use.
