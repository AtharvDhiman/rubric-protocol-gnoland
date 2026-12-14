# Evidence adapters

| Criterion form | Required evidence | What is checked |
| --- | --- | --- |
| `Contains exact text: <literal>` | Public committed submission text | NFC-normalized exact inclusion |
| `JSON field: field = true` | One bounded JSON object | Own top-level field matches the sealed scalar. Repeated field names and unsafe numeric values require review. |
| `JSON value: /scores/0/points >= 80` | Bounded JSON with the selected path | Nested scalar comparison or array and property condition using JSON Pointer. |
| `CSV range: score 0 to 100` | Original CSV as committed text | Numeric ranges, data-row counts, unique values and named columns. |
| `GitHub repository file: owner/repo README.md` | Canonical repository reference with full commit SHA | Public GitHub recognizes the exact pinned commit and path |
| `GitHub closes issue: owner/repo#123` | Canonical public PR reference | The reference is actually merged and its merge commit matches the closure event |
| `Gno live package: gno.land/r/name/project` | `Gno package: gno.land/r/name/project` | Configured chain returns live metadata for the exact path |
| `Gno event: gno.land/r/name/project ExampleEvent` | `Gno transaction: <lowercase hex hash>` | Exact successful event appears in the transaction reconstructed from confirmed block bytes |
| `Gno deployment: gno.land/r/name/project` | `Gno transaction: <lowercase hex hash>` | A successful typed package upload matches the creator, height and live package path. |
| `Gno state: gno.land/r/name/project config feeBps = 200` | `Gno package: gno.land/r/name/project` | Approved public render fields match the sealed scalar at the time of inspection. |
| `Gno source SHA-256: gno.land/r/name/project proofcircuit.gno <hash>` | `Gno package: gno.land/r/name/project` | SHA-256 of the exact source bytes returned through the public RPC. |

```mermaid
flowchart LR
  A[Sealed criterion and committed submission] --> B[Classify expected format]
  B --> C[Run bounded adapter]
  C --> D[Pass, fail or uncertain]
  D --> E[Commit findings with the authorized verdict]
```

The Gno adapter uses a synchronized RPC for the configured network. Event checks confirm a typed event, path, and any specified exact attribute. Arbitrary URL fetching and executable evidence remain outside the hosted verifier.

## Local file inspection

The [Evidence Lab](https://rubric-protocol-gnoland.vercel.app/evidence) workflow inspects bounded files and exports a manifest in the browser. On Windows, the optional `scripts/inspect-image-ocr.ps1` reader returns local OCR text and a SHA-256 digest using an installed Windows recognition language.

```powershell
powershell.exe -NoProfile -File scripts/inspect-image-ocr.ps1 -Path .\artifact.png -Contains "required heading"
```

Local OCR manifests are advisory. A scan without a text layer can be checked by providing an image of the relevant page to the local reader.

The isolated website or REST reader issues one bounded HTTPS request and returns a content digest, response checks and either a text search or JSON Pointer result.

```bash
cd web
npx tsx scripts/inspect-remote-evidence.mts https://www.iana.org/domains/reserved website "Example domains"
```
