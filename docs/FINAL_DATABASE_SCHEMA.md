# Final database schema

Existing evidence, receipts, queue history, task index and monitor records stay in place. The Postgres migration uses an advisory transaction lock and additive definitions. SQLite uses equivalent strict tables for development. Chain state remains authoritative.

| Table | Purpose and isolation |
| --- | --- |
| `wallet_sessions` | One-time UUID challenge keyed by namespace, with origin, wallet, expiry and a unique SHA-256 session token digest. Challenge claim is an atomic conditional update. |
| `agent_profiles` | One public profile per wallet and namespace. Ownership comes from the verified session. |
| `teams`, `team_members` | Private rosters and authenticated invitations, with fixed ownership, bounded membership slots and a scoped foreign key. Participant consent and allocations for a funded team live in Gno. |
| `notification_preferences`, `wallet_notifications` | Private category subscriptions, delivery timestamps, stable reminder IDs and read times keyed by signed wallet. |
| `verification_runs` | Run UUID, bounty, commitments, policy identifier, attempt number, timestamps, outcome and bounded findings. Expired attempts can be distinguished from current work. |
| `revision_receipts` | Replay receipts for revision request and replacement submission, with deduplication by method and transaction. |
| `github_events` | Public repository events filtered by an explicit allowlist. Scoped delivery and raw payload digest uniqueness prevent duplicate writes. |

Durable notices and run metadata have a 90-day retention window. Cleanup is bounded by scope and uses the normal access path. Evidence recovery accepts only text or proof objects matching an already-recorded commitment. Original data remains readable after deployment. The encrypted production snapshot was restored into isolated PostgreSQL temporary tables and checked against the six original core tables.
