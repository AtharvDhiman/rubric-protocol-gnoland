# Proof Circuit 2.0 architecture

The existing Next.js app, Adena integration, Neon database, Onyx RPC and proof bundle format remain the basis of Proof Circuit. The web release can read both the active realm and the isolated candidate. The network and realm scope determines which public evidence and receipt records the web app reads.

```mermaid
flowchart LR
  D[Browser workbench] -->|Draft review| C[Existing Adena funding form]
  D -->|Explicit draft consent| G[Bounded Gemini draft endpoint]
  C --> O[Configured Gno realm]
  O -->|Confirmed work| Q[Durable verification queue]
  Q --> V[Verification policy]
  V --> E[Deterministic evidence adapters]
  V --> M[Gemini when needed]
  V -->|Authorized verdict or hold| O
  O --> P[Proof Explorer and Race Replay]
  Q --> P
  O --> I[Network scoped receipt index]
  I --> H[Race Passport and activity]
```

The candidate adds project escrow and permissioned reviewer voting behind new contract methods. It is a separate package release. The active Onyx contract is the live historical proof source. [State transitions](../SMART_CONTRACTS.md) · [Status matrix](HACKATHON_FEATURE_MATRIX.md)
