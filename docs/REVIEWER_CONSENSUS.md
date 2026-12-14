# Reviewer consensus

`SealWithPanel` fixes three to five authorized reviewers and an absolute majority quorum. A panel member cannot submit as the worker. The candidate excludes the original verifier and the parties. If an automated proposal is challenged, the reviewers commit for twelve hours and can reveal until the existing bounty grace expires. The panel permission comes from the realm's operator. Selection comes from the creator at funding.

```mermaid
flowchart LR
  A[Automated verdict challenged] --> B[Vote commitments]
  B --> C[Commit cutoff]
  C --> D[Bound reveals]
  D -->|Matching quorum| E[Settle and commit transcript]
  D -->|Deadline with no quorum| F[Poster may reclaim]
```

Commitments hash the UTF-8 string formed by joining `rubric-panel-v1`, realm path, bounty ID, proposal digest, dispute digest, reviewer address, `true` or `false`, evidence SHA-256 and a private random 16-byte hex nonce with `|`. Keep the nonce and choice local until the reveal phase. The outcome uses the eligible matching votes that produce the quorum. The checked transcript is available from `:panelverdict/<id>`. Open candidate Gnoweb `:stewards/<id>` for membership, timestamps and vote state. Public Onyx continues to use its original independent review rules.
