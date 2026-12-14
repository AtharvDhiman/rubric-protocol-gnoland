# Rubric Protocol development report

## Release scope

The starting release already had a callable Onyx escrow, a confirmed Adena payout, Neon storage, Gemini and deterministic checks, signed GitHub webhooks, wallet sessions, and the Proof Explorer. The advanced realm source already included milestone and team escrow, assignments, revisions and reviewer panels. [Baseline and acceptance gaps](DEVELOPMENT_AUDIT.md)

The candidate adds a separate quorum policy for new bounties. It requires three named, registered verifier wallets and a threshold of two or three. The realm enforces membership, distinct signers, exact submission binding, a one-day voting cutoff and a sealed 6–48 hour challenge window. Split votes or timeouts enter independent review. The threshold transcript, per-wallet report commitment and confirmed vote receipts can all be checked in the Proof Explorer. Settlement waits for finalization or independent review. The original standard escrow policy remains available. [Architecture](ARCHITECTURE.md)

The web release adds quorum tools, a job lookup in Developer Hub, portable quorum proofs and signed-vote telemetry. GitHub evidence checks now compare a submitted full SHA, inspect exact added lines and verify commit membership. Timeout, missing patches, moving heads and unavailable private evidence lead to an uncertain verdict. GitHub repository code is treated as evidence data. TypeScript and Python SDKs expose the new reads. The Python client can compare the proof directly with a caller-selected Gno RPC. [API and SDK](API.md)

PostgreSQL and SQLite reuse scoped evidence and receipt tables. Initialization adds the idempotent `verifier_vote_time` index. Existing verification jobs stay durable. Quorum jobs remain separate from automatic signing, and expired job holders cannot overwrite a replacement worker’s result. Indexed telemetry identifies its sample size and reports missing coverage.

## Verification

| Check | Recorded result |
| --- | --- |
| Gno v1.8.1 | 12 contract tests passed, including quorum success, exact balances, failed votes, timeout, conflict, dispute and refund paths. |
| TypeScript tests | 172 tests passed. Seven optional cases were run separately in the live provider suite. Five critical files measured 95.75% line coverage and 82.13% branch coverage. |
| Live Gemini | All 26 focused provider-suite tests passed with the opt-in Gemini key, including seven credential-gated cases. |
| PostgreSQL and recovery | 31 focused tests passed on PostgreSQL. An isolated restore reproduced six core tables from the encrypted production backup. |
| Signed local integration | Fresh validator tests passed for signed quorum agreement, dispute and payout, vote/report tampering, conflict referral, assignments, revisions, team split, milestones, cancellation, rejection and expiry. A separate run used a real pinned public GitHub PR. |
| SDK | Four Python tests passed. A direct loopback RPC check matched the terminal quorum bounty and its evidence. |
| Dependencies | The production package audit reported zero vulnerabilities at the release check. |
| Browser and hosting | Production smoke tests passed in Chrome at 1440px and Firefox at 390px. The quorum sample opened with matching commitments. A private operator probe confirmed a funded legacy signer, healthy Neon and a successful Gemini assessment. |
| GitHub Actions | The release passed web, contract and secret scan jobs, including the signed validator suite on a fresh runner. [Release CI](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49295746921) |

### Confirmed evidence

| Environment | Reference |
| --- | --- |
| Public Onyx | [Historical payout](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) with 0.098 GNOT paid and 0.002 GNOT in fees. Settlement `0bb84b1ae092782c9b31e653ca724eac6a8033287ac26c50919cc3510dcf7727` at block 1845283. |
| Local quorum and dispute | Bounty `21d72625cc1955ab0669e6f6ee56d010`. First vote `cb1eddbc4b4091148c0ddff68b711e5137780755d910d1b0e1ae07962f57b213`. Independent payout `d661474a12469756a938206e30c15d28028cfe778c891e8cfce6794a304bbb7b` at block 1981. [Exported proof](web/public/examples/local-quorum-proof.json) |
| Local public-GitHub verification | Bounty `80868a3d58dfe872176b1ce1fd6fd653`. Two votes verified [Gno PR 6601](https://github.com/gnolang/gno/pull/6601) and started the challenge window. The check confirmed escrow was still locked. |

## Deployment and limits

Release commit [89ee89c](https://github.com/AtharvDhiman/rubric-protocol-gnoland/commit/89ee89cbf3a9e8673c1a28180f63f0171f923241) deployed on Vercel under `dpl_EVowy67TDq7nYkY56G5Z7CqKGr1N`. The [production site](https://rubric-protocol-gnoland.vercel.app/) remains connected to the original Onyx realm. Independent quorum controls are enabled where a compatible realm is callable.

The public candidate passed the Onyx read-only preflight. The deployer needs to authorize the signed upload before the candidate can be tested with Adena on public Onyx. The current balance covered the locally measured deployment budget. [Exact commands and deployment status](TESTNET_DEPLOYMENT.md)

The stack uses the existing free-tier Vercel, Neon, GitHub and Gemini services, with local SQLite for tests. Public evidence stays in the application database and can be republished from a matching archive. No IPFS pin is configured. GitHub and Gemini quotas can delay work. A separate signer does not establish a separate operator or independent model provider. Production still trusts the legacy realm’s configured verifier. [Security model](SECURITY.md) · [Mainnet readiness](MAINNET_READINESS.md)

Gno v1.8.1 provides unit and file tests. The suite exercises financial invariants and deadline boundaries with a controlled clock. Native fuzz and coverage modes are unavailable in that CLI.
