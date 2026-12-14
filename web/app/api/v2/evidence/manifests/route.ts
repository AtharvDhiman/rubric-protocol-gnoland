import { createHash } from "node:crypto";
import * as z from "zod";
import { hashPattern } from "@/lib/circuit";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { scope } from "@/lib/server/chain";
import {
  buildPortableEvidenceArchive,
  inspectEvidenceAvailability,
  IpfsStorageAdapter,
  verifyAndImportEvidenceArchive,
} from "@/lib/server/replication";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { saveEvidenceManifest } from "@/lib/server/storage-ops";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

const postSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("save"),
    task: z.string().min(1).max(64),
    manifest: z.strictObject({
      evidenceId: z.string().min(1).max(128),
      sha256: z.string().regex(hashPattern),
      evidenceType: z.string().min(1).max(32),
      source: z.string().max(200),
      adapterVersion: z.string().max(64),
      verificationPolicy: z.string().max(64),
      privacy: z.enum(["public", "private", "restricted"]),
      findings: z.unknown().optional(),
      checks: z.unknown().optional(),
      limitations: z.array(z.string()).max(20).optional(),
    }),
  }),
  z.strictObject({
    action: z.literal("import"),
    archive: z.unknown(),
  }),
  z.strictObject({
    action: z.literal("replicate"),
    task: z.string().min(1).max(64),
    evidenceId: z.string().min(1).max(128),
  }),
]);

export async function GET(request: Request) {
  if (throttle(request, "evidence-manifests-read", 35)) return reply({ error: "Evidence archive rate limited." }, 429);
  const url = new URL(request.url);
  const taskId = url.searchParams.get("task")?.trim() ?? "";
  if (!taskId || taskId.length > 64) return reply({ error: "Provide a task or source identifier." }, 400);

  try {
    const key = scope();
    if (url.searchParams.get("export") === "1") {
      const publicOnly = url.searchParams.get("public") === "1";
      const archive = await buildPortableEvidenceArchive(key, taskId, { publicOnly });
      return reply(archive);
    }
    const status = await inspectEvidenceAvailability(key, taskId);
    return reply(status);
  } catch {
    return reply({ error: "Evidence manifest lookup unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "evidence-manifests-write", 15)) return reply({ error: "Evidence requests rate limited." }, 429);

  const body = await readBoundedJson(request, 260_000);
  if (!body.ok) return reply({ error: "Invalid archive or manifest payload." }, body.status);
  const parsed = postSchema.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Invalid evidence manifest operation." }, 400);

  const session = await currentWalletSession(request);
  if (!session) return reply({ error: "Wallet sign-in required for archive modifications." }, 401);

  const key = scope();
  const data = parsed.data;
  try {
    if (data.action === "save") {
      const m = data.manifest;
      await saveEvidenceManifest(key, {
        task: data.task,
        evidenceId: m.evidenceId,
        kind: m.evidenceType,
        sha256: m.sha256,
        evidenceType: m.evidenceType,
        source: m.source,
        adapterVersion: m.adapterVersion,
        verificationPolicy: m.verificationPolicy,
        privacy: m.privacy,
        availability: "database",
        body: m,
      });
      return reply({ saved: true, evidenceId: m.evidenceId }, 201);
    }

    if (data.action === "import") {
      const imported = await verifyAndImportEvidenceArchive(key, data.archive);
      return reply(imported);
    }

    // action === "replicate": strict public-only enforcement!
    const status = await inspectEvidenceAvailability(key, data.task);
    const target = status.manifests.find((item) => item.evidence_id === data.evidenceId);
    if (!target) return reply({ error: "Evidence manifest not found." }, 404);
    if (target.privacy !== "public") {
      return reply({ error: "Only evidence explicitly classified as public may replicate to external storage." }, 403);
    }
    const adapter = new IpfsStorageAdapter();
    if (!adapter.isConfigured()) {
      return reply({ error: "External IPFS node is not configured; local database + portable archives remain active." }, 503);
    }
    const bytes = new TextEncoder().encode(JSON.stringify(target.manifest));
    const payloadSha = createHash("sha256").update(bytes).digest("hex");
    const put = await adapter.putPublic(bytes, payloadSha);
    await saveEvidenceManifest(key, {
      task: target.task,
      evidenceId: target.evidence_id,
      kind: target.kind,
      sha256: target.sha256,
      evidenceType: target.evidence_type,
      source: target.source,
      adapterVersion: target.adapter_version,
      verificationPolicy: target.verification_policy,
      privacy: "public",
      availability: "replicated",
      body: target.manifest,
      externalRef: put.externalRef,
      lastVerifiedAt: Date.now(),
    });
    return reply({ replicated: true, externalRef: put.externalRef, verifiedSha256: put.verifiedSha256 });
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : "Evidence archive operation failed." }, 400);
  }
}
