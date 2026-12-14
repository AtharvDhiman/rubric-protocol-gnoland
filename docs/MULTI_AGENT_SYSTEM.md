# Verification policy

The Requirement stage classifies sealed clauses. Evidence and Technical stages collect objective GitHub, Gno, JSON and literal findings. The Security stage records advisory integrity indicators. The policy consumes structured Gemini results only when a semantic clause requires them. Its deterministic evidence and agreement checks can refer a ruling to an independent reviewer. Low model confidence alone never pays a worker.

```mermaid
flowchart TD
  A[Check sealed criteria and submission hashes] --> B[Classify required evidence]
  B --> C[Run supported deterministic adapters]
  C --> D{Semantic clauses?}
  D -->|Yes| E[Bounded Gemini decision]
  D -->|No| F[Apply deterministic policy]
  E --> F
  F --> H[Save versioned findings and policy trace]
  H --> I{All required evidence supports a decision?}
  I -->|Yes| J[Authorized verdict or proposal]
  I -->|No| K[Authorized hold]
```

The configured secondary model can corroborate eligible cases on the same provider. The trace reports whether secondary corroboration occurred. Operational outages use the existing retry queue. Old Gemini verdicts remain readable under their original digests.
