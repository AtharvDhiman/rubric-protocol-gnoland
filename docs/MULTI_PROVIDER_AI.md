# AI verification and provider comparisons

Rubric has three execution paths. The [single-verifier worker](../web/lib/server/verify.ts) prepares a hold or verdict for its separately configured signer. The [quorum runner](VERIFIER_NETWORK.md) prepares one eligible operator's report. The [comparison API](../web/app/api/v2/ai/providers/route.ts) returns an advisory report and has no signing step.

```mermaid
flowchart TD
  A[Rubric and submission] --> B[Classify each criterion]
  B --> C[Literal, JSON, CSV, GitHub and Gno adapters]
  C --> D{Any semantic criteria?}
  D -->|No| E[Deterministic findings]
  D -->|Yes| F{Safe to send and provider configured?}
  F -->|Yes| G[Request structured assessment]
  F -->|No| H[Review or operational retry]
  G --> I[Validate schema and merge trusted checks]
  I --> J[Check evidence, consistency and confidence]
  E --> J
  J -->|Uncertain or inconsistent| H
  J -->|Decisive| K[Assessment with evidence]
  K --> L[Advisory comparison or authorized signer checks]
```

## Provider selection

| Provider | Use | Operational limits |
| --- | --- | --- |
| `deterministic` | Exact text, JSON, CSV and supported public GitHub and Gno data | No language model calls. External checks need the relevant data source. Semantic criteria require another path. |
| `gemini` | Structured judgments and optional vision analysis | Requires a configured key. Application quotas limit use. Verify the provider account's actual free allowance separately. |
| `anthropic` | Optional structured judgments | Requires an operator-configured key. Usage may incur charges. |
| `ollama` | Optional local model through `/api/chat` | Requires a configured daemon, matching model and sufficient local resources. |
| `openai-compatible` | Optional structured chat completion endpoint | Accepts HTTPS or a loopback HTTP endpoint. Cost and data handling depend on the operator's endpoint. |

The single-verifier model selection supports Gemini or Anthropic. The comparison API and standalone runner use [provider adapters](../web/lib/ai/providers.ts). Operators choose one runner provider. Deterministic mode is the CLI default. No model endpoint is needed for purely deterministic work.

## Decision safeguards

1. [Evidence routing](../web/lib/server/verification-policy.ts) maps criteria to trusted checks. A model cannot replace missing GitHub or Gno evidence. A run checks at most three Gno rules and leaves additional ones uncertain.
2. [Judgment guards](../web/lib/verifier.ts) check the rubric and submission for recognizable instruction overrides or embedded verdicts before semantic evaluation. The provider receives the title, criteria and submission text. The application omits the separate worker wallet field. Personal data embedded in text is still visible to the provider.
3. The final assessment requires a valid response schema, exactly one decision per criterion, consistent approval and confidence of at least 70. Passing semantic criteria need a verbatim excerpt. A refusal, an unsupported external reference or an uncertain criterion cannot produce an automatic approval. Required secondary corroboration must succeed when enabled.
4. [Retry policy](../web/lib/judge-resilience.ts) bounds attempts, backoff and total execution time. The single-verifier path may use an optional Gemini fallback when the primary fails to produce a usable response. A refusal or valid low-confidence judgment ends that route without seeking a different ruling.
5. The [comparison service](../web/lib/ai/orchestrator.ts) uses a per-process circuit breaker and an expiring in-memory cache keyed by provider, model, rubric and submission hashes, threshold and trusted findings. Process restarts clear these controls. Durable web quotas are enforced separately. The standalone quorum runner disables the comparison cache.
6. Repeating the same deterministic calculation counts as one result. An unavailable or inconclusive selected model prevents an automatic comparison outcome. Disagreement also goes to review. Provider labels identify configured adapter groups and cannot establish independent ownership.

## Reading the evidence

A published automated assessment can include the policy version, criterion-level findings, evidence references, observations and evaluation time. The queue worker additionally binds new assessments to the chain and realm scope and bounty ID. A hold preserves the assessment digest in its referral reason. A scope or evidence mismatch blocks retry signing.

Use the [Proof Explorer](../web/components/ProofExplorer.tsx) to inspect the matching on-chain decision and receipts. Provider availability, telemetry and approval recommendations alone do not establish a payout.
