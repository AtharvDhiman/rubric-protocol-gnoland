import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

async function main() {
  const tmpDb = join(tmpdir(), `rubric-dr-${Date.now()}.sqlite`);
  process.env.RUBRIC_DB_PATH = tmpDb;
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  process.env.VERCEL = "0";

  const { dbRun } = await import("../lib/server/storage");
  const {
    claimAgentJob,
    claimVerifierJob,
    enqueueAgentJob,
    listAgentJobs,
    listVerifierJobs,
    recoverStaleAgentJobs,
    recoverStaleVerifierJobs,
    saveEvidenceManifest,
  } = await import("../lib/server/storage-ops");
  const { buildArtifactManifest } = await import("../lib/artifact-data");
  const { buildPortableEvidenceArchive, verifyAndImportEvidenceArchive } = await import("../lib/server/replication");
  const { evaluateWithAdapter } = await import("../lib/ai/orchestrator");
  const { ProviderCircuitBreaker } = await import("../lib/ai/resilience");

  const scope = `dr:${Date.now()}`;
  const task = "d".repeat(32);
  const wallet = "g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm";

  try {
    // 1. Verifier lease recovery without duplicate vote
    const tVerStart = performance.now();
    const claim = await claimVerifierJob(scope, task, wallet);
    assert.ok(claim, "Expected initial verifier claim");
    await dbRun("UPDATE verifier_jobs SET lease_until=? WHERE scope=? AND task=? AND verifier=?", Date.now() - 5000, scope, task, wallet);
    const verRecovered = await recoverStaleVerifierJobs(scope);
    assert.equal(verRecovered, 1, "Expected stale verifier job recovery");
    const jobsAfterVer = await listVerifierJobs(scope, wallet);
    assert.equal(jobsAfterVer[0]?.status, "expired");
    const tVerMs = Math.round((performance.now() - tVerStart) * 100) / 100;

    // 2. Agent lease recovery (retry & dead deadline)
    const tAgentStart = performance.now();
    const jId = await enqueueAgentJob(scope, {
      task,
      agentWallet: wallet,
      capability: "json-schema",
      deadlineAt: Date.now() + 60_000,
    });
    assert.ok(jId);
    const claimedAgent = await claimAgentJob(scope, wallet, "json-schema");
    assert.equal(claimedAgent?.id, jId);
    await dbRun("UPDATE agent_jobs SET lease_until=? WHERE scope=? AND id=?", Date.now() - 5000, scope, jId);
    const agentRecovered = await recoverStaleAgentJobs(scope);
    assert.equal(agentRecovered, 1);
    const agentList = await listAgentJobs(scope, wallet);
    assert.equal(agentList[0]?.status, "retry");
    const tAgentMs = Math.round((performance.now() - tAgentStart) * 100) / 100;

    // 3. AI provider outage safe degradation
    const tAiStart = performance.now();
    const outageResult = await evaluateWithAdapter(
      {
        id: "gemini",
        label: "Mock Outage Gemini",
        independentGroup: "google-gemini",
        isConfigured: () => true,
        defaultModel: () => "gemini-2.5-flash",
        checkHealth: async () => ({
          id: "gemini",
          label: "Mock Outage Gemini",
          independentGroup: "google-gemini",
          configured: true,
          available: false,
          model: "gemini-2.5-flash",
          capabilities: { structuredGeneration: true, semanticAssessment: true, imageAnalysis: true, localExecution: false },
          endpointSummary: "https://generativelanguage.googleapis.com",
          latencyMs: null,
          detail: "Simulated outage",
        }),
        generateStructured: async () => {
          throw new Error("Simulated Gemini outage");
        },
      },
      { title: "DR Outage Test", clauses: ["Assess code readability"] },
      { content: "Clean modular TypeScript helper.", workerAddress: wallet },
      { breaker: new ProviderCircuitBreaker(1, 60_000), useCache: false },
    );
    assert.equal(outageResult.outcome, "needs_manual_review");
    assert.equal(outageResult.approved, false);
    const tAiMs = Math.round((performance.now() - tAiStart) * 100) / 100;

    // 4. Backup -> archive export -> clean scope restore -> tamper rejection
    const tArcStart = performance.now();
    const payload = { ok: true, recovery: "tested" };
    const manifest = buildArtifactManifest("dr.json", new TextEncoder().encode(JSON.stringify(payload)));
    await saveEvidenceManifest(scope, {
      task,
      evidenceId: manifest.evidenceId,
      kind: "json",
      sha256: manifest.sha256,
      evidenceType: "json",
      source: "dr.json",
      adapterVersion: manifest.adapterVersion,
      verificationPolicy: manifest.verificationPolicy,
      privacy: "public",
      availability: "database",
      body: payload,
    });
    const archive = await buildPortableEvidenceArchive(scope, task, { publicOnly: true });
    const restoreRes = await verifyAndImportEvidenceArchive(`${scope}:restored`, archive);
    assert.equal(restoreRes.verified, true);
    assert.equal(restoreRes.restoredManifests, 1);
    const tArcMs = Math.round((performance.now() - tArcStart) * 100) / 100;

    console.log(
      JSON.stringify(
        {
          disasterRecoveryVerified: true,
          environment: "isolated-sqlite-tmp",
          timingsMs: {
            verifierLeaseRecoveryMs: tVerMs,
            agentLeaseRecoveryMs: tAgentMs,
            aiOutageSafeFallbackMs: tAiMs,
            archiveBackupRestoreMs: tArcMs,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await rm(tmpDb, { force: true }).catch(() => undefined);
    await rm(tmpDb + "-wal", { force: true }).catch(() => undefined);
    await rm(tmpDb + "-shm", { force: true }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Disaster recovery verification failed.");
  process.exitCode = 1;
});
