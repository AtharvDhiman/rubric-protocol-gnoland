# Security model

This is testnet software. The chain is authoritative for escrow balances, authorization, deadlines and payments. Hash matching establishes that evidence agrees with a commitment. A model or reviewer can still make a wrong judgment.

## Controls

- Only the poster funds escrow or reclaims expired funds. Work submission, independent review, and settlement are checked in the realm. A successful payout deducts 2% rounded down to micro-GNOT. Rejection and eligible expiry refund the full bounty.
- The source candidate rejects a hold from an interested verifier and guards accumulated counters. Active Onyx runs the earlier deployed source. The hosted worker refuses to evaluate a task where its signer is a party.
- Production RPC reads use two configured trusted Onyx origins with chain ID and sync validation, bounded timeouts, and redirect refusal. Signed writes require Adena or the testnet verifier. Unknown chain state disables transaction actions.
- Operator and cron endpoints require distinct bearer secrets. The browser sends no keys. The hosted signer uses a dedicated funded testnet wallet and a checksum-pinned gnokey binary.
- Publish and recover require hash matches against the live task. On the active Onyx contract, a party can submit one signed public request during a hold. The candidate adds a chain-enforced dispute tied to the original proposal, with settlement blocked until an independent resolution or eligible expiry. Signed review notes use a separate purpose and a domain-bound nonce.
- Proof Explorer compares the archive against fresh realm state and successful events from approved RPC nodes. A matching hash commits evidence bytes. The trust model still includes RPC operation, verifier judgment, reviewer authorization and the continued availability of evidence.
- Inputs and model outputs are bounded. Provider outages leave escrow awaiting verification. Reported evidence excerpts must exist in the submission for production AI approval. Unsupported or unverifiable evidence goes to manual review. The model has no file, shell or transaction tools.
- GitHub verification uses fixed public API paths, rejects redirects, limits bytes and time, and uses no executable code from submitted repositories. Missing or incomplete source evidence remains uncertain.
- Browser mutations require JSON and check origin where applicable. CSP blocks objects, external framing and unauthorized connections. Inline scripts are allowed for Next hydration. The extension schemes allow wallet integration. There is no claim of a nonce-only CSP.
- Vercel per-instance throttling is best effort. Durable quotas, leases and state checks cap verification regardless of the number of instances. Large-scale edge protection is outside the current free-tier setup.
- The mainnet app configuration serves read-only inspection. Application broadcasts and automated verifier signing are restricted to development and Onyx. Mainnet deployment uses a local operator wallet and an explicitly approved broadcast.

## Public evidence and credentials

Only publish material intended to be public. Store no personal information, passwords or secrets in a rubric, submission or review. Database URLs, service keys, wallet mnemonics and operator tokens must remain in server-side secrets. Rotate credentials through the provider if exposed. Supply a sanitized testnet task ID and transaction hash when reporting a fault.

## Quorum trust and authorization

- A quorum vote is a Gno transaction from a named wallet. The on-chain caller, sealed membership, task, exact submission hash, one-vote limit and voting window bind it to the bounty. The published report additionally binds the chain ID, realm, rubric, outcome, confidence and policy. The API validates the report digest against the confirmed vote before storing it.
- The poster and settlement operators are excluded when the roster is sealed. A member cannot submit work or resolve a dispute for its own quorum bounty. Two or three matching votes start the sealed challenge period. Conflicting or late votes cannot release funds.
- The realm admin approves who can join future rosters. Distinct wallet signatures establish distinct keys. Operational independence depends on who controls those keys and how each report is produced. Verifiers can all choose the same Gemini provider. Confidence describes the assessment and carries no cryptographic assurance of its correctness.
- Authenticated GitHub reads are optional and limited to configured public repositories. The API checks public visibility around each authenticated read and fails closed on a mismatch. Never use a token with access to private data.
- The dependency and secret scans run in CI. A full historical scan flagged a removed CoinGecko token-like value in an old README. Its validity is unverified. The original repository and its history were left intact.
