# Implementation status

Public Onyx serves the original realm. New contract methods and the expanded native interface belong to the next realm candidate. The web reader supports both.

| Priority | Work | Verified status |
| --- | --- | --- |
| P0 | Escrow lifecycle, Adena, persistent storage and production Gemini | Verified on Onyx with two real Adena wallets. Vercel reports an active realm and connected Neon storage. See the [paid bounty proof](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262). |
| P0 | Independent proof verification | The explorer rechecks authoritative task state and confirms events against the transaction bytes and chain result. Tests cover tampered digests, state or transaction references and missing receipts. Offline legacy bundles still verify. |
| P0 | Native Gnoweb | The candidate renders overview, paginated bounty list, detail and wallet activity. Tested in the Gno VM with real contract state. The fresh validator deployment rendered the overview and list through Gnoweb. A public candidate deployment remains outstanding. |
| P0 | Mainnet | Read-only RPC preflight passed. The named realm was absent and the deployer had 0 GNOT at mainnet block 2,270,870. The script budgets 40 million gas units after measuring deployment locally. Funded simulation, broadcast, GPAS and organizer screening remain outstanding. |
| P0 | Tests, evidence and presentation | Automated web, browser and Gno coverage. The repository includes reproducible [public settlement](TESTING.md#public-onyx-run) and [local dispute](DEMO_SCRIPT.md) walkthroughs. Recording and submitting the demo video remain outstanding. |
| P1 | Disputes and cancellation | Candidate VM tests cover locked escrow, unchallenged resolution and pre-submission cancellation. The local validator end-to-end test verified a contested rejection and independent reviewer payout through the app and receipt index. The existing Onyx reviewer path supports independent holds and signed public requests. [Local challenge proof](docs/local-challenge-proof.json) |
| P1 | Wallet reputation | The candidate tracks confirmed wallet counts, GNOT earned and spent, challenge wins and reviewer outcomes. The public indexed worker summary counts qualifying rewards between separate wallet addresses. Colluding identities and advanced reliability scoring remain open. |
| P1 | Marketplace, roles and analytics | Added title or ID search, minimum reward, UTC due-date filtering and sorting. Existing creator, worker and verifier views retain their scoped activity. Candidate chain totals take precedence over index estimates when available. |
| P1 | Hybrid verification and templates | Literal checks, public GitHub PR checks, pinned commit and exact file provenance, semantic checks and verified review fallback. Added Gno and website templates. Submissions accept bounded text and public GitHub references. Arbitrary website contents, private repositories and file attachments require future evidence support. |
| P2 | Developer integrations | Source SDK covers discovery, detail, status, wallet reputation, protocol statistics, proof verification and adapter-signed testnet submission. Advanced analytics and a separately published package remain future work. |

The [DoraHacks rules](https://dorahacks.io/hackathon/gnome-tavern/detail) require a public repository, a mainnet deployment and a demo video. The repository is public. See [HACKATHON.md](HACKATHON.md) for the relevant deadlines and the remaining submission work.
