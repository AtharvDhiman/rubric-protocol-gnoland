# Rubric Protocol final completion tracker

> Historical snapshot. See [current validation](TEST_REPORT.md) and [deployment procedure](DEPLOYMENT.md) for the current measurements, flags and authorization gates. Public uploads now default to read-only checks and start paused.

Started 14 December 2026 (IST), baseline `eed325f`. The scope now covers software development, isolated local Gno testing and compatible app releases.

## Eligibility and protected deployments

- [Official event](https://dorahacks.io/hackathon/gnome-tavern/detail) confirmed the final screening cutoff at **16 December, 06:30 IST**, sponsored distribution by **16 December, 18:30 IST**, and final mainnet submission by **18 December, 06:30 IST**. Approval and organizer screening are separate.
- [Production health](https://rubric-protocol-gnoland.vercel.app/api/circuit/health) returned connected database, callable approved original Onyx realm and configured Gemini and signer. The [real settlement](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) returned HTTP 200.
- Mainnet block 2,276,276 reported the destination path absent and **0 GNOT** available. Read-only preflight requires 10.06 GNOT for the configured deposit cap and gas. No mainnet broadcast was sent.
- Public Onyx candidate path `proofcircuit/v2` was available. A permitted wallet signature and subsequent approval are required for public activation. The approved original realm remains the production settlement source.
- The previous signed-in DoraHacks inspection found no owner build and an Organizer Disclaimer requiring owner attestation. The local video and packet exist. Verify actual submission and screening from the owner's build record after access.

## Engineering baseline and remaining work

| Feature | Existing frontend, backend, storage and chain | Remaining work and release evidence |
| --- | --- | --- |
| Multi-agent verification | Hybrid deterministic adapters and Gemini traces in evidence store | Versioned run findings, critic and public Pit Wall, privacy-safe operational history |
| Circuit Builder | Existing Workbench, local drafts, GitHub import and capped Gemini suggestions | Draft versions, structured checks, optional descriptions and quality scoring |
| Race Engineer | Local audit of fetched sealed criteria and draft comparison | Artifact attachments, versioned advisory reports and explicit-consent semantic checks |
| Universal evidence | GitHub, exact text, JSON scalars, Gno package and event | Add bounded adapters and Evidence Lab, restrict remote egress |
| Agent Garage | Unsigned TypeScript runner and read-only Python SDK | Authenticated profile registry, matching, activity and reference workflows |
| Milestone escrow | Locally deployed candidate, atomic funding and native read UI | Capability-gated frontend, wallet calls and candidate testnet deployment |
| Reviewer consensus | Locally deployed candidate with commit, reveal and refunds | Signed browser flows and separate-wallet E2E on candidate |
| Native SDK and Gno evidence | Read methods, Python and TypeScript clients, pinned event validation | Consumer realm and typed extra evidence checks |
| Risk analysis | Advisory pattern and duplicate digest findings | Additional interpretable calibrated signals and reviewer view |
| Certificates and replay | Live portable archives, shareable QR, PNG badge and transaction replay | Expand candidate receipt and lifecycle support |
| Passport and Podium | Live wallet proof and reputation pages | Bounded leaderboard criteria, category and coverage disclosures |
| GitHub | Existing issue import and deterministic PR, commit and CI checks | Extended read-only evidence and authenticated webhook if credentials become available |
| Assignment, revision and team workflows | Open legacy bounties and immutable commitments | Candidate-only chain state, validated UI methods, regression tests and settlement evidence |
| Evidence recovery | Publish exact historical commitment and verify archive | Manifest and bounded recovery resources |
| Recommendations | Browser ranks the first public open page | Indexed filters and wallet preference integration |
| Activity Center | Browser-local read markers and recent public activity | Wallet-scoped durable preferences, notices and read receipts |
| Telemetry | Live queue, quota, network, index and receipt stats | Bounded historical aggregates and user-facing findings |
| Database and wallet authorization | Neon and SQLite evidence tables, signed review scope | Durable sessions, least-privilege private routes, migration and replay tests |
| Production and acceptance | Approved Onyx release and existing settlement are public | Validate additional compatible changes locally and on Vercel, record public candidate separately |
| Submission and documentation | Public Onyx evidence, raw demo assets and local materials | Verify media, update packet, push source, verify owner submission and sponsored funding |

## Verification record

The baseline release report is [RUBRIC_V2_FINAL_REPORT.md](RUBRIC_V2_FINAL_REPORT.md). Record test commands, results and actual deployments below when available.

## Technical progress

- Wallet sessions, Agent Garage and Activity Center are integrated through `/api/v2/session`, `/api/v2/agents` and `/api/v2/activity`. The browser/API integration test passed real cryptographic challenge validation with generated local test keys, wrong-origin rejection, concurrent nonce replay, public filters, wallet ownership, preference separation and sign-out.
- The candidate deployed to local realm `gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/proofcircuit/v22` at block 765. Local upload reported 67,768,196 gas and 84,377 bytes of storage. Ten Gno tests passed including exact native team balances, time-limited assignment and revision history. The signed local integration script passed reserved work, stale commitment rejection, independent review, revised proof, exact split payout, and sequential milestone funding.
- Evidence Lab parses bounded local text, structured data, document and image files. CSV checks share the same parser across preflight and durable verification. PDF and XLSX extraction passed in a browser, with responsive layout regression under recheck.
- Versioned verifier runs persist policy, attempt, duration, commitment identifiers, advisory risk findings and state. The authenticated Pit Wall presents scoped history. Multi-agent roles are deterministic pipeline components with an optional Gemini semantic evaluation, using the existing guarded verifier.
- Build and deployment are tracked separately. Retest the additive data model against isolated PostgreSQL before publishing.
- Candidate v23 added signed team consent and preserved exact distribution. The signed validator workflow, including the assignment, independent revision, proof replay and sequential milestones, passed. See [candidate evidence](docs/FINAL_DEPLOYMENT_REPORT.md). A separate native consumer deployed and read the original candidate interface on the same local validator.
- Teams, recommendation ranking, Wallet Passport skills, Podium, metrics, Developer Hub and verified GitHub subscriptions have integrated routes. Gno proof handling checks typed upload transactions, exact event attributes, source commitments and bounded live state. The isolated public HTTPS reader confirmed a real IANA response.
- The encrypted pre-release Neon backup was verified and restored against isolated PostgreSQL. PostgreSQL tests passed after fixing the numeric payout type returned by aggregate queries. No production schema changes were required to preserve historical rows.
- Chrome desktop and Firefox mobile smoke tests passed. Wallet and document browser tests passed with a separate supported release build and private local files.
- Live Vercel smoke on both desktop and mobile passed against the approved Onyx realm. Hosted challenge replay protection, secure session cookie, sign-out and unauthenticated access guards were checked with a generated wallet. The real historical payout proof still matches the original chain records.
- GitHub's signed ping and actual completed CI event returned HTTP 202. The production query returned the stored event. The native local candidate also passed typed deployment and source evidence validation.
- The local majority-governed consumer compiled against v23 and approved a verifiable contribution after two signed approvals. The actual Windows OCR adapter recognized text from a local image. The [technical report](RUBRIC_FINAL_COMPLETION_REPORT.md) captures release status and supported modes.
- The final software revision `1adec6d` passed GitHub Actions and Vercel production checks. The separate Gemini test suite finished with 26 passing tests. The original public proof was reverified after the production release.
