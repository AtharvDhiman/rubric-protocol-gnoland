"""Labeled synthetic benchmark for Isolation Forest feasibility assessment.

IMPORTANT:
- This script evaluates Isolation Forest ONLY on labeled synthetic feature vectors
  for regression benchmarking. It MUST NOT be interpreted as real-world fraud detection
  accuracy on Onyx testnet or production bounties.
- Because the environment currently lacks sufficient real labeled fraud transactions
  (and `skl2onnx` is absent), production deployment uses deterministic graph and
  robust statistical rules (MAD / IQR / z-score) rather than an exported ONNX classifier.
"""

import json
import time
import numpy as np
from sklearn.ensemble import IsolationForest


def main():
    rng = np.random.default_rng(42)
    # Normal behavioral baseline features: [pair_count, refund_rate, counterparty_hhi, median_gap_sec]
    normal = np.column_stack([
        rng.integers(1, 3, size=180),
        rng.uniform(0.0, 0.15, size=180),
        rng.uniform(0.1, 0.45, size=180),
        rng.uniform(600, 7200, size=180),
    ])
    # Synthetic coordinated/outlier patterns clearly labeled as regression fixtures
    outliers = np.column_stack([
        rng.integers(8, 16, size=15),
        rng.uniform(0.6, 1.0, size=15),
        rng.uniform(0.85, 1.0, size=15),
        rng.uniform(5, 40, size=15),
    ])
    X = np.vstack([normal, outliers])
    y_true = np.array([0] * len(normal) + [1] * len(outliers))

    t0 = time.perf_counter()
    clf = IsolationForest(n_estimators=64, contamination=15 / len(X), random_state=42)
    preds = clf.fit_predict(X)
    train_predict_ms = round((time.perf_counter() - t0) * 1000, 2)

    y_pred = (preds == -1).astype(int)
    tp = int(np.sum((y_pred == 1) & (y_true == 1)))
    fp = int(np.sum((y_pred == 1) & (y_true == 0)))
    fn = int(np.sum((y_pred == 0) & (y_true == 1)))
    precision = round(tp / max(1, tp + fp), 4)
    recall = round(tp / max(1, tp + fn), 4)

    print(json.dumps({
        "dataset": "synthetic-labeled-regression-fixture-only",
        "samples": int(len(X)),
        "syntheticOutliers": int(len(outliers)),
        "fitPredictMs": train_predict_ms,
        "syntheticPrecision": precision,
        "syntheticRecall": recall,
        "onnxExportDeployed": False,
        "reasonNotDeployed": "Insufficient legitimate real-world labeled transaction corpus on public Onyx; explainable graph/MAD/IQR rules remain authoritative and advisory-only.",
    }, indent=2))


if __name__ == "__main__":
    main()
