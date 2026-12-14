# Evidence adapters

| Criterion form | Required evidence | What is checked |
| --- | --- | --- |
| `Contains exact text: <literal>` | Public committed submission text | NFC-normalized exact inclusion |
| `JSON field: field = true` | One bounded JSON object | Own top-level field matches the sealed scalar. Repeated field names and unsafe numeric values require review. |
| `GitHub repository file: owner/repo README.md` | Canonical repository reference with full commit SHA | Public GitHub recognizes the exact pinned commit and path |
| `GitHub closes issue: owner/repo#123` | Canonical public PR reference | The reference is actually merged and its merge commit matches the closure event |
| `Gno live package: gno.land/r/name/project` | `Gno package: gno.land/r/name/project` | Configured chain returns live metadata for the exact path |
| `Gno event: gno.land/r/name/project ExampleEvent` | `Gno transaction: <lowercase hex hash>` | Exact successful event appears in the transaction reconstructed from confirmed block bytes |

```mermaid
flowchart LR
  A[Sealed criterion and committed submission] --> B[Classify expected format]
  B --> C[Run bounded adapter]
  C --> D[Pass, fail or uncertain]
  D --> E[Commit findings with the authorized verdict]
```

The Gno adapter uses a trusted synchronized RPC for the configured network. It confirms an event and package identity. An event's presence cannot prove unstated behavior. Arbitrary URL fetching, private repositories, document OCR and executable evidence remain outside these adapters.
