# Evidence Availability & Replication

Rubric anchors SHA-256 commitments on-chain in `proofcircuit.gno` while keeping full deliverables, Manifest v2 documents, and portable proof bundles recoverable across Neon PostgreSQL and content-addressed exports (`web/lib/server/replication.ts`, `/api/v2/evidence/manifests`).

## Manifest v2 Schema & Privacy Rules

Every inspected artifact emits a canonical v2 manifest containing:
- `version: 2`, `evidenceId`, `sha256`, `evidenceType`, `source`, `capturedAt`, `adapterVersion`, `verificationPolicy` (`rubric-evidence-v2`)
- `privacy`: `"public"` | `"private"` | `"restricted"`
- `availability`: `"local"` | `"observed"` | `"database"` | `"replicated"`
- `checks` & `limitations`

## Recovery & Storage Tiers

1. **On-Chain Authoritative Commitments**: Rubric, submission, verdict, proposal, and dispute hashes reside permanently inside Gno contract state.
2. **PostgreSQL / SQLite Storage (`evidence`, `evidence_manifests`)**: Stores indexed deliverable records and v2 manifests with foreign-key / composite scope isolation.
3. **Portable Hash-Verified Archives (`buildPortableEvidenceArchive` / `verifyAndImportEvidenceArchive`)**: Exports complete bundles with a top-level canonical SHA-256 `archiveDigest`. Imports reject any payload whose recomputed digest fails integrity verification and insert missing rows idempotently (`ON CONFLICT DO NOTHING`).
4. **Optional Kubo/IPFS External Replication (`IpfsStorageAdapter`)**:
   - Enabled only when `RUBRIC_IPFS_API_URL` points to an operator-managed Kubo node (loopback HTTP or HTTPS; zero paid pinning services required).
   - **Strict Privacy Enforcement**: Strictly refuses `"private"` or `"restricted"` evidence (`HTTP 403`). Only `"public"` manifests may replicate, and every write immediately verifies `GET/POST /api/v0/cat` byte digest parity before recording `external_ref` and `last_verified_at`.
   - When `RUBRIC_IPFS_API_URL` is unconfigured, Rubric accurately discloses local-database + portable-archive availability without claiming decentralized persistence.
