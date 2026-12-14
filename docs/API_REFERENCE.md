# V2 API

| Method and route | Use |
| --- | --- |
| `POST /api/v2/rubric` | Draft suggestions. JSON fields are title, category, deliverables, currentCriteria and explicit consent. Constrained by provider budgets and response validation. |
| `GET /api/v2/github/issue?url=` | Public GitHub issue import, using the exact GitHub URL without query arguments |
| `GET /api/v2/passport?wallet=` | Scoped indexed observations and up to twelve related task references |
| `GET /api/v2/proof-badge?id=` | Embeddable PNG for a paid bounty with a complete matching chain reference |
| `GET /api/proof?id=<id>&verify=1` | Fresh chain and receipt reference for independent proof comparison |

Errors use JSON and callers should handle HTTP failures. Workbench local draft auditing needs no endpoint. Gno evidence checks are performed through authorized settlement processing. [Existing API and SDK](../API.md)
