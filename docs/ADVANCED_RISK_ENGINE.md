# Advanced Risk & Anomaly Detection Engine

`web/lib/fraud/anomalies.ts` and `web/lib/fraud/engine.ts` compute explainable advisory risk indicators across indexed escrow history without autonomous enforcement or defamatory wallet labeling.

## Implemented Rules & Statistics

- **Exact & Near-Duplicate Evidence (`detectSubmissionDuplicates`)**:
  - Exact SHA-256 commitment collision across distinct bounty IDs.
  - 3-word shingle Jaccard similarity (`>= 0.80`) flagging substantially similar public submissions across tasks.
- **Robust Non-Parametric Anomaly Detection**:
  - Median, Interquartile Range (`IQR`, Tukey `Q3 + 1.5 * IQR` fence), Median Absolute Deviation (`MAD`), and **Robust Z-Score** (`0.6745 * (x - median) / MAD`) for abnormal payout frequency, refund spikes, and unusually short submission-to-settlement timing anomalies.
- **Reviewer Conflict & Behavioral Observations**:
  - Repeated reviewer overlap with specific creator/worker pairs and dispute concentration analysis.

## Mandatory Evidence Schema

Every generated `RiskObservation` records:
- `riskCategory` & `severity` (`info` | `low` | `medium` | `high`)
- `sampleSize` and exact `observations` strings
- `evidenceRefs` (affected wallet or bounty IDs)
- `scoringExplanation` & explicit `limitations`

## Policy & ML Evaluation Boundaries

- **Advisory Only**: Risk observations never automatically reject a deliverable, withhold payout, or label any Gno address fraudulent.
- **Isolation Forest Feasibility (`scripts/evaluate-isolation-forest.py`)**: Evaluated purely against synthetic labeled feature vectors (`195` fixtures) in Python (`scikit-learn`). **No ONNX fraud model is deployed to Vercel production**, because public Onyx does not yet hold sufficient verified real-world labeled fraud data to justify ML inference over transparent statistical rules.
