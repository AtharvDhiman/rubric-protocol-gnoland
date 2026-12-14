# Public API and SDK

The active deployment uses Onyx. Reads need no wallet. Writes publish supporting evidence after the matching commitment appears on-chain. Adena or the authorized verifier signs the actual realm transaction.

| Request | Result |
| --- | --- |
| `GET /api/circuit` | Bounty marketplace, network and availability |
| `GET /api/circuit?id=<id>` | Direct realm state and checked evidence for one bounty |
| `GET /api/circuit?view=stats` | Realm totals and application availability |
| `GET /api/circuit/health` | Public configuration and service readiness |
| `GET /api/proof?id=<id>` | Portable proof bundle |
| `GET /api/proof?id=<id>&verify=1` | Fresh chain reference with height, state and confirmed receipts for independent bundle comparison |
| `GET /api/proof?q=<wallet>` | Indexed wallet activity and qualifying bounty records |
| `GET /api/proof?q=<hash>` | Indexed transaction and commitment matches |
| `POST /api/circuit` | JSON evidence publication or an authenticated operator action |

Marketplace filters include `q` for title or ID, `minimum` for minimum reward in GNOT, `due` for an inclusive UTC date in `YYYY-MM-DD`, and `sort=reward` or `sort=deadline`. Use `page` for sorted queries and the returned cursor for default ordering. Search and wallet results reflect the indexed scope. Read the exact bounty endpoint for confirmed state. The fresh proof endpoint returns an error if the required services are unavailable. A confirmed chain match still requires the verifier to check the returned state and evidence against the bundle.

### Independent verifier endpoints

| Request | Behavior |
| --- | --- |
| `GET /api/v2/quorum` | Chain and realm capability. `version: null` indicates no enabled quorum on the configured realm. |
| `GET /api/v2/quorum?id=<bounty>` | Sealed roster, threshold, recorded votes, deadlines and available committed reports. |
| `GET /api/v2/quorum?wallet=<address>` | Verifier registry status, vote totals, decisive votes and last activity. |
| `GET /api/v2/quorum?wallet=<address>&jobs=1` | Indexed uncast assignments. Use `cursor=<nextCursor>` to continue through the bounded result pages. Each returned task is checked against current realm state. |
| `POST /api/v2/quorum` | Publish `{ "assessment": {...}, "tx": "<optional-confirmed-transaction-hash>" }` once the matching wallet vote appears. No server signer is called. The chain commitment authenticates the report. |

POST requests require same-site JSON and a valid report body of at most 24,000 bytes. A commitment or actor mismatch returns 409, invalid data returns 400 and throttling returns 429. The optional transaction hash is a receipt indexing hint. A response with `receiptIndexed: false` still confirms that the matching report was stored.

Operators can prepare a report with `npx tsx scripts/prepare-verifier-vote.ts <app-origin> <bounty-id> <verifier-wallet> <new-report.json>` from `web`. Configure the same chain and realm as the application. The command prints the unsigned `CastVerifierVote` arguments. Sign in the [Workflow tools](https://rubric-protocol-gnoland.vercel.app/workflows) on a compatible realm.

The source [TypeScript SDK](web/lib/agent-sdk.ts) is reusable within the project:

```ts
const client = new RubricClient("https://rubric-protocol-gnoland.vercel.app");
const { tasks } = await client.listBounties({ status: "OPEN", minimum: 0.1 });
const id = "c9290d29d5304349a18bd709e74a9262";
const { bundle } = await client.proof(id);
const result = await client.verifyProof(bundle);
```

Use `getBounty`, `getProtocolStats`, `getSettlementStatus` and `getReputation` for read integrations. Reputation returns the wallet's earnings in the `gnot` field in micro-GNOT, the realm's integer accounting unit. `prepareAgentSubmission` derives the canonical work hash locally. `submit` requires a caller-supplied testnet wallet adapter. `publish` can be retried safely after confirmation. The SDK source is included in the repository.

See the [endpoint and operator reference](API_DOCUMENTATION.md) for existing payloads and worker recovery.
