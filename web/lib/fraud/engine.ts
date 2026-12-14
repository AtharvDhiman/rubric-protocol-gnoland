import { chainHead, network, scope } from "../server/chain";
import { monitorState } from "../server/storage";
import { graphSourceData, recentPublicSubmissions, saveRiskObservation } from "../server/storage-ops";
import { warmTaskIndex } from "../server/task-index";
import { analyzeBehavioralAnomalies, detectSubmissionDuplicates, type RiskObservation } from "./anomalies";
import { buildWalletGraph, type GraphFilter } from "./graph";

export async function runFraudAndGraphAnalysis(filter: GraphFilter = {}, persist = false) {
  const key = scope();
  const net = network();
  await warmTaskIndex().catch(() => undefined);
  const [{ tasks, receipts, agentWallets }, submissions, status, head] = await Promise.all([
    graphSourceData(key, 240),
    recentPublicSubmissions(key, 150),
    monitorState(key),
    chainHead().catch(() => null),
  ]);

  const graph = buildWalletGraph(tasks, receipts, agentWallets, filter);
  const anomalies: RiskObservation[] = [
    ...detectSubmissionDuplicates(submissions),
    ...analyzeBehavioralAnomalies(tasks, receipts, graph),
  ].filter((item) => !filter.wallet || item.subjectId === filter.wallet || item.evidenceRefs.includes(filter.wallet));

  if (persist && anomalies.length) {
    await Promise.all(
      anomalies.slice(0, 10).map((item) =>
        saveRiskObservation(key, {
          subjectType: item.subjectType,
          subjectId: item.subjectId,
          riskCategory: item.riskCategory,
          severity: item.severity,
          score: item.advisoryScore,
          sampleSize: item.sampleSize,
          body: item,
        }).catch(() => 0),
      ),
    );
  }

  const indexedHeight = status?.height ?? 0;
  const headHeight = head?.height ?? null;
  const incompleteCoverage = headHeight === null || indexedHeight === 0 || headHeight - indexedHeight > 50;

  return {
    network: net,
    coverage: {
      indexedTasks: tasks.length,
      indexedReceipts: receipts.length,
      indexedBlock: indexedHeight || null,
      headBlock: headHeight,
      incompleteCoverage,
      note: incompleteCoverage
        ? "Index coverage may lag live chain head; graph and risk findings cover only indexed records."
        : "Index synchronized within 50 blocks of chain head.",
    },
    graph,
    observations: anomalies.slice(0, 40),
    policy: {
      advisoryOnly: true,
      mlModelStatus:
        "No production Isolation Forest ONNX model is deployed because public Onyx currently lacks sufficient real-world labeled transaction volume; deterministic graph + robust MAD/IQR statistical rules are active.",
    },
  };
}
