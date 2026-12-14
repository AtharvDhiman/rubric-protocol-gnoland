# Rubric public and wallet APIs

Base URL for hosted reads is [Proof Circuit](https://rubric-protocol-gnoland.vercel.app). Development APIs use the configured loopback app. The chain ID and exact package path define each data namespace.

| Request | Response and access |
| --- | --- |
| `GET /api/circuit/health` | Chain, realm state, callable status and evidence database readiness. Configuration flags indicate installed providers. |
| `GET /api/circuit?id=<id>` | Current chain task, exact matching public evidence and indexed receipts. Bounty IDs are 32 lowercase hex characters. |
| `GET /api/proof?id=<id>&verify=1` | Fresh state, fee and exact matching block references for portable proof validation. |
| `GET /api/v2/workflows?id=<id>&viewer=<address>` | Capability marker plus task, workflow, panel and chain clock on the local candidate. Without the marker the page provides links to the standard bounty flow. The viewer query only affects public role hints. |
| `GET /api/v2/workflows?project=<id>` | Milestone project and exact task records. |
| `GET /api/v2/workflows?id=<id>&evidence=<digest>` | Text for a chain-committed proposal, revision reason or previous submission. A known digest without an off-chain copy has a null body. |
| `POST /api/v2/workflows` | `{"id":"…","content":"…","tx":"…"}` publishes text whose canonical digest appears in the current workflow. `tx` is optional and serves as a lookup hint. |
| `GET/POST /api/v2/session` | Read the active wallet session or create a one-time challenge, sign in, or sign out. |
| `GET/POST /api/v2/agents` | Public profile lookup or a filtered, cursor-paginated directory. A signed-in owner can create or update their own profile. |
| `GET/POST /api/v2/activity` | Private notices for the signed-in wallet. POST actions `refresh`, `read` with an ID, or `preferences` with lifecycle, deadline and category settings. |
| `GET/POST /api/v2/teams` | Private team roster and invitation state. Actions `create`, `invite`, `accept`, `remove` and `leave` use the signed-in actor. |
| `GET /api/v2/runs?id=<id>` | Recent run metadata and queue status for the poster, submitting worker or an authorized reviewer. |
| `POST /api/v2/audit` | Private, bounded semantic draft review. Submit `{"id":"…","content":"…","consent":true}` with a wallet session. |
| `GET /api/v2/recommendations?category=Code&q=guide` | Indexed open bounties. A signed-in request can use the wallet's settings and qualifying history. |
| `GET /api/v2/podium?category=Code` | Up to 20 ranked contributors. Results include index coverage and exact split-team earnings. |
| `GET /api/v2/metrics?days=7` | Aggregate outcomes and measured duration for 1, 7 or 30 days, with existing queue status. |
| `GET /api/v2/github/issue?url=<github issue URL>` | Read a canonical public issue and a bounded title and description. |
| `POST /api/v2/github/events` | Receives authenticated public pull request and workflow events. Requires `RUBRIC_GITHUB_WEBHOOK_SECRET` and `RUBRIC_GITHUB_REPOS`, exact raw-body SHA-256 HMAC, unique GitHub delivery UUID and JSON payload digest. |
| `GET /api/v2/github/events?repo=owner/name` | Recent display-safe links from a configured public subscription. |

## Wallet session

Request a challenge with `{"action":"challenge","wallet":"g1…"}`. Use Adena's arbitrary-message signature on the returned `data` and `purpose`. Send `{"action":"sign-in","wallet":"g1…","nonce":"…","expires":0,"proof":{…}}` with the actual server expiry. Browser requests must come from the configured origin. On success the server sets an eight-hour HttpOnly cookie. Send `{"action":"sign-out"}` to revoke it.

Mutation errors use an `error` string and relevant HTTP status. Typical cases are `400` invalid input, `401` missing wallet authentication, `403` failed origin or signature check, `404` absent or inaccessible resource, `409` stale state or incorrect evidence, `413` size limit, `429` temporary rate or provider quota, and `503` an unavailable dependency. Signed wallet transactions use the Gno realm directly.
