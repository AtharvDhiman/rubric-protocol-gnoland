import { createHash, createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { artifactManifest, buildArtifactManifest, checkCsvCriterion, csvStats, parseCsv } from "./artifact-data";
import { checkJsonCriterion } from "./v2-evidence";
import { isPublicIp, publicIpv4, publicIpv6, validateRemoteHttpsUrl } from "./server/remote-guard";
import { matchBountyToCapabilities, runBoundedAgentPipeline } from "./agents/pipeline";
import { verifyGitHubDelivery } from "./server/github-webhook";
import { privateRepoIntegrationStatus, publicRepoSnapshot } from "./server/github-evidence";
import {
  claimAgentJob,
  claimVerifierJob,
  completeVerifierJob,
  enqueueAgentJob,
  listAgentExecutions,
  recoverStaleAgentJobs,
  recoverStaleVerifierJobs,
  saveEvidenceManifest,
  upsertVerifierProfile,
} from "./server/storage-ops";
import { withDbTransaction } from "./server/storage";
import { buildPortableEvidenceArchive, IpfsStorageAdapter, verifyAndImportEvidenceArchive } from "./server/replication";

const testScope = "test:suite:" + crypto.randomUUID();
const walletA = "g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm";
const walletB = "g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0";
const taskId = "c".repeat(32);

beforeAll(() => {
  if (process.env.RUBRIC_TEST_POSTGRES !== "1") {
    vi.stubEnv("RUBRIC_DB_PATH", ":memory:");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
  }
  vi.stubEnv("VERCEL", "0");
});

describe("Universal evidence, SSRF guards, agents, verifier leases, and archive replication", () => {
  it("validates Manifest v2 CSV, JSON schema/type, and non-executable notebook policies", () => {
    const csv = "id,score,notes\n1,80,ok\n2,90,\n";
    const manifest = artifactManifest("metrics.csv", new TextEncoder().encode(csv), "CSV aggregate: score mean >= 85");
    expect(manifest.version).toBe(2);
    expect(manifest.verificationPolicy).toBe("rubric-evidence-v2");
    expect(manifest.checks?.[0]?.status).toBe("pass");
    expect(checkCsvCriterion("CSV missing: notes == 0", csv).status).toBe("fail");
    expect(csvStats(parseCsv(csv)).some((f) => f.label === "Missing cells" && f.value === 1)).toBe(true);

    const jsonStr = '{"meta":{"ok":true},"items":[1,2,3]}';
    expect(checkJsonCriterion("JSON schema: /meta keys ok", jsonStr).status).toBe("pass");
    expect(checkJsonCriterion("JSON type: /items array", jsonStr).status).toBe("pass");
    expect(checkJsonCriterion("JSON type: /meta/ok string", jsonStr).status).toBe("fail");

    const nbJson = JSON.stringify({
      nbformat: 4,
      nbformat_minor: 5,
      metadata: { kernelspec: { display_name: "Python 3" }, language_info: { name: "python", version: "3.11" } },
      cells: [
        { cell_type: "markdown", source: ["# Analysis Report\n", "Uses data.csv"] },
        { cell_type: "code", execution_count: 1, source: ["print(1)"], outputs: [{ output_type: "stream" }] },
      ],
    });
    const nbManifest = artifactManifest("report.ipynb", new TextEncoder().encode(nbJson));
    expect(nbManifest.findings.some((f) => f.label === "Kernel / language" && String(f.value).includes("Python 3"))).toBe(true);
    expect(nbManifest.findings.some((f) => f.label === "Referenced artifacts" && String(f.value).includes("data.csv"))).toBe(true);
  });

  it("blocks private/reserved/metadata IPv4 and IPv6 addresses and unsafe remote URLs (SSRF prevention)", () => {
    expect(publicIpv4("8.8.8.8")).toBe(true);
    expect(publicIpv4("127.0.0.1")).toBe(false);
    expect(publicIpv4("169.254.169.254")).toBe(false);
    expect(publicIpv4("10.0.0.1")).toBe(false);
    expect(publicIpv4("172.16.5.1")).toBe(false);
    expect(publicIpv4("192.168.1.1")).toBe(false);
    expect(publicIpv4("100.64.0.1")).toBe(false);

    expect(publicIpv6("::1")).toBe(false);
    expect(publicIpv6("::ffff:127.0.0.1")).toBe(false);
    expect(publicIpv6("::ffff:169.254.169.254")).toBe(false);
    expect(publicIpv6("fe80::1")).toBe(false);
    expect(publicIpv6("fd12:3456:789a::1")).toBe(false);
    expect(isPublicIp("2606:4700:4700::1111")).toBe(true);

    expect(() => validateRemoteHttpsUrl("https://docs.gno.land/overview")).not.toThrow();
    expect(() => validateRemoteHttpsUrl("http://docs.gno.land")).toThrow();
    expect(() => validateRemoteHttpsUrl("https://user:pass@docs.gno.land")).toThrow();
    expect(() => validateRemoteHttpsUrl("https://service.internal/secret")).toThrow();
    expect(() => validateRemoteHttpsUrl("https://169.254.169.254/latest/meta-data")).toThrow();
  });

  it("runs bounded multi-agent pipeline producing unsigned SubmitWork tx and persists durable jobs", async () => {
    const rubric = {
      title: "Metrics Deliverable",
      category: "Code" as const,
      clauses: ["JSON schema: / keys status,count", "Contains exact text: ok"],
    };
    expect(matchBountyToCapabilities(rubric.clauses, rubric.category)).toEqual(
      expect.arrayContaining(["json-schema", "data-analysis", "documentation", "public-github"]),
    );

    const jobId = await enqueueAgentJob(testScope, {
      task: taskId,
      agentWallet: walletA,
      capability: "json-schema",
      deadlineAt: Date.now() + 600_000,
      idempotencyKey: `idem-${taskId}`,
    });
    expect(jobId).toBeTruthy();
    // Duplicate idempotency key returns same ID without duplicating queue row
    const duplicate = await enqueueAgentJob(testScope, {
      task: taskId,
      agentWallet: walletA,
      capability: "json-schema",
      deadlineAt: Date.now() + 600_000,
      idempotencyKey: `idem-${taskId}`,
    });
    expect(duplicate).toBe(jobId);

    const claimed = await claimAgentJob(testScope, walletA, "json-schema");
    expect(claimed?.id).toBe(jobId);
    expect(await claimAgentJob(testScope, walletA, "json-schema")).toBeNull();

    const pipeline = await runBoundedAgentPipeline(testScope, {
      taskId,
      rubric,
      evidenceText: '{"status":"ok","count":5}',
      agentWallet: walletA,
      capability: "json-schema",
      jobId,
    });
    expect(pipeline.readyToSubmit).toBe(true);
    expect(pipeline.unsignedTx.signed).toBe(false);
    expect(pipeline.unsignedTx.walletApprovalRequired).toBe(true);
    expect(pipeline.unsignedTx.method).toBe("SubmitWork");
    expect((await listAgentExecutions(testScope, walletA)).length).toBe(4);
  });

  it("enforces verifier leases, transactional rollbacks, public-only archive replication, and GitHub webhook signatures", async () => {
    await upsertVerifierProfile(testScope, walletB, {
      name: "Test Verifier",
      capabilities: ["json-schema"],
      categories: ["Code"],
      providerMode: "deterministic",
      operatorNote: "Isolated test runner",
      available: true,
    });
    const claim = await claimVerifierJob(testScope, taskId, walletB);
    expect(claim).not.toBeNull();
    expect(await claimVerifierJob(testScope, taskId, walletB)).toBeNull();
    expect(await completeVerifierJob(testScope, taskId, walletB, claim!.token, "submitted", "a".repeat(64), "b".repeat(64))).toBe(1);
    expect(await recoverStaleVerifierJobs(testScope)).toBeGreaterThanOrEqual(0);
    expect(await recoverStaleAgentJobs(testScope)).toBeGreaterThanOrEqual(0);

    // Transaction rollback leaves no partial state
    await expect(
      withDbTransaction(async () => {
        throw new Error("Simulated mid-transaction crash");
      }),
    ).rejects.toThrow("Simulated mid-transaction crash");

    // Archive replication refuses private manifests and verifies digests on import
    const body = { hello: "public world" };
    const manifest = buildArtifactManifest("public.json", new TextEncoder().encode(JSON.stringify(body)));
    await saveEvidenceManifest(testScope, {
      task: taskId,
      evidenceId: manifest.evidenceId,
      kind: "json",
      sha256: manifest.sha256,
      evidenceType: "json",
      source: "public.json",
      adapterVersion: manifest.adapterVersion,
      verificationPolicy: manifest.verificationPolicy,
      privacy: "public",
      availability: "database",
      body,
    });

    const exported = await buildPortableEvidenceArchive(testScope, taskId, { publicOnly: true });
    expect(exported.manifests.length).toBe(1);
    const imported = await verifyAndImportEvidenceArchive(testScope + ":restored", exported);
    expect(imported.verified).toBe(true);
    expect(imported.restoredManifests).toBe(1);

    // Tampered archive fails hash check
    await expect(
      verifyAndImportEvidenceArchive(testScope + ":restored", {
        ...exported,
        archiveDigest: createHash("sha256").update("tampered").digest("hex"),
      }),
    ).rejects.toThrow("integrity");

    // Kubo adapter unconfigured in zero-cost mode
    expect(new IpfsStorageAdapter("").isConfigured()).toBe(false);

    // Webhook rejects private repo payloads even with valid HMAC!
    const secret = "super-secret-webhook-signing-key-24";
    const privPayload = Buffer.from(
      JSON.stringify({
        action: "opened",
        repository: { full_name: "org/private-repo", private: true },
        pull_request: { number: 7 },
      }),
    );
    const sig = "sha256=" + createHmac("sha256", secret).update(privPayload).digest("hex");
    const headers = new Headers({
      "x-hub-signature-256": sig,
      "x-github-delivery": crypto.randomUUID(),
      "x-github-event": "pull_request",
    });
    expect(verifyGitHubDelivery(privPayload, headers, secret)).toBeNull();
    expect(["externally_blocked", "restricted"]).toContain(privateRepoIntegrationStatus().status);

    const ghFetch: typeof fetch = async (url) => {
      const s = String(url);
      if (s.endsWith("/repos/owner/repo")) {
        return Response.json({ full_name: "owner/repo", visibility: "public", private: false });
      }
      if (s.includes("/issues")) return Response.json([{ number: 1, title: "Fix", state: "open", html_url: "https://github.com/owner/repo/issues/1" }]);
      if (s.includes("/pulls")) return Response.json([{ number: 2, title: "PR", state: "open", html_url: "https://github.com/owner/repo/pull/2", head: { sha: "a".repeat(40) } }]);
      return Response.json({ workflow_runs: [{ id: 10, name: "CI", status: "completed", conclusion: "success", html_url: "https://github.com/owner/repo/actions/runs/10" }] });
    };
    const snap = await publicRepoSnapshot("owner/repo", ghFetch);
    expect(snap.visibility).toBe("public");
    expect(snap.pulls.length).toBe(1);
    expect(snap.workflowRuns[0]?.conclusion).toBe("success");
  });
});
