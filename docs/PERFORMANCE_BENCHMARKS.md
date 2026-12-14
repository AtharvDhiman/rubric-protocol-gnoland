# Performance & Resource Benchmarks

Measurements below reflect bounded **local isolated benchmarks** (`web/scripts/bench-performance.ts`, `scripts/evaluate-isolation-forest.py`). Production Vercel/Neon latencies depend on network proximity and free-tier cold starts. Shared public Onyx RPC and free-tier APIs were **not** stress-tested or flooded.

## Measured Local Benchmarks

### Data Indexing, Analytics, Graph & Artifact Parsing (`web/scripts/bench-performance.ts`)
- **Environment**: Windows local Node v22 + isolated temporary SQLite database, synthetic dataset of 120 bounties across 25 wallets (345 graph edges).
- **Index 120 synthetic tasks**: `347.88 ms` (~2.9 ms/task)
- **Aggregate Analytics + Graph DB read**: `2.90 ms`
- **Build 25-node / 345-edge Wallet Graph + Run MAD/IQR Anomaly Checks**: `8.11 ms`
- **Parse & Aggregate 1,500-Row RFC-4180 CSV (`artifactManifest`)**: `27.35 ms`
- **Process Footprint**: `95.9 MB` RSS, `15.0 MB` V8 Heap Used.

### Synthetic Isolation Forest Benchmark (`scripts/evaluate-isolation-forest.py`)
- **Dataset**: 195 labeled synthetic feature vectors (180 baseline + 15 coordinated outlier fixtures). **Regression check only — not a claim of real-world Onyx fraud accuracy.**
- **Train + Predict Time (`n_estimators=64`)**: `103.25 ms`
- **Synthetic Fixture Precision / Recall**: `1.0000` / `1.0000`

## Implemented Optimizations
1. **Bounded Indexed Queries**: All new SQL tables (`verifier_jobs`, `agent_jobs`, `agent_executions`, `provider_telemetry`, `risk_observations`, `evidence_manifests`) carry targeted composite indexes scoped cleanly by `(scope, ...)` with hard `LIMIT` bounds (`240` tasks for graph analysis, `30-60` rows for UI lists).
2. **Lazy-Loaded Client Workers**: `tesseract.js` Web Workers and `pdfjs-dist` workers are dynamically imported (`await import(...)`) only when inspecting images or PDFs, keeping main dashboard initial JS bundles unaffected.
3. **Request Caching**: AI orchestrator responses cache keyed hits in memory (`MemoryRequestCache`) and DB (`ai_cache`) to avoid duplicate redundant LLM invocations.
