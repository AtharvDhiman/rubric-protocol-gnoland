# Rubric Protocol | Proof Circuit

## One-line pitch

Fund work against sealed criteria and verify every testnet payment against the rubric, verdict and blockchain receipts.

## Problem and approach

Bounty participants need to know what counts as completion and who can authorize payment. Rubric seals the acceptance criteria and funds in one realm transaction. The worker provides evidence, an AI checks each criterion, and an independent reviewer handles uncertain judgments. The public proof explorer lets judges verify the commitments and inspect what the chain actually settled.

Gno.land enforces origin authorization, escrow accounting and atomic payment or refund. The evaluator uses deterministic text checks and public GitHub facts where suitable, with Gemini for semantic criteria. Public evidence remains in Neon while hashes and state remain inspectable on-chain. Example use cases include issue triage, documentation work, code reviews and bounded agent tasks.

Each bounty combines criterion-level evidence, a signed exception path and a downloadable record tied to chain commitments. A judge can compare the recovered rubric and submission with those commitments without relying on access to the application's database.

## Three-minute demo script

- **0:00–0:25** Open the live site and explain sealed criteria. Show the actual network status.
- **0:25–0:55** Open the simulation, choose a funded practice bounty and submit the report.
- **0:55–1:25** Show literal checks, the uncertainty path and signed independent review concepts.
- **1:25–2:05** In Proof Explorer, select **Load a local validator example**. Show the signed hold note and refund receipts, then download the JSON and independently verify its commitments and signature.
- **2:05–2:40** If the public realm is callable and a real testnet record exists, open its actual transaction receipts and payout. While pending, show the package status and label local verification clearly.
- **2:40–3:00** Show the API, SDK, repository and known limitations. Explain the next version candidates for milestones and challenge periods.

## Judge walkthrough

[Live app](https://rubric-protocol-gnoland.vercel.app/) · [Guided demo](https://rubric-protocol-gnoland.vercel.app/demo) · [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof) · [Health](https://rubric-protocol-gnoland.vercel.app/api/circuit/health) · [Onyx package status](https://gpas.onyx.testnets.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit)

The [confirmed Onyx upload receipt](https://gno.rpc.testnet.cumulo.me/tx?hash=0x8746ED4139B7348681F0C3D37069A46CEEE0A50168E78CFECE5A88BB2BFF41D1) records the package upload at block 1,801,428. Use the [exported local proof](docs/local-proof-example.json) for the completed payout walkthrough while Onyx activation is pending.

The Gnome Tavern event requires a public code repository, a demo video and a working Gno.land mainnet deployment for judging. The [Rubric repository](https://github.com/AtharvDhiman/rubric-protocol-gnoland) is public. The existing Onyx upload is awaiting activation. Follow the [maintainer escalation](https://github.com/gnolang/gno/issues/6527#issuecomment-7665590063) for that package.

To qualify for the final deployment GNOT batch, the build must pass GPAS and initial screening by **16 December 2026, 01:00 UTC**. The organizers plan to send that batch by **16 December, 13:00 UTC**. Add the verified mainnet deployment URL and package path to the DoraHacks submission by **18 December, 01:00 UTC**. [Official DoraHacks rules](https://dorahacks.io/hackathon/gnome-tavern/detail)

Use the [mainnet deployment checklist](DEPLOYMENT.md#mainnet-deployment-checklist) to verify funding, simulate, and publish with the same wallet used for the Onyx upload.

## Roadmap

Activate and verify the existing Onyx package. Validate the next contract candidate independently before deciding whether to deploy a new namespace. After real testnet stabilization, evaluate grouped milestones, formal challenges, and richer agent tooling against their migration and authorization requirements.
