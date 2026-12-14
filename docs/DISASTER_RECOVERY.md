# Operator Disaster Recovery Runbook

This runbook covers automated and manual recovery procedures tested against isolated SQLite/PostgreSQL instances via `web/scripts/verify-recovery.ts`.

## Recovery Matrix & Measured Timings

| Failure Scenario | Built-In Mitigation | Operator Procedure | Measured Isolated Timing |
| --- | --- | --- | --- |
| **Lost Verifier Job Lease** | `claimVerifierJob` 180s lease expires automatically | Trigger `POST /api/v2/verifiers` `{ action: "recover-timeouts" }` | `128.02 ms` (`verify-recovery.ts`) |
| **Lost Agent Worker Lease** | `agent_jobs` 120s lease + max 5 attempts + deadline guard | Trigger `POST /api/v2/agents/jobs` `{ action: "recover" }` | `7.12 ms` (`verify-recovery.ts`) |
| **Gemini / AI Provider Outage** | Exponential retry + `ProviderCircuitBreaker` + deterministic fallback | Semantic clauses route safely to `needs_manual_review`; zero auto-payouts | `238.11 ms` (`verify-recovery.ts`) |
| **Database Restore / Missing Archive** | Canonical SHA-256 `archiveDigest` verified on import | Export via `GET /api/v2/evidence/manifests?task=...&export=1`; restore via `action: "import"` | `11.04 ms` (`verify-recovery.ts`) |
| **Gno RPC Outage or Index Lag** | Blockchain state remains authoritative; Safety Car surfaces incomplete-coverage warnings | Verify secondary RPC endpoint and re-run `scripts/monitor.mjs` index checkpoint | Bounded read-only recovery |
| **Failed Migration / Bad Deploy** | Additive-only `CREATE TABLE/INDEX IF NOT EXISTS` wrapped in `pg_advisory_xact_lock` | Roll back Vercel deployment to prior immutable build via Vercel CLI (`vercel rollback`); DB stays compatible | Zero destructive schema drops |

## Invariants Guaranteed During Recovery

- **Zero Duplicate Payouts / Votes**: Gno smart contracts reject duplicate `CastVerifierVote`, `RecordVerdict`, and double-settlement transitions at consensus level.
- **Zero Tampered Proofs**: `verifyAndImportEvidenceArchive` recomputes SHA-256 over the entire archive prior to writing any row.
- **Preservation of Neon State**: Never reset production database tables; all v2 schema extensions are purely additive.
