# Smart contracts

The Gno realm owns all deposits and balances. Posters call `Seal` or `SealWithChallenge` with a criteria digest, deadline and exact GNOT transfer in the same transaction. The funded bounty starts in `OPEN`. The worker calls `SubmitWork` with a submission digest. Full human-readable evidence lives off-chain and is bound to the realm by SHA-256 commitments.

| Starting state | Action and authority | Result |
| --- | --- | --- |
| New | Poster calls `Seal` or candidate `SealWithChallenge` with exact funds and a future deadline | `OPEN` |
| `OPEN` | A different wallet calls `SubmitWork` before the deadline | `SUBMITTED` |
| `OPEN` | Poster calls candidate `CancelBounty` before the deadline | `REFUNDED`, method `cancel` |
| `SUBMITTED` | Authorized verifier calls `RecordHold` before the review cutoff | `HELD`, escrow remains locked |
| `SUBMITTED` with challenge enabled | Configured verifier calls `RecordVerdict` with an eligible proposal and at least 24 hours remaining | `PROPOSED`, escrow remains locked |
| `PROPOSED` | Losing party calls `OpenDispute` with the original proposal digest and a new challenge digest before the cutoff | `DISPUTED`, escrow remains locked |
| `PROPOSED` | Any wallet calls `FinalizeVerdict` after the challenge cutoff and before the review cutoff | `SETTLED` or `REFUNDED` |
| `HELD` or `DISPUTED` | Authorized independent reviewer calls `RecordVerdict` before the review cutoff | `SETTLED` or `REFUNDED` |
| `SUBMITTED` on the legacy flow | Authorized decision through `RecordVerdict` | `SETTLED` or `REFUNDED` |
| Any eligible unsettled state | Poster calls `Reclaim` after the work deadline for open bounties, or after the seven-day review grace for other states | `REFUNDED`, method `expiry` |

On approval, the realm sends the worker the bounty less a 200-basis-point fee rounded down in micro-GNOT. Rejection, cancellation and expiry return the original amount. Terminal records retain their commitments. Duplicate and unauthorized attempts fail. The candidate bars the original proposal signer, current automatic verifier and both parties from resolving a dispute.

## Reading the realm

The candidate exposes a native Gnoweb overview, `:bounties` and `:bounties/<offset>`, `:bounty/<id>` and `:wallet/<address>`. The individual bounty links participants, commitments, deadlines and settlement status. The wallet view reports raw on-chain figures. Use `:config`, `:stats`, `:task/<id>`, `:list/<offset>` and `:reviewer/<address>` for machine-readable queries. These read paths need no Adena session or web database.

The public Onyx deployment uses the earlier contract. It supports immediate eligible AI verdicts, independent holds and expiry refunds. Its signed public review notes and dispute requests are audited off-chain. The challenge window, operator-independent dispute settlement, cancellation and expanded native views are tested in the next realm candidate. Deploy that candidate under a new approved package path and keep the legacy realm address for legacy proofs.
