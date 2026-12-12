# Security model

This is testnet software. The chain is authoritative for escrow balances, authorization, deadlines and payments. Hash matching establishes that evidence agrees with a commitment. A model or reviewer can still make a wrong judgment.

## Controls

- Only the poster funds escrow or reclaims expired funds. Work submission, independent review, and settlement are checked in the realm. A successful payout deducts 2% rounded down to micro-GNOT. Rejection and eligible expiry refund the full bounty.
- The source candidate rejects a hold from an interested verifier and guards accumulated counters. The parked Onyx deployment still contains its original source. The hosted worker independently refuses to evaluate a task where its signer is a party.
- Production RPC reads use two configured trusted Onyx origins with chain ID and sync validation, bounded timeouts, and redirect refusal. Signed writes require Adena or the testnet verifier. Unknown chain state disables transaction actions.
- Operator and cron endpoints require distinct bearer secrets. The browser sends no keys. The hosted signer uses a dedicated funded testnet wallet and a checksum-pinned gnokey binary.
- Publish and recover require hash matches against the live task. A party can submit one signed dispute during an active held review. Independent review notes use a separate signing purpose. Both are public, domain-bound and replay resistant. They do not change finality, unlock times or settlement authority.
- Inputs and model outputs are bounded. Provider outages leave escrow awaiting verification. Reported evidence excerpts must exist in the submission for production AI approval. Unsupported or unverifiable evidence goes to manual review. The model has no file, shell or transaction tools.
- GitHub verification uses fixed public API paths, rejects redirects, limits bytes and time, and uses no executable code from submitted repositories. Missing or incomplete source evidence remains uncertain.
- Browser mutations require JSON and check origin where applicable. CSP blocks objects, external framing and unauthorized connections. Inline scripts are allowed for Next hydration. The extension schemes allow wallet integration. There is no claim of a nonce-only CSP.
- Vercel per-instance throttling is best effort. Durable quotas, leases and state checks cap verification regardless of the number of instances. Large-scale edge protection is outside the current free-tier setup.

## Public evidence and credentials

Only publish material intended to be public. Store no personal information, passwords or secrets in a rubric, submission or review. Database URLs, service keys, wallet mnemonics and operator tokens must remain in server-side secrets. Rotate credentials through the provider if exposed. Supply a sanitized testnet task ID and transaction hash when reporting a fault.
