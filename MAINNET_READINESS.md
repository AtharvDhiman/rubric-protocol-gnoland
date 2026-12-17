# Proof Circuit mainnet deployment · 17 December 2026 IST

The [mainnet realm](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) uses the same deployer and unversioned path as the original Onyx package. Use the [mainnet circuit](https://rubric-protocol-gnoland.vercel.app/mainnet/circuit) for real GNOT or [Onyx V25](https://rubric-protocol-gnoland.vercel.app/v25/circuit) for test GNOT.

## Limited mainnet rollout

The [limit transaction](https://rpc.gno.land/tx?hash=0x29283E5676C5231BB607519C0A341A56F75D953773EDDB7922C42E731111E5ED) opened contract deposits at block 2,340,170 with a 0.1 GNOT cap. The [website readiness check](https://rubric-protocol-gnoland.vercel.app/api/mainnet/circuit/health) also requires a working signer, matching authority, a funded fee reserve and a remaining attempt for a new bounty.

The automatic verifier handles standard escrows. [Independent review and workflows](docs/mainnet-workflows.md) use separate Adena signatures. A signed approval pays immediately with a 2% fee. A rejection refunds the poster. A hold needs manual review. The poster can reclaim open escrow at the deadline, or unresolved submitted or held escrow seven days later. Gas and storage deposits can exceed the bounty. Confirm the actual quote in Adena.

Set the dedicated verifier credentials as production secrets only. Keep the admin wallet offline from the website. The shared ceiling is cumulative. RUBRIC_MAINNET_ATTEMPT_LIMIT defaults to 3 and supports 0 through 11. One attempt funded the first verified payout. A [1.9 GNOT transfer](https://rpc.gno.land/tx?hash=0x66C09250EC981DFFC4AC37EB3D769613C237594B03725B80D24DAC799ABC5513) raised the verifier reserve to 2.7083 GNOT at block 2,342,103. The approved ceiling of 11 leaves 10 additional attempts at that point. Read attemptsLeft and fundedAttempts on the health endpoint for current capacity. Lowering the ceiling does not clear any rows. Each attempted verdict or hold consumes one permanent database slot before signing. The maximum is 0.02 GNOT gas plus 0.25 GNOT storage per attempt. Never clear the ledger or roll it back to retry a transaction. Check the chain first. The contract itself does not enforce the service budget.

To stop hosted signing, set `RUBRIC_MAINNET_AUTOPAY=disabled` and redeploy. Monitor-only indexing can continue with `RUBRIC_MONITOR_MAINNET=index`. Rotating a compromised verifier or pausing contract deposits requires a separate administrator transaction. Recheck all outstanding escrows before changing operators.

## Live monitoring

The [read-only mainnet view](https://rubric-protocol-gnoland.vercel.app/mainnet) displays escrow totals separately from the activation storage deposit. The [public overview API](API.md#mainnet-overview) reads directly from the pinned mainnet realm. Neither route signs transactions.

With the web dependencies installed, run `node scripts/mainnet-readiness.mjs` from the repository root for a read-only inventory of public roles, limits, escrow and the verifier's gas reserve. Exit code 2 is expected with deposits paused or without a proposed roster. Exit code 1 indicates a failed check. The inventory does not authorize a launch or establish independent custody of operator keys.

## Verified mainnet deployment

| Check | Observation |
| --- | --- |
| Network and realm | `gnoland-1` · `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit` |
| Source | [Realm at 2e2601d5](https://github.com/AtharvDhiman/rubric-protocol-gnoland/tree/2e2601d5e8e66bf854e8e00867051dc0a184bca1/realm), staged with the public path, deployer as admin, paused bootstrap and 43,200-second panel commitment |
| Signed simulation | 69,013,642 gas at height zero, with no broadcast hash |
| [Upload receipt](https://rpc.gno.land/tx?hash=0x936D22128574E1DC6E95E8753E7F51FC8CD30B7BF8EFD946983ACC515ED8B6C9) | [Block 2,331,374](https://rpc.gno.land/block?height=2331374), transaction index 1, 16 Dec 18:37:20 UTC (17 Dec 00:07:20 IST) |
| [Execution](https://rpc.gno.land/block_results?height=2331374) | Success, 69,013,632 of 86,000,000 gas, 0.1 GNOT fee, 10.5 GNOT storage cap |
| [GPAS verdict](https://gpas.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) | Passed on 16 December at 18:37:25 UTC. |
| [Activation receipt](https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D) | [Block 2,332,292](https://rpc.gno.land/block?height=2332292), transaction index 0, 16 Dec 19:37:26 UTC (17 Dec 01:07:26 IST). The approver referenced the exact path and upload height. |
| [Storage deposit](https://rpc.gno.land/block_results?height=2332292) | 101,135 bytes at 100 ugnot per byte. The event and `vm/qstorage` both reported 10.1135 GNOT. The separate upload fee was 0.1 GNOT. |
| Initial contract state | At height 2,332,311 the realm was callable with new deposits paused. All task counters and escrow totals were zero. The admin, verifier and fee recipient were still the deployer. The workflow and quorum versions were `rubric-workflow-v1` and `rubric-quorum-v1`. |
| Public views | [Overview](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit), [bounties](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit:bounties) and [actions](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit$help) all returned HTTP 200 and displayed the expected content. |

The bytes of both staged files matched the upload. These SHA-256 digests identify the files.

```text
7a855104e71e01baea848a97e8311242762d7c8fb9382e8fcbd6dacf1c3a880e  gnomod.toml
230a0bf479a8b9b371cf9d617c4a44194b1dbc647a6263094ffef3e948044f3d  proofcircuit.gno
```

Run `node scripts/verify-mainnet.mjs` or select **Verify mainnet** in [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof#mainnet). Both use the official RPC. Neither requires a wallet. The receipt is permanent, while the pause status can change.

## Historical preflight and test evidence

- [x] Gno CLI v1.8.1 and synced official RPCs. Encrypted deployer key name matches `g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda`. No passphrase was read.
- [x] At mainnet height 2,325,895 the target path was absent and the balance was 0 ugnot. Exit 2 blocked deployment. The 10.5 GNOT cap plus the 0.1 GNOT fee requires 10.6 GNOT before separate management calls.
- [x] An isolated Gno v1.8.1 validator rejected the old 10 GNOT cap. With the unversioned namespace, 12-hour vote commitment and paused bootstrap, the local upload used 81,147,306 of 86,000,000 gas. The 101,135-byte deposit cost 10.1135 dev GNOT. Including the fee, the disposable account went from 12 to 1.7865 dev GNOT.
- [x] Onyx read at height 1,858,354 reported 27,104,300 test ugnot and an absent `proofcircuit/v24`. Exit 0 establishes read-only readiness. Test coins cannot satisfy the mainnet check.
- [x] Local signed package simulation, deployment, paused startup, admin initialization, independent reviewer and quorum registration, contract queries and escrow workflows. Storage on the local v24 upload was 9,879,000 ugnot. Public cost must be simulated afresh.
- [x] Build-time public configuration checks, read-only mainnet app guard, signed local test suite and an independently rehashed historical Onyx payout.

## Pending gates

- [ ] Verify the handling and revocation of the historical credential-like item documented in [security notes](SECURITY.md). Rehearse operator recovery and review the final exact diff.
- [x] Verified funded preflight, mainnet simulation, transaction inclusion and GPAS approval. See the [Onyx V25 payout](https://rubric-protocol-gnoland.vercel.app/v25/proof/6d8f3be8458c463e87a318e2d11e3d96) for the separate Adena demo.
- [x] Confirmed activation, callable package and paused bootstrap, then verified the separate deposit limit change.
- [ ] Confirm distinct operators, reviewer custody, fee recipient, incident response and verifier availability before accepting escrow.
- [x] Reconciled [the first mainnet payout](https://rubric-protocol-gnoland.vercel.app/mainnet/proof/702d950439034efc8ab51faa09479b03) and tested the ledger upgrade on PostgreSQL without resetting previous reservations.
- [ ] Before relying on real funds, obtain independent review. The internal review cannot certify unrestricted production use.
