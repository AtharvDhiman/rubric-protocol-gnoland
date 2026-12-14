# Proof Circuit • Three-minute walkthrough

The timing below is a presentation choice. It describes a future recording. The [judge quick start](HACKATHON_DEMO.md) uses public reads and local practice only.

## Set up the screens

Open the [homepage](https://rubric-protocol-gnoland.vercel.app/), [new bounty form](https://rubric-protocol-gnoland.vercel.app/circuit?view=create), [practice circuit](https://rubric-protocol-gnoland.vercel.app/demo), [historical Onyx payment](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) and [Onyx realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) in that order. Keep **Simulation**, **Historical Onyx payment** and **Live Onyx transaction** labels visible whenever switching sources.

A read-only presentation needs no funds. A fresh transaction requires prior authorization, two separate Adena profiles on `onyx-1`, sufficient test GNOT in both, and the correct realm. Use the [health endpoint](https://rubric-protocol-gnoland.vercel.app/api/circuit/health) to check the chain, active realm, database, verifier and model configuration. Configuration alone cannot guarantee model availability. Check both balances against the preview, including the storage cap and gas. Unlock wallets off camera. Never display recovery phrases, private keys, passwords or operator credentials.

## 0:00–0:20 • Start with a disagreement

**Screen** — Show the homepage, then the new bounty form.

**Narration** — “Imagine paying for a release report. The worker says it’s finished. The client says it’s missing a crucial detail. What did they actually agree to? With Rubric, the client commits to a checklist before the worker starts, and Gno.land holds the reward.”

## 0:20–0:55 • Show the creator’s decision

**Screen** — In the creator profile select **Connect Adena**. Check the chain and account. Choose **Verification**, enter the title **Check the lap report**, set **0.1** test GNOT and a deadline tomorrow at the same local time. Enter these two criteria on separate lines.

```text
Contains exact text: VIOLET
State how many laps the team completed and explain why the final lap was slower.
```

For an authorized test, choose **Seal and fund**, review the realm, amount, criteria and fees, then **Continue to Adena**. Show the resulting bounty ID only after confirmation. For a read-only presentation, stop before signing and switch to [Simulation Mode](https://rubric-protocol-gnoland.vercel.app/demo). Choose **Approved work**, change the amount to **0.1** and select **Seal practice bounty**. Point out that practice checks the team code and lap count locally.

**Narration** — “This creator wants the team code and an explanation for a slower finish. A literal check can find the code. The explanation needs judgment. The transaction binds the bounty to a digest of the exact checklist, so a later edit would be detectable.”

## 0:55–1:20 • Submit evidence

**Screen** — For a confirmed live bounty, open its exact task URL in the worker profile. Connect the second wallet, enter the report below, then select **Sign and submit**. Check the bound submission hash. In simulation, use **Your pit report**, then **Submit and check**.

```text
Team VIOLET completed 42 laps. On the final lap the driver slowed through turn six because debris blocked the usual racing line.
```

**Narration** — “The worker submits the report. Anyone can compare that text with the submission commitment. If the report changes, the digest changes too.”

## 1:20–1:55 • Show what the verifier decided

**Screen** — If using simulation, show **Accept approval**, **Settle practice bounty** and **Verify practice receipt**. Switch explicitly to the **historical Onyx payment** tab. Open its criterion, submission and recorded verdict. This real bounty asked how escrow and evidence make a bounty verifiable.

**Narration** — “This is a separate bounty that already settled on Onyx. The worker explained which evidence must be checked before payment. Gemini helped evaluate the explanation. The authorized verifier signed a verdict. Gno.land enforced the payout rules. If verification is uncertain, the reviewer can inspect the original evidence.”

## 1:55–2:35 • Follow the money

**Screen** — On the historical certificate select **Verify proof**. Wait for the result. Show the three receipts, open **RecordVerdict** at block **1,845,283**, then return and select **Download JSON**.

**Narration** — “The creator locked one tenth of a test GNOT. The worker received 0.098 and the protocol fee was 0.002. We can trace the seal, submission and settlement to three transactions. The certificate bundles the evidence so someone else can recheck the hashes and compare them with the chain.”

## 2:35–3:00 • Show why the realm matters

**Screen** — Open the Onyx realm and its **Actions** tab. Highlight `Seal`, `SubmitWork` and `RecordVerdict` without executing them. Finish on the [Developer Hub](https://rubric-protocol-gnoland.vercel.app/developers).

**Narration** — “These functions enforce who can change a bounty and where the money goes. The public record outlives a browser session. Another Gno application could use that settlement history to recognize contributors, unlock project roles or coordinate a team reward.”

## If a dependency is unavailable

- **Wallet unavailable or no authorized test funds** — Use the simulation path and describe the wallet controls without claiming a connection.
- **Slow RPC or unclear wallet result** — Keep the task ID and any hash. Check wallet activity before retrying. Show the existing Onyx certificate if readable. If fresh verification fails, report the failure and use [a local validator example](https://rubric-protocol-gnoland.vercel.app/proof#verify-bundle) for digest checks.
- **Model unavailable, delayed or inconclusive** — Show the actual pending or held state. Switch to the historical verdict for the completed payment. Never attribute it to the new bounty.
- **Optional technical follow-up** — Use the [local quorum walkthrough](HACKATHON_DEMO.md#reproduce-the-candidate-on-a-local-validator) to inspect a disputed proposal and independent ruling. The original Onyx payment used the standard escrow realm.
