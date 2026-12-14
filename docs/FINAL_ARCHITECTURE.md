# Rubric architecture

```mermaid
flowchart LR
  Wallet[Adena wallet] --> Realm[Gno realm and escrow]
  Wallet --> Login[Origin-bound wallet session]
  Login --> Web[Next.js workspaces]
  Web --> Index[(Neon Postgres or local SQLite)]
  Realm --> Index
  Index --> Judge[Guarded verification pipeline]
  Judge --> Gemini[Optional Gemini semantic review]
  Judge --> Signer[Authorized testnet verifier]
  Signer --> Realm
  Realm --> Proof[Portable proof and chain reference]
  Index --> Proof
  Artifacts[Browser-local files] --> Lab[Evidence Lab and Race Engineer]
```

The existing circuit remains the primary flow for bounty submission, review and proof. The Workflow Garage discovers an explicit candidate capability to expose milestones, invite and selection modes, independent revisions, team shares and fixed disputes. UI authorization hints complement the actual realm checks.

The verification pipeline classifies immutable criteria, checks deterministic evidence, records requirement, technical, evidence, security and critic findings, then evaluates eligible semantic conditions. The critic applies grounded evidence and guarded decision rules. Same-provider corroboration remains labeled.

Public proofs derive data from the exact chain and realm, carry commitment-matched evidence, and verify block receipts on demand. A separate native consumer can import Gno validators for settlement checks. Public API coverage and private wallet interfaces are documented in [the API reference](FINAL_API_REFERENCE.md).
