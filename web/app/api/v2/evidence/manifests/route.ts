import { createHash } from "node:crypto";
import * as z from "zod";
import { hashPattern, idPattern } from "@/lib/circuit";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { getTask, scope } from "@/lib/server/chain";
import {
  archiveSchema,
  buildPortableEvidenceArchive,
  inspectEvidenceAvailability,
  IpfsStorageAdapter,
  verifyAndImportEvidenceArchive,
} from "@/lib/server/replication";
import { throttle } from "@/lib/server/request-policy";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { dbRun, dbFirst } from "@/lib/server/storage";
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
    archive: archiveSchema,
    publishPublic: z.boolean().default(false),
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
    const viewer = (await currentWalletSession(request))?.wallet;
    if (url.searchParams.get("export") === "1") {
      const participant = viewer && idPattern.test(taskId) ? await getTask(taskId) : null;
      const publicOnly = !viewer || url.searchParams.get("public") === "1" ||
        (idPattern.test(taskId) && (!participant || ![participant.poster, participant.worker].includes(viewer)));
      const archive = await buildPortableEvidenceArchive(key, taskId, { publicOnly, viewer, task: participant || undefined });
      return reply(archive);
    }
    const status = await inspectEvidenceAvailability(key, taskId, undefined, viewer);
    return reply(status);
  } catch {
    return reply({ error: "Evidence manifest lookup unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "evidence-manifests-write", 15)) return reply({ error: "Evidence requests rate limited." }, 429);

  const session = await currentWalletSession(request);
  if (!session) return reply({ error: "Wallet sign-in required for archive modifications." }, 401);
  const body = await readBoundedJson(request, 2_000_000);
  if (!body.ok) return reply({ error: "Invalid archive or manifest payload." }, body.status);
  const parsed = postSchema.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Invalid evidence manifest operation." }, 400);

  const key = scope();
  const data = parsed.data;
  try {
    const taskId = data.action === "import" ? data.archive.taskId : data.task;
    if (taskId.startsWith("github:")) return reply({ error: "Refresh this source through GitHub." }, 403);
    if (idPattern.test(taskId) && data.action !== "replicate") {
      const task = await getTask(taskId);
      if (!task || ![task.poster, task.worker].includes(session.wallet))
        return reply({ error: "Only bounty participants can manage this archive." }, 403);
    }
    if (data.action === "save") {
      const m = data.manifest;
      if (Buffer.byteLength(JSON.stringify(m)) > 64_000) return reply({ error: "Manifest exceeds 64 KB." }, 413);
      const inserted = await saveEvidenceManifest(key, {
        ownerWallet: session.wallet,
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
      if (!inserted) return reply({ error: "This manifest already exists." }, 409);
      return reply({ saved: true, evidenceId: m.evidenceId }, 201);
    }

    if (data.action === "import") {
      if (!data.publishPublic && data.archive.manifests.some(m => m.privacy === "public"))
        return reply({ error: "Confirm publication of public manifests before importing." }, 400);
      const imported = await verifyAndImportEvidenceArchive(key, data.archive, session.wallet);
      return reply(imported);
    }

    // action === "replicate": strict public-only enforcement!
    const status = await inspectEvidenceAvailability(key, data.task, undefined, session.wallet);
    const target = status.manifests.find((item) => item.evidence_id === data.evidenceId);
    if (!target) return reply({ error: "Evidence manifest not found." }, 404);
    if (target.privacy !== "public") {
      return reply({ error: "Only evidence explicitly classified as public may replicate to external storage." }, 403);
    }
    const owned = await dbFirst("SELECT 1 FROM evidence_manifests WHERE scope=? AND task=? AND evidence_id=? AND owner_wallet=?",
      key, data.task, data.evidenceId, session.wallet);
    if (!owned) return reply({ error: "Only the publishing wallet can replicate a manifest." }, 403);
    const adapter = new IpfsStorageAdapter();
    if (!adapter.isConfigured()) {
      return reply({ error: "External IPFS node is not configured; local database + portable archives remain active." }, 503);
    }
    const bytes = new TextEncoder().encode(JSON.stringify(target.manifest));
    const payloadSha = createHash("sha256").update(bytes).digest("hex");
    const put = await adapter.putPublic(bytes, payloadSha);
    await dbRun(`UPDATE evidence_manifests SET availability='replicated', external_ref=?, last_verified_at=?
      WHERE scope=? AND task=? AND evidence_id=? AND owner_wallet=? AND privacy='public'`,
      put.externalRef, Date.now(), key, data.task, data.evidenceId, session.wallet);
    return reply({ replicated: true, externalRef: put.externalRef, verifiedSha256: put.verifiedSha256 });
  } catch {
    return reply({ error: "Check archive format, integrity and confirmed bounty commitments." }, 400);
  }
}
