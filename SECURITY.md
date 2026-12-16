# Security model

Rubric is testnet software. The Gno realm holds escrow, validates callers and authorizes changes to balances. A digest can establish that supplied evidence matches a commitment. It cannot establish whether a report is truthful, whether the model is correct or whether the people behind different wallet addresses are independent.

The controls below describe repository code. The original Onyx deployment retains its own contract and historical proofs. Confirm the package path, network and capabilities before relying on a feature. Consult the [mainnet release record](MAINNET_READINESS.md) for deployment evidence. No independent security audit is claimed.

## Roles and custody

| Role | Authority and limits |
| --- | --- |
| Poster | Funds the exact bounty, manages eligible assignments, and may cancel or reclaim only when the selected contract permits it. |
| Worker or team | Commits work before the relevant deadline. The designated team lead submits for the team. The candidate fixes recipients and amounts at funding. |
| Verifier | The configured signer may submit a hold or a decision on an eligible submitted bounty. The worker checks its key address against the realm and excludes the poster, worker and team recipients. |
| Reviewer | An authorized, eligible reviewer can decide a hold or ordinary dispute. The candidate excludes parties, team members, quorum members, the fee recipient, current verifier, proposal signer and original automatic holder. Panel disputes require eligible matching commit/reveal votes. |
| Quorum member | Membership is sealed on funding. Each member may vote once on the exact submission within the voting window. Matching votes start the challenge period. |
| Admin | Controls verifier and fee addresses, reviewer and quorum eligibility, bounty limits and the pause on new tasks. The bootstrap address initially holds the operator roles. Configure distinct operators before accepting work. |

[Realm source](realm/proofcircuit.gno) checks the caller and funds. Funding requires an exact single `ugnot` amount. Other candidate mutations reject attached coins. An approved bounty pays the worker or team after a 2% fee rounded down in `ugnot`. Rejection and eligible expiry return the full bounty. The realm checks accounting capacity and closes a task before sending its final transfers. A terminal task cannot be settled or reclaimed again.

Adena controls user transactions. The web app runs mainnet in read-only mode. The server verifier and the optional automatic quorum runner use dedicated signing keys for development or Onyx. A compromised authorized signer can still submit a bad judgment within its realm permissions. Use separate wallets, narrow operator access and challenge or quorum modes when appropriate. Keep a public deployment wallet separate from any hosted signer.

## Assessment and transaction safeguards

- The [verification policy](web/lib/server/verification-policy.ts) reuses trusted evidence adapters. GitHub checks use fixed API paths and reject redirects. Authenticated reads should use a token limited to public repositories. Gno checks use the configured chain. A missing or unsupported external result leaves the criterion uncertain.
- The [judge](web/lib/verifier.ts) treats submitted text as untrusted and omits the worker address field from provider prompts. It flags recognizable instruction overrides, fake verdicts, control characters and some credential formats. Pattern checks can miss attacks and can flag innocent quotations. They provide no guarantee against prompt injection or secret disclosure.
- The judge validates structured output, requires one ruling per clause, recomputes approval and checks evidence excerpts. The automatic confidence floor is 70 and operators can raise it. An inconclusive judgment or failed required corroboration leads to review. An outage leaves the job awaiting retry. A refusal cannot trigger a fallback vote from another model.
- [Multi-provider comparisons](docs/MULTI_PROVIDER_AI.md) are advisory. The model has no shell, wallet, transaction or fee-setting tools. The [worker](web/lib/server/verify.ts) constructs only `RecordHold` and `RecordVerdict` calls. Before signing, it rechecks the wallet, current task, deadline, scope, saved assessment digest and both evidence commitments.
- A signer lease, unique verification job, bounded attempts and a second chain read reduce duplicate broadcasts. A known transaction hash is saved before checking for confirmation. A missing receipt can indicate index lag. Check the chain before intervention if communication fails during signing. The on-chain state machine is the final protection against duplicate settlement.
- Unsigned retries from older policies without a bound bounty and scope fail validation. Review these jobs against the current contract and original evidence before recovery. Historical signed receipts and published digests retain their original format.

## Independent voting and SDKs

The [quorum runner](docs/VERIFIER_NETWORK.md) defaults to preparation only. Automatic signing requires explicit opt-in, a local key, a writable evidence directory and locally configured network values. The runner verifies current membership, timing, conflict rules, submission and rubric against the trusted RPC. The application supplies candidate job IDs and published evidence. It cannot select the runner's signing RPC. A report published through the API must match a confirmed on-chain vote.

The [TypeScript SDK](web/lib/agent-sdk.ts) delegates transaction approval to the caller's wallet implementation. A wallet adapter must verify the expected chain, realm, method, arguments and amount before signing. The [Python SDK](sdk/python/rubric_client.py) performs reads and digest checks. The [native consumer](examples/native-consumer/README.md) verifies task settlement and submitter attribution. An attestation proves wallet attribution only, with no evidence of who controlled that wallet or whether an agent acted autonomously.

## Web sessions and database boundaries

- [Wallet sign-in](web/lib/server/session.ts) uses a two-minute challenge scoped to the origin, wallet, chain, realm and purpose. Claiming the challenge once creates an eight-hour session with a random token in an HTTP-only, SameSite Strict cookie. HTTPS enables a secure host-only cookie. The database stores its token digest. A session cannot authorize a blockchain transfer.
- Session mutations check the origin. JSON mutations reject cross-site browser requests and check the expected origin where configured. Use separate strong operator and cron bearer secrets. The application CSP permits inline Next.js hydration and wallet extension access. Keep application dependencies and installed wallet extensions trusted.
- Vercel request throttling is per instance. Durable quotas and database leases provide additional controls across instances. Provider billing still depends on the chosen account and model. Use deterministic checks or a configured free quota and disable unneeded paid services.
- PostgreSQL uses an advisory transaction lock during schema initialization. SQLite serializes transaction work locally. The additive `owner_wallet` migration leaves legacy manifests without an owner. Nonpublic rows with unknown ownership stay inaccessible through the manifest API until provenance is established separately.
- The [manifest API](web/app/api/v2/evidence/manifests/route.ts) checks wallet ownership for nonpublic manifests and replication, and participation for bounty archive management. Duplicate IDs cannot overwrite an existing manifest. [Archive recovery](web/lib/server/replication.ts) validates the digest, rehashes included evidence against confirmed commitments and restores missing rows transactionally. Manifest metadata alone cannot authenticate the underlying artifact.
- Only the publishing wallet can send an explicitly public manifest to configured IPFS storage. The adapter checks the SHA-256 readback. Imported external availability claims require a fresh verification. Public replication can create persistent copies outside the operator's control.
- [Remote inspection guards](web/lib/server/remote-guard.ts) restrict targets to public HTTPS hostnames and reject private, loopback, link-local and reserved IP ranges. Provider endpoints come from operator configuration and can use local HTTP only on loopback.
- [Browser OCR](web/lib/ocr-browser.ts) processes PNG or JPEG files in a local worker with 1 MB, 16 megapixel and 4,096-pixel dimension limits. [Optional vision analysis](web/app/api/v2/vision/route.ts) requires a wallet session, explicit consent and available quota. A screenshot or model interpretation alone cannot prove authenticity.
- Agent idempotency keys include the wallet, task and capability. Expired job tokens cannot complete current agent or verifier work. GitHub subscription updates check the original owner. These database rules manage off-chain state and confer no authority over escrow.

## Public evidence and reporting

Assume that published rubrics, submissions, reasons and reports can be copied permanently. Never include passwords, recovery phrases, tokens or personal information. The semantic provider receives the text supplied for assessment, including any sensitive content embedded by the author. Keep credentials in server-side secrets and isolated operator keyrings. If exposure is suspected, rotate affected credentials through the issuing service.

[CI](.github/workflows/verify.yml) includes dependency checks and a redacted secret scan of the tracked tree and introduced changes. Earlier project records note a removed token-like example in an old README. Its validity is unknown. A clean scan of the working tree cannot establish that git history is secret-free.

Report an issue privately to the maintainer with the affected version, chain, realm, sanitized testnet task ID, transaction hash if available, and reproducible steps. Exclude private keys, wallet backups, bearer tokens and database URLs.
