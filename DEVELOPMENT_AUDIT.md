# Rubric Protocol development audit

Baseline commit `1aab57f`. The deployed app returned an active, callable Onyx realm and connected Neon database. The previous release's CI passed. Review classification below distinguishes the deployed realm from the local candidate.

| Area | Baseline classification | Work and acceptance |
| --- | --- | --- |
| Gno escrow and lifecycle | Verified on the existing Onyx release for funding, work and payout. Local validator tests cover cancellation, rejection, expiry, review and disputes. | P0. Preserve integer accounting and all legacy entry points. New escrow paths must hold funds through the challenge or reference independent review. |
| Independent initial verdicts | Missing. The operator and AI roles produce one transaction from `web/lib/server/verify.ts`. The reviewer panel votes only on a dispute. | P0/P1. Seal three authorized addresses and a threshold on-chain. Test unmatched votes, deadlines, conflicts, signing identity and payout paths. |
| Wallet integration and marketplace | Verified browser sign-in, wrong-origin rejection and live browsing. Advanced wallet calls use the compatible local realm. | P0. Gate quorum controls on chain capabilities. Exercise signed transactions with isolated creator, worker and quorum wallets. |
| Gemini, deterministic evidence and queue | Hosted provider configured. Local-suite Gemini and settlement evidence already recorded. Durable jobs, leases, retries and acknowledgements inspected. | P1. Connect the existing verifier to a separate per-operator runner without routing quorum funds through the legacy signer. |
| GitHub and evidence | Webhook confirmed on production. Pinned commits, PR files, checks, issue closure, artifacts and exact JSON checks exist. | P1. Strengthen exact diff evidence where the source can be pinned. Exercise one reproducible public GitHub evidence scenario without executing external repository code. |
| Proofs and replay | Offline legacy integrity and live receipt reference checks exist. The public search path lacks a direct submission-hash filter. | P1. Index committed digest matches, add native quorum transcripts to proof bundles, cover tampering and retain old archives. |
| Storage and privacy | Schema creation, Neon access, SQLite and private wallet API restrictions verified in the previous release. Evidence is stored by content digest and record namespace. | P1/P2. Keep durable storage scoped, additive and compatible with existing records. No mandatory external pinning. |
| Telemetry and UX | Live health, listings, Passport and verifier runs respond. Vercel and local contract capabilities differ. | P2. Publish quorum membership, activity and decision state with clear network context. |
| SDK and examples | Python digest parity and TypeScript API client exist. | P2. Extend SDKs and examples to reflect new proof fields and verify them with regression tests. |
| Infrastructure and CI | Production is healthy. CI has web, validator, SDK and browser coverage. | P1. Add dependency and secret scanning. Verify public Onyx candidate funding and availability without touching approved legacy deployments. |

The sources reviewed include `realm/`, `web/app/`, `web/components/`, `web/lib/`, `sdk/`, `scripts/`, `.github/workflows/`, both tracked environment templates and the prior release's technical reports. A new public deployment requires an authorized namespace signer, testnet balance and package activation. The hosted site remains usable through the original realm during candidate validation.

## Implementation tracker

| Priority | Status |
| --- | --- |
| P0 · Contract, wallet and escrow | Legacy health checked. The local candidate passed Gno and signed wallet integration, preserving the legacy route. |
| P1 · Quorum, evidence, reliability and disputes | Registration, independent jobs, quorum, vote deadlines, challenge, native transcripts, GitHub diff and history, and worker claim recovery implemented and tested locally. |
| P1 · Public candidate | Read-only Onyx preflight passed. Waiting for the deployer to authorize the upload. |
| P2 · Marketplace, proof, telemetry and SDK | Commitment search, local proof import, Python direct RPC, TypeScript job lookup and indexed vote and settlement timing implemented. Existing marketplace, document checks and wallet profiles retained. |

[Results and remaining limits](DEVELOPMENT_REPORT.md)
