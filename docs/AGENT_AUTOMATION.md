# Autonomous Agent Automation & Multi-Agent Collaboration

Agent Garage (`/garage`), `/api/v2/agents/jobs`, `web/lib/agents/pipeline.ts`, and `web/scripts/run-agent-pipeline.ts` coordinate bounded, inspectable autonomous workflows without granting LLMs wallet keys or shell access.

## Reference Capabilities & Bounded Collaboration

Supported reference agents:
1. `data-analysis`: Summarizes numeric CSV columns and inspects top-level JSON fields.
2. `csv-validation`: Validates RFC-4180 headers, row bounds, nulls, duplicates, and numeric ranges.
3. `json-schema`: Enforces strict JSON syntax, scalar exactness, duplicate-key guards, types, and schema keys.
4. `documentation`: Checks markdown structure, word counts, fenced code blocks, and literal rules.
5. `public-github`: Verifies public repository PRs, checks, diffs, and issue closures via `githubCriteria`.
6. `gno-evidence`: Inspects Gno package paths, state renders, and source hashes via `gno-evidence.ts`.

### 4-Stage Pipeline (`runBoundedAgentPipeline`)

```mermaid
flowchart LR
  S1["1. Evidence Collection Agent\nHash + normalize deliverable"] --> S2["2. Specialist Analysis Agent\nCapability metrics & findings"]
  S2 --> S3["3. Rubric Validation Agent\nVerify all sealed clauses"]
  S3 --> S4["4. Submission Adapter\nPrepare unsigned SubmitWork tx"]
  S4 --> Wallet["Explicit Wallet Signature Required\n(signed: false, walletApprovalRequired: true)"]
```

## Durable Scheduling & Fault Tolerance

- **Idempotent Enqueuing**: `agent_jobs` enforces unique `(scope, idempotency_key)` pairs. A supplied key binds wallet, bounty, capability and client key. Omitting it creates a new job.
- **Atomic Leasing**: `claimAgentJob` runs inside `withDbTransaction(...)` issuing a UUID `lease_token` and 120-second `lease_until`.
- **Stale Recovery & Deadlines**: `recoverStaleAgentJobs` promotes crashed workers back to `retry` (until `maxAgentAttempts = 5`) or marks expired `deadline_at` tasks as `dead`.
- **Honest Analytics**: `agent_executions` tracks exact step durations and pass/fail outcomes — never fabricated GNOT earnings.
