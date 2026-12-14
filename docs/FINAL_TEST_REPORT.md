# Software release tests

Tests exercise the built application, local chain and PostgreSQL separately. Local test GNOT is fixture currency. Public chain observations refer only to the existing approved Onyx release.

| Check | Evidence |
| --- | --- |
| Gno unit and policy tests | Ten passed on Gno v1.8.1. Covers normal escrow, refund, challenge, panel majority, sequential milestones, revisions, exclusivity and exact team shares. |
| Signed local validator E2E | `web/scripts/e2e-workflows.ts` exercises signed wallet actions, evidence API, revision commitments, native payouts, negative authorization paths and project funding. |
| Browser session and privacy | `web/scripts/test-wallet-web.mts` uses valid signed local fixture messages, rejects wrong origin and nonce replay, and verifies private notes, teams and public profile boundaries. |
| Browser PDF and XLSX | `web/scripts/test-artifact-browser.mts` verifies text-layer PDF extraction, cached workbook data and private manifest export without uploading the file. |
| Python | Two baseline client checks passed. The native consumer independently imports and reads Rubric state on the local validator. |
| Backup and migration | An encrypted, transaction-consistent Neon snapshot was restored against all six original core table definitions in isolated PostgreSQL. The app's schema migrations are additive. |
| External document read | Isolated program verified the IANA reserved domains page with an HTTPS 200 response, matched text and computed content digest. |
| Dependencies | Production npm audit reported zero vulnerabilities. |
