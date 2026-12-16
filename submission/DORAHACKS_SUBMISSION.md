# DoraHacks field copy

This is a draft for the [submission portal](https://dorahacks.io/hackathon/gnome-tavern/build). Check the [deployment evidence](DEPLOYMENT_PROOFS.md) and [final checklist](FINAL_SUBMISSION_CHECKLIST.md) before filing. Copy the text in the Details block with both mainnet lines first.

## Details

```text
Mainnet deployment link: https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
Mainnet realm or package path: gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit

Rubric Protocol — Proof Circuit

Rubric locks a bounty and commits its acceptance criteria before work begins. A contributor signs a record of the work. The verifier checks each criterion and can refer uncertain results to a reviewer. The Gno realm enforces settlement. Anyone can compare the original agreement with the evidence, ruling and payment in Proof Explorer.

The Onyx deployer uploaded the mainnet package at block 2,331,374. It passed GPAS and went live at block 2,332,292. The realm is available for inspection on Gnoweb with new deposits paused. The hosted application and the demonstrated payout use Onyx V25 testnet GNOT.

Mainnet upload receipt
https://rpc.gno.land/tx?hash=0x936D22128574E1DC6E95E8753E7F51FC8CD30B7BF8EFD946983ACC515ED8B6C9

Mainnet activation receipt
https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D

Onyx V25 realm
https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v25

Open the showcase bounty and choose Verify proof to compare the receipts with Onyx.
https://rubric-protocol-gnoland.vercel.app/v25/proof/6d8f3be8458c463e87a318e2d11e3d96

Try the guided simulation without a wallet.
https://rubric-protocol-gnoland.vercel.app/demo

Source and verification instructions
https://github.com/AtharvDhiman/rubric-protocol-gnoland
```

## Suggested fields

| Field | Value |
| --- | --- |
| Project name | Rubric Protocol — Proof Circuit |
| Builder | Atharv Dhiman |
| Tagline | Seal the criteria. Fund the work. Verify the payout. |
| Short description | Rubric locks a bounty on Gno.land, checks work against the original criteria and gives both parties a public record of the decision and payment. |
| Project type | dApp with a Gno escrow realm and AI-assisted verification |
| Source | [GitHub](https://github.com/AtharvDhiman/rubric-protocol-gnoland) |
| Application | [Proof Circuit](https://rubric-protocol-gnoland.vercel.app/) |
| Interactive demo | [Practice without a wallet](https://rubric-protocol-gnoland.vercel.app/demo) |
| Mainnet deployment | [Gnoweb](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) · New deposits paused |
| Testnet deployment | [Onyx V25 Gnoweb](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v25) |
| Testnet proof | [Showcase bounty](https://rubric-protocol-gnoland.vercel.app/v25/proof/6d8f3be8458c463e87a318e2d11e3d96) |

## Optional supporting material

### Rubric Protocol — Proof Circuit

A contributor submits a report. The client remembers asking for something else. Both can point to a conversation, but neither can show exactly which requirements were in force when payment was promised.

Rubric gives both parties a record they can check. The client funds a bounty and seals the acceptance criteria in one Gno.land transaction. A contributor submits work from a separate wallet. The verifier evaluates each criterion, and the realm enforces the resulting payout or refund. Proof Explorer brings the criteria, delivered work, decision and receipts together in one exportable record.

### Try a real settlement

Open the [original Onyx payout](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) and choose **Verify proof**. This earlier bounty asked the contributor to explain what evidence is required before releasing escrow. Read the submitted report and the Gemini ruling, then inspect the funding, submission and settlement receipts. The realm paid the contributor 0.098 test GNOT and charged a fee of 0.002 from a 0.100 test GNOT bounty.

To try a different outcome, use the [wallet-free simulation](https://rubric-protocol-gnoland.vercel.app/demo). It demonstrates approval, rejection and manual review without moving funds.

### How the agreement works

1. **Seal.** The client writes testable clauses, selects a reward and deadline, and signs with Adena. The realm locks the reward and stores a SHA-256 commitment to the normalized criteria.
2. **Deliver.** The worker submits the evidence and signs its commitment. The application checks the saved text against the commitments before evaluation.
3. **Evaluate.** Deterministic checks handle exact text and supported GitHub facts. The verifier can ask a language model to assess semantic requirements. The model supplies findings for each criterion. Uncertain or inconsistent findings can be referred to an authorized reviewer. A provider outage leaves the job pending for retry.
4. **Settle.** An authorized signer records the outcome. Approval pays the worker after the 2% protocol fee. Rejection returns the bounty to the client. The realm also enforces time limits for reclaiming unresolved escrow.
5. **Inspect.** Anyone can export the proof as JSON, recompute the hashes and compare the record against an independent Gno RPC.

### Why Gno.land

The [Gno realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) controls the funds, recognizes authorized callers and records each transition. A client cannot change the funded criteria by editing a database entry. A worker can inspect the same commitments and payment state through the public chain even when the application is unavailable.

The portable proof connects the original promise to the reason for payment. It also gives other developers a way to build on a verified result. Our local integration example checks the worker and settled verdict together before crediting that worker.

### Architecture and safeguards

The application uses Next.js and TypeScript on Vercel, Adena for user signatures and a Gno realm for escrow. Neon PostgreSQL stores evidence, the verification queue and the receipt index. The model has no signing authority. The verifier checks evidence commitments and submits an authorized decision to the realm.

Evidence can be public and may be sent to the configured evaluation provider. Participants should submit only material they can disclose. A matching digest shows that evidence is unchanged. Fairness still depends on the quality of the criteria, verifier and reviewer. Recovering the original evidence also requires an available copy.

### Release status and next steps

The [V25 panel settlement](https://rpc.onyx.testnets.gno.land/tx?hash=0x68c167d8b1a666f0a4c9ab9cc70ae3a20bdde00ba5115a2afac3ac38f04c3aee) shows how two reviewers resolved a challenge on Onyx. The project controlled both test wallets. The next engineering goals are to compare decisions from independently operated reviewers and improve evidence recovery across archives.

[Live application](https://rubric-protocol-gnoland.vercel.app/) · [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof) · [Repository and setup](https://github.com/AtharvDhiman/rubric-protocol-gnoland)
