# Gnome Tavern execution status

## Release update · 17 December 2026 IST

- [Mainnet proof](https://rubric-protocol-gnoland.vercel.app/mainnet/proof/702d950439034efc8ab51faa09479b03) confirms escrow, submission and a signed automatic verdict at blocks 2,341,634, 2,341,649 and 2,341,657.
- [Verifier funding](https://rpc.gno.land/tx?hash=0x66C09250EC981DFFC4AC37EB3D769613C237594B03725B80D24DAC799ABC5513) added 1.9 GNOT with a 0.0035 GNOT gas fee. The updated ledger preserves all earlier reservations.
- [Workflow and review controls](docs/mainnet-workflows.md) require authorized mainnet wallets. The recorded manual and panel payouts are on Onyx.
- [Current film](https://rubric-protocol-gnoland.vercel.app/showcase) runs 203.5 seconds at 1080p60, with a separate mainnet example, historical Onyx captures and English and Hindi captions.
- DoraHacks confirmed submission of [Build 55093](https://dorahacks.io/build/55093) to Gnome Tavern. The portal showed **Under Review** on 17 December. The [submission checklist](submission/FINAL_SUBMISSION_CHECKLIST.md) records the video and mainnet links verified before filing.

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
