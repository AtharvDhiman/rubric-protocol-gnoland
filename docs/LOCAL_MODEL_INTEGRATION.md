# Optional Local Model Integration

Rubric Protocol is built under a **Zero-Investment (₹0)** policy and works without any local GPU or commercial model subscription.

## Supported Modes

1. **Zero-Model Mode (Default Safe Baseline)**: Uses `deterministic` adapters (exact literals, JSON Pointer/Schema/Types, RFC-4180 CSV aggregates/uniqueness, PDF text layers, Excel cached formulas, GitHub public checks, Gno RPC queries) and routes subjective criteria cleanly to human review.
2. **Local Ollama Adapter (`createOllamaAdapter`)**:
   - Enabled only when `OLLAMA_BASE_URL` points to an explicit loopback host (`http://127.0.0.1:11434` / `localhost`) or HTTPS endpoint.
   - Default model: `qwen2.5:1.5b` (override via `OLLAMA_MODEL`), selected as a compact quantized footprint suitable for developer CPUs with constrained RAM (~2 GB VRAM/RAM when quantized Q4_K_M).
3. **OpenAI-Compatible Local Server (`createOpenAICompatibleAdapter`)**:
   - Supports llama.cpp server, LM Studio, or vLLM via `OPENAI_COMPATIBLE_BASE_URL` + `OPENAI_COMPATIBLE_MODEL` (+ optional `OPENAI_COMPATIBLE_API_KEY`).
   - Rejects non-loopback `http://` URLs and embedded credentials (`assertSafeEndpointUrl`).

## Hardware Reality Check

- Machines with low available memory (< 2 GB free RAM) or serverless environments (Vercel Hobby) cannot host local LLM weights reliably.
- Therefore, Ollama remains **strictly opt-in** for local operators/verifier nodes (`web/scripts/verifier-runner.ts --provider=ollama`) and is disabled cleanly in production serverless functions without errors.
