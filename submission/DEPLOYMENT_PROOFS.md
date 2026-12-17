# Deployment and proof references

## Follow the first mainnet payout

[Watch the 3:24 film](https://rubric-protocol-gnoland.vercel.app/showcase) with English or Hindi subtitles. [Open the same bounty](https://rubric-protocol-gnoland.vercel.app/mainnet/proof/702d950439034efc8ab51faa09479b03) and select **Verify proof**. The creator funded 0.001 GNOT using Adena. The worker submitted with gnokey. Gemini evaluated the explanation of wet-weather tires off chain. The verifier signed the approval. The realm sent 980 ugnot to the worker and 20 ugnot to the fee recipient in separate transfers. Both addresses belonged to the same project wallet for this test. Network costs were separate.

| Signed call | Mainnet block |
| --- | --- |
| [Seal](https://rpc.gno.land/tx?hash=0xC7DFF10B56EC31EAE02E85C3CB567D88C23FFE6DE639C73C66F67BFCEF4FD922) | 2,341,634 |
| [SubmitWork](https://rpc.gno.land/tx?hash=0xC4D86172D3442B29926FCDA13D5CD95ED140EF3F82C088401728A8DAC7DBB94B) | 2,341,649 |
| [RecordVerdict](https://rpc.gno.land/tx?hash=0xA6E9499A652E714057A00C29DE7A24A16BDDDFB8B9CAE0051E39B0067B4CB474) | 2,341,657 |

Run `node scripts/verify-mainnet-payout.mjs` on Node 22+ to compare the public evidence hashes, signed calls, inclusion and bank transfers with mainnet. No wallet is needed. This verifies what the signer recorded, not the accuracy of a model's judgment.

The [review queue](https://rubric-protocol-gnoland.vercel.app/mainnet/circuit?view=review) requires independent on-chain authorization. The [Workflow Garage](https://rubric-protocol-gnoland.vercel.app/mainnet/workflows) covers teams, assignment, revisions, milestones, quorum and dispute actions. See the [operator guide](../docs/mainnet-workflows.md) for the distinction between live standard settlement and locally tested workflow controls. New panel creation remains off on the hosted mainnet signer.

## Mainnet · gnoland-1

The [upload transaction](https://rpc.gno.land/tx?hash=0x936D22128574E1DC6E95E8753E7F51FC8CD30B7BF8EFD946983ACC515ED8B6C9) succeeded at [block 2,331,374](https://rpc.gno.land/block?height=2331374) on 16 December 2026 at 18:37:20 UTC. The original Onyx deployer uploaded the unversioned [Proof Circuit realm](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit).

[Mainnet GPAS](https://gpas.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) returned `passed` at 18:37:25 UTC. The [activation receipt](https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D) matches transaction 0 in [block 2,332,292](https://rpc.gno.land/block?height=2332292), dated 16 December 2026 at 19:37:26.707217373 UTC (17 December at 01:07:26 IST). The storage deposit covered 101,135 bytes and totaled 10.1135 GNOT (10,113,500 ugnot).

The [limit change](https://rpc.gno.land/tx?hash=0x29283E5676C5231BB607519C0A341A56F75D953773EDDB7922C42E731111E5ED) opened deposits up to 0.1 GNOT after bootstrap. At block 2,332,311 the [bootstrap check](../DEPLOYMENT.md#3-confirm-activation-and-the-initial-pause) confirmed the pause, zero activity and a 12-hour panel commitment period. The Gnoweb [overview](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit), [bounties](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit:bounties) and [actions](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit$help) pages each returned HTTP 200 with the expected content.

## Onyx · onyx-1

| Public reference | Observed result |
| --- | --- |
| [Vercel application](https://rubric-protocol-gnoland.vercel.app/) | Hosted application using Neon and Onyx V25 for new bounties |
| [Production health](https://rubric-protocol-gnoland.vercel.app/api/circuit/health) | Active realm and configured verifier |
| [V25 Gnoweb](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v25) | [V25 upload at block 1,871,960](https://rpc.onyx.testnets.gno.land/tx?hash=0x1406730ca4d5a4a284549d27782d08645851f6cae213c48b91e0b6b4aa0e1cab) |
| [Showcase bounty](https://rubric-protocol-gnoland.vercel.app/v25/proof/6d8f3be8458c463e87a318e2d11e3d96) | Public V25 testnet evidence in Proof Explorer |
| [Original Onyx Gnoweb](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) | Original realm retained for historical receipts |
| [Onyx upload](https://gno.rpc.testnet.cumulo.me/tx?hash=0x8746ED4139B7348681F0C3D37069A46CEEE0A50168E78CFECE5A88BB2BFF41D1) | Block 1,801,428 |
| [Payout certificate](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) | Confirmed settlement at block 1,845,283 |

The [five-receipt dispute archive](../docs/local-challenge-proof.json) comes from a separate local validator. [Transaction table and reproduction](../TESTING.md)
