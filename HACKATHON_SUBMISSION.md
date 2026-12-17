# Rubric Protocol — Proof Circuit

**Seal the criteria. Fund the work. Verify the payout.**

Rubric lets a client fund a bounty on Gno.land and agree on the acceptance criteria before work begins. Anyone can compare the delivered work and the decision with the public settlement record.

[Live application](https://rubric-protocol-gnoland.vercel.app/) · [Onyx settlement](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) · [Guided simulation](https://rubric-protocol-gnoland.vercel.app/demo) · [Source](https://github.com/AtharvDhiman/rubric-protocol-gnoland) · [DoraHacks field copy](submission/DORAHACKS_SUBMISSION.md)

## Submission status on 17 December 2026

DoraHacks confirmed submission of [Rubric Protocol — Proof Circuit](https://dorahacks.io/build/55093) to Gnome Tavern. The [event portal](https://dorahacks.io/hackathon/gnome-tavern/build) showed **Under Review**. The [mainnet realm](https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) went live at 01:07:26 IST and later [settled a standard bounty](https://rubric-protocol-gnoland.vercel.app/mainnet/proof/702d950439034efc8ab51faa09479b03). Organizer selection remains unconfirmed.

### Official requirements

The [Gnome Tavern event page and terms](https://dorahacks.io/hackathon/gnome-tavern/detail) specify the following requirements.

| Requirement | Evidence or remaining work |
| --- | --- |
| A functional Gno component and working testnet deployment, with a link | [Onyx V25](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v25) holds escrow and enforces settlement. See the [showcase proof](https://rubric-protocol-gnoland.vercel.app/v25/proof/6d8f3be8458c463e87a318e2d11e3d96). |
| Public repository with a README explaining how to use the project | [GitHub source and instructions](https://github.com/AtharvDhiman/rubric-protocol-gnoland/blob/main/README.md) |
| Short description and video of the working project | [Build 55093](https://dorahacks.io/build/55093) includes the [203.5-second video](https://rubric-protocol-gnoland.vercel.app/showcase/proof-circuit.mp4?v=a679b5e8) and the [chapter player with English and Hindi captions](https://rubric-protocol-gnoland.vercel.app/showcase). |
| Working mainnet deployment using the same testnet deployer key, with link and path at the top of Details | The same deployer uploaded the realm at [block 2,331,374](https://rpc.gno.land/tx?hash=0x936D22128574E1DC6E95E8753E7F51FC8CD30B7BF8EFD946983ACC515ED8B6C9). [Activation at block 2,332,292](https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D) and [Gnoweb content](submission/DEPLOYMENT_PROOFS.md) were verified. Both fields were visible on the public build. |
| Original project with independent branding | Rubric Protocol is an independent application. The [README](README.md) credits its earlier Rubric codebase and design references. |

The [published timeline](https://dorahacks.io/hackathon/gnome-tavern/detail) sets **16 December 2026 at 01:00 UTC (06:30 IST)** as the cutoff for both package approval and initial screening for the second GNOT batch. The final submission deadline is **18 December 2026 at 01:00 UTC (06:30 IST)**. A testnet package verdict alone cannot establish organizer selection.

The [published Details](https://dorahacks.io/build/55093) begin with the two mainnet fields required by the [event update](https://dorahacks.io/hackathon/gnome-tavern/detail).

```text
Mainnet deployment link: https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
Mainnet realm or package path: gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
```

## Suggested judge walkthrough

These steps reproduce the original Onyx payout from the [14 December baseline](HACKATHON_EXECUTION_STATUS.md#baseline-on-14-december-2026). They require no wallet, funds or transaction signing.

1. Open the [settled Onyx bounty](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262). The worker was asked to explain what makes an escrow payment verifiable. Compare the sealed criterion, report and AI decision.
2. Choose **Verify proof** to request fresh chain checks. Inspect the three receipts below. A successful result should show a settled bounty with separate poster and worker addresses, 0.100 test GNOT locked, 0.098 paid and 0.002 in fees. Network errors or missing receipts leave verification incomplete.
3. Choose **Download JSON**. Follow the [offline verification instructions](TESTING.md#public-onyx-run) to check the commitments. Changing the submitted text in a copy should invalidate its digest.
4. Try approval and rejection in the [guided simulation](https://rubric-protocol-gnoland.vercel.app/demo). This exercise is separate from the recorded blockchain payout. For a more complex case, inspect a [local disputed verdict](docs/local-challenge-proof.json) or [local verifier quorum](web/public/examples/local-quorum-proof.json).

| Confirmed Onyx event | Block | RPC receipt |
| --- | ---: | --- |
| Client sealed the rubric and funded escrow | 1,845,272 | [Seal](https://rpc.onyx.testnets.gno.land/tx?hash=0x26bd27a28a78fb4a56b1ff79eea7c605f1a0adfcb28f146e6b829c9d4170dd1e) |
| Worker committed the submission | 1,845,281 | [SubmitWork](https://rpc.onyx.testnets.gno.land/tx?hash=0x9e29bceed3625348f792a7ae9a60a517b3d180fd5431bb33b8b5b832d7f29e51) |
| Authorized verifier recorded the decision and the realm paid the worker | 1,845,283 | [RecordVerdict](https://rpc.onyx.testnets.gno.land/tx?hash=0x0bb84b1ae092782c9b31e653ca724eac6a8033287ac26c50919cc3510dcf7727) |

The [Python SDK example](examples/discover.py) provides a separate read-only comparison against the official Onyx RPC. Run it from the repository root with the realm explicitly pinned.

```sh
python -B examples/discover.py --bounty c9290d29d5304349a18bd709e74a9262 --rpc https://rpc.onyx.testnets.gno.land --realm gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
```

The client checks realm state, fees and evidence commitments. Proof Explorer additionally checks transaction receipts and supplied signed review activity. Both depend on trustworthy RPC responses. Neither check establishes that a subjective ruling was fair.

## Supporting material

The [DoraHacks draft](submission/DORAHACKS_SUBMISSION.md) contains the project narrative, architecture, AI policy, trust boundaries and roadmap. The [judging guide](submission/JUDGING_CRITERIA.md) maps the project to the published evaluation criteria. A [prior walkthrough](submission/demo-video.mp4) is preserved for reference. Its availability in the repository does not establish that a final recording has been submitted or accepted.
