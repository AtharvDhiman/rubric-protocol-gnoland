# Milestone escrow

The isolated contract candidate's `SealProject` can accept two to six independently accounted milestones in one exact funding transaction. The sealed plan contains each milestone ID, rubric hash, deadline and reward. The creator chooses sequential or independent mode at funding. A sequential milestone can accept work after its immediate predecessor pays. The existing deadline, reclaim and cancellation rules apply per milestone.

```mermaid
flowchart LR
  A[Exact project funding] --> B[Open milestone]
  B --> C[Committed submission]
  C --> D[Verdict or challenged decision]
  D --> E[Worker payment and fee]
  D --> F[Creator refund]
  E --> G[Unlock next sequential milestone]
```

Encode each row as `id:rubricDigest:unixDeadline:microGnot` and join rows with commas. Open `:project/<project-id>` in the candidate's Gnoweb to inspect funded, locked, paid, fee and refunded sums. `:milestones/<project-id>` returns machine-readable milestone state. The active Onyx contract predates this method.
