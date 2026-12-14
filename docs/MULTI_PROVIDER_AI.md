# Multi-Provider AI Architecture

Rubric Protocol supports pluggable semantic verification providers paired with deterministic verification adapters (`web/lib/ai/providers.ts`, `web/lib/ai/agents.ts`, `web/lib/ai/orchestrator.ts`, `web/lib/ai/resilience.ts`).

## Architecture Overview

```mermaid
flowchart LR
  Sub["Work Submission + Sealed Rubric"] --> Req["Requirement Agent"]
  Sub --> Sec["Security Agent (injection / bidi check)"]
  Req --> Tech["Technical Agent (Literal, JSON, CSV)"]
  Req --> Ev["Evidence Agent (GitHub, Gno RPC)"]
  Tech --> Orch["Multi-Provider Orchestrator"]
  Ev --> Orch
  Sec --> Orch
  Orch --> Gem["Gemini Adapter"]
  Orch --> Ant["Anthropic Adapter"]
  Orch --> Olla["Ollama Local Adapter"]
  Orch --> OAI["OpenAI-Compatible Adapter"]
  Orch --> Det["Deterministic Adapter"]
  Gem & Ant & Olla & OAI & Det --> Policy["Policy Engine (Fail-Closed)"]
  Policy --> Out["Agreement / Manual Review / Escalation"]
```

## Supported Adapters

| Adapter ID | Independent Group | Structured Output | Image Vision | External API Cost | Default Fallback |
| --- | --- | --- | --- | --- | --- |
| `deterministic` | `deterministic-rules` | N/A (rules only) | No | ₹0 (in-process) | Routes semantic criteria to manual review |
| `gemini` | `google-gemini` | Yes (`responseJsonSchema`) | Yes (consent-gated) | Free-tier daily quota | Manual review on quota/outage |
| `anthropic` | `anthropic` | Yes (`zodOutputFormat`) | No | Optional user-configured | Manual review on error |
| `ollama` | `local-ollama` | Yes (`/api/chat` schema) | No | ₹0 (local daemon) | Disabled unless `OLLAMA_BASE_URL` set |
| `openai-compatible` | `openai-compatible` | Yes (`json_schema`) | No | Optional user-configured | Loopback HTTP or HTTPS only |

## Safety & Resilience Controls

1. **Circuit Breakers (`ProviderCircuitBreaker`)**: Opens after consecutive quota/timeout/network failures, transitions through `half-open` cooldown recovery, and blocks repeated flapping requests.
2. **LRU Request Caching (`MemoryRequestCache` + `ai_cache`)**: Keyed by `(policy, provider, model, rubricHash, submissionHash)` with TTL expiration.
3. **Model Disagreement Escalation**: If two independent providers disagree on clause rulings or final approval, the policy engine forces `needs_manual_review` — disagreements never silently approve escrow payouts.
4. **Independence Disclosure**: `same-provider-corroboration` is explicitly separated from `independent-providers` in `/api/v2/ai/providers` and Pit Wall comparisons.
5. **No Autonomous Wallet Signing**: AI outputs cannot hold custody or sign arbitrary Gno transactions.
