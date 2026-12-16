# Gnome Tavern execution status

## Release update · 17 December 2026 IST

- **Mainnet.** The original Onyx deployer uploaded the realm at block 2,331,374. GPAS passed at 00:07:25 IST. The [activation transaction](https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D) landed at block 2,332,292 at 01:07:26 IST. [Bootstrap and Gnoweb checks](submission/DEPLOYMENT_PROOFS.md) confirmed a live realm with new deposits paused.
- **Application.** New bounties use Onyx V25. The [showcase proof](https://rubric-protocol-gnoland.vercel.app/v25/proof/6d8f3be8458c463e87a318e2d11e3d96) uses testnet GNOT.
- **Portal.** Registration was confirmed at 00:10 IST. The portal showed **No Builds** and the Organizer Disclaimer still awaited owner acceptance. Submission and organizer selection remain unconfirmed.
- **Video.** The 3:58 V7 showcase is local only (1080p, 60 fps). The tracked MP4 is an earlier walkthrough. See the [remaining steps](submission/FINAL_SUBMISSION_CHECKLIST.md) and [portal copy](submission/DORAHACKS_SUBMISSION.md).

## Baseline on 14 December 2026

The public repository started this execution at `e3dcb18`. Production Vercel already served a working Onyx application with Neon, Gemini and a confirmed Adena payout. The candidate realm, with native Gnoweb and a challenge window, had passed an isolated validator run. The mainnet path was absent and the deployment wallet was unfunded.

| Workstream | Status | Evidence or dependency |
| --- | --- | --- |
| Onyx escrow, Adena, production Gemini and public proof | Implemented and publicly verified | [Confirmed Onyx payout](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) |
| Candidate challenge, settlement and native Gnoweb | Implemented and locally tested | [Local proof](docs/local-challenge-proof.json) and [test history](TESTING.md) |
| Mainnet application | Implemented and locally configurable for read-only access | Mainnet upload, approval and public Gnoweb require an approved funded deployment |
| Current chain and screening audit | Implemented and publicly verified for Onyx | Official Onyx RPC returned live metadata and a callable Gnoweb page. [GPAS](https://gpas.onyx.testnets.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) displayed `passed` with verdict time 13 December 2026 at 18:45:56 UTC. The signed-in DoraHacks profile displayed No Builds. The Organizer Disclaimer blocks access to the private form until the owner accepts it. |
| Submission assets and demo recording | In progress | The [submission packet](submission/DORAHACKS_SUBMISSION.md) uses verified public details. Screen captures cover live evidence, practice features and the locally deployed dispute. |
| Release security, regression and CI | In progress | Repeat the applicable suites on the final changes |
| Mainnet deployment | Externally blocked | Preflight at mainnet block 2,271,299 found 0 GNOT at the owner deployer address. A signed mainnet broadcast requires explicit approval. |
| Final DoraHacks submission | Externally blocked | The form requires the owner's legal attestation. Final submission also needs a hosted video URL and confirmed mainnet details. |
