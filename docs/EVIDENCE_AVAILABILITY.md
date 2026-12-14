# Evidence availability and recovery

The realm records commitments. The evidence service stores the preimages needed to recheck them. A wallet signature authorizes access to private metadata. Downloading a recovery file does not move escrow.

## Access and consent

- In Evidence Lab, inspect a file locally. Review the findings before saving. A saved manifest may contain derived text. Treat the downloaded JSON as sensitive and keep a private copy of the original file.
- `GET /api/v2/evidence/manifests?task=…` shows public manifests plus any belonging to the signed-in viewer. The nullable `owner_wallet` migration keeps older nonpublic records without a reliable owner hidden. Restore these only after independent ownership review.
- Add `&export=1` for a portable archive. Anonymous users and unrelated wallets see public manifests. For bounty IDs, the signed-in poster or worker can also export committed evidence and their own nonpublic manifests. Add `&public=1` to restrict the export to public metadata. Database counters do not prove on-chain payment.
- A manifest is immutable for a given scope, task and evidence ID. A duplicate save returns a conflict. A signed-in participant may import missing bounty data. Repository snapshots under `github:` are reserved for the public GitHub adapter. Arbitrary external keys carry no proof of authorship.

## Integrity and limits

The version 2 archive digest covers the version, task ID, entries and manifests in canonical JSON. The timestamp is informational. Each submission, workflow detail, rubric, verdict, assessment or hold must also match a current chain commitment, including supported revision history. Unconfirmed staged assessments are excluded. Imports use a database transaction and skip existing rows. A checksum detects corruption. It cannot authenticate claims written into an arbitrary manifest or prove the original artifact is available.

The endpoint accepts a maximum 2,000,000-byte import request including its wrapper and up to 50 entries and 50 manifests. Individual saved manifests are limited to 64,000 bytes. Keep separate database backups for large archives, signed review history and administrative recovery. Review the manifest visibility labels before importing. Public manifests require `publishPublic: true`. Restored records start in database storage and any claimed replication status is discarded.

## Optional public replication

Set `RUBRIC_IPFS_API_URL` only for an operator-managed Kubo node. A public manifest's owner may explicitly replicate it. Private and restricted manifests are refused. The server compares the readback SHA-256 before saving the CID. Retention depends on the operator's pinning policy. Leave the adapter unset for local and database-only operation. See [the recovery drill](DISASTER_RECOVERY.md).
