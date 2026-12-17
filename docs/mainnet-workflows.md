# Operating mainnet bounties and reviews

Use the [mainnet dashboard](https://rubric-protocol-gnoland.vercel.app/mainnet) to check the active realm and the [API reference](../API.md#mainnet-escrow-and-review) for request formats. The procedures below describe the website controls. A connected wallet can only perform actions permitted by the deployed contract.

## What has been verified

The [standard bounty](https://rubric-protocol-gnoland.vercel.app/mainnet/proof/702d950439034efc8ab51faa09479b03) settled on `gnoland-1` on 17 December 2026. Its published assessment records Gemini. The signed verdict and bank transfers are independently verifiable on chain.

| Step | Mainnet block | Evidence |
| --- | ---: | --- |
| Creator funded 1,000 ugnot | 2,341,634 | [Seal](https://rpc.gno.land/tx?hash=0xC7DFF10B56EC31EAE02E85C3CB567D88C23FFE6DE639C73C66F67BFCEF4FD922) |
| Worker committed the submission | 2,341,649 | [SubmitWork](https://rpc.gno.land/tx?hash=0xC4D86172D3442B29926FCDA13D5CD95ED140EF3F82C088401728A8DAC7DBB94B) |
| Verifier approved and released escrow | 2,341,657 | [RecordVerdict](https://rpc.gno.land/tx?hash=0xA6E9499A652E714057A00C29DE7A24A16BDDDFB8B9CAE0051E39B0067B4CB474) |

The worker and fee recipient shared one address in this test. That address received separate credits of 980 ugnot for the worker and 20 ugnot for the protocol. Gas and storage are separate. To repeat the read-only settlement check from the repository root, run `node scripts/verify-mainnet-payout.mjs`.

The manual review and Workflow Garage controls have automated tests. Local browser checks read the real settled bounty through the mainnet workflow API. **No new live mainnet manual verdict, team payout, milestone settlement, panel vote or quorum payout was verified in these checks.** An Onyx receipt proves activity only on Onyx.

## Before requesting any signature

1. Check that Adena shows `gnoland-1`. Match the realm to `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit` and the RPC to `https://rpc.gno.land`. The original Onyx realm has the same path.
2. Check [deployment state](https://rubric-protocol-gnoland.vercel.app/api/mainnet/deployment) and refresh the bounty. A live package may still have paused deposits. Existing escrow can remain actionable while funding is blocked.
3. Compare the wallet's caller, method, arguments, send amount and final fee with the preview. The current website caps a bounty or entire milestone project at 0.1 GNOT. It estimates 0.022 GNOT for gas and sets a storage ceiling of 1 GNOT for funding or 0.5 GNOT for other wallet calls. These ceilings can exceed the reward. Review actual charges in Adena.
4. Keep private keys, passwords and recovery words out of all evidence and forms. Submitted work, applications, reasons and decisions can be public. Keep a copy of the exact criteria and evidence before signing.

## Standard AI and independent review

Open [Race Control](https://rubric-protocol-gnoland.vercel.app/mainnet/circuit). The [health check](https://rubric-protocol-gnoland.vercel.app/api/mainnet/circuit/health) reports the remaining cumulative signing allowance and how many attempts the verifier can currently fund. Check `fundingError` before creating a bounty. A displayed attempt is shared and cannot be reserved by a visitor. A failed or uncertain broadcast can consume an attempt.

1. The creator seals the criteria and escrow. A different wallet submits the work. Published evidence must match the on-chain hashes. The server signer is restricted to qualifying standard submissions.
2. An accepted automatic verdict settles immediately. A rejection refunds the creator. A referral moves the bounty to `HELD` and leaves the funds locked.
3. Open [Review](https://rubric-protocol-gnoland.vercel.app/mainnet/circuit?view=review) with an authorized reviewer. Check the current work, criteria, public hold reason and original hold receipt. The admin, verifier, fee recipient, poster, worker and referring wallet cannot resolve that standard hold through this interface.
4. If a hold receipt or reason is missing, use **Restore hold evidence** with the original public reason or confirmed `RecordHold` hash. **Check existing hold** only checks and republishes existing evidence.
5. Enter a finding and reason for every clause, then a summary. Select **Preview mainnet decision**. Passing every clause pays the worker less the 2% protocol fee. Any failed requirement refunds the creator. If the evidence is insufficient for a ruling, leave the bounty on hold. A signed human decision settles immediately and consumes no AI attempt.
6. Confirm the resulting transaction and transfers in [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/mainnet/proof). A signed decision can appear on chain before its public explanation is indexed.

## Workflow Garage

Use `/mainnet/workflows` for manual workflows. Open a specific bounty with `?id=<bounty-id>` or a milestone project with `?project=<project-id>`. The **Check reviewer access** form accepts a public address without connecting a wallet. A valid grant does not guarantee availability or assign that reviewer exclusively.

Before funding, arrange an independent reviewer. The funding check requires an active grant and checks role conflicts, current terms, available funds and unused IDs. Quorum funding additionally checks the three nominated verifier registrations. The selected reviewer address is used for this check and is not sealed as an exclusive reviewer. A participant who later works on the bounty cannot independently review it. The automated standard signer does not decide these workflows.

| Workflow | Operator procedure |
| --- | --- |
| Applications and invitations | The creator selects a pending applicant or enters an invited worker's address and reservation expiry. The worker must accept and submit before expiry. An accepted reservation protects the worker until release or expiry. |
| Team payout | Enter two to five unique worker addresses and their net shares. Shares must add up to the exact escrow less the rounded-down fee. Every member must accept before the first listed worker can submit. Check each recipient in the settlement transfers. |
| Milestones | Create two to six stages. Sequential deadlines must increase. Open each stage by its own bounty ID. For sequential release, the preceding stage must reach `SETTLED`. A refund does not unlock the next stage. |
| Independent revisions | For a non-challenge manual submission, an authorized independent reviewer places the work on hold. If revisions were sealed, the reviewer may request an allowed change. The worker submits new evidence before the revision cutoff. The reviewer decides the revised work. An unanswered request allows only rejection after the revision cutoff and before review closes. |
| Verifier quorum | Three registered verifier wallets vote using reports bound to the exact chain, realm, criteria and submission. Agreement by the sealed threshold creates a proposal. A failed or expired quorum can be referred for independent review once the realm permits referral. |
| Proposals and challenges | The creator can challenge a proposed payout. The worker can challenge a proposed refund. File before the chain cutoff. An unchallenged proposal requires `FinalizeVerdict` at or after the cutoff. Disputes without a panel require an eligible human reviewer. |
| Existing dispute panels | Eligible members commit before `commitUntil`. Save the private ballot backup for that wallet and bounty. Reveal at or after `commitUntil` and strictly before `revealUntil`. Use the original browser or the matching ballot backup. Sufficient matching reveals settle the decision. |

Mainnet uses a **12-hour panel commitment period**. The five-minute period belongs to Onyx V25. New panel funding and automatic challenge proposals are disabled in the mainnet interface because the current automatic signer only supports standard tasks. The presence of voting controls does not indicate that a panel is active.

## Recovery and expiry

- If Adena times out or publication fails, check the original transaction hash, chain state and evidence before signing again. An unknown wallet response is not evidence that the transaction failed.
- After funding, use **Recover saved criteria** in the same browser with the same wallet and realm. Keep the backup until all milestone criteria are published. Publishing a matching commitment requires no repeat deposit.
- For missing proposal or revision text, republish the original text matching its commitment. A hash alone cannot reconstruct the original text.
- The creator can cancel eligible open workflow bounties before the deadline, subject to reservation and team protections. An unsubmitted open bounty becomes reclaimable at the work deadline. Unresolved `SUBMITTED`, `HELD` or `DISPUTED` escrow becomes reclaimable at the deadline plus seven days. Reclaim requires a creator signature. A `PROPOSED` decision follows its challenge and finalization path.
- Verify terminal status and transfers against the exact bounty ID. Preserve the receipt hashes. If evidence or receipts still disagree, stop and reconcile the chain record before requesting another signature.
