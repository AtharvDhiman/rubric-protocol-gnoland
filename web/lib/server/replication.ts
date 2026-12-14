import { createHash } from "node:crypto";
import * as z from "zod";
import { hashPattern } from "../circuit";
import { stableStringify } from "../hash";
import { getTask } from "./chain";
import { saveEvidence } from "./storage";
import {
  listAllTaskEvidence,
  listEvidenceManifests,
  saveEvidenceManifest,
} from "./storage-ops";

export type ExternalStorageAdapter = {
  readonly name: string;
  isConfigured(): boolean;
  putPublic(payload: Uint8Array, expectedSha256: string): Promise<{ externalRef: string; verifiedSha256: string }>;
  verifyPublic(externalRef: string, expectedSha256: string): Promise<{ ok: boolean; verifiedAt: number }>;
};

const cidPattern = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58,120})$/;

/**
 * Optional Kubo/IPFS-compatible storage adapter for explicitly public artifacts only.
 * Paid pinning services are never required; unset in zero-cost mode unless a local node runs.
 */
export class IpfsStorageAdapter implements ExternalStorageAdapter {
  readonly name = "ipfs-kubo";
  private readonly apiBase: string;

  constructor(apiUrl = process.env.RUBRIC_IPFS_API_URL ?? "") {
    this.apiBase = apiUrl.trim().replace(/\/+$/, "");
  }

  isConfigured() {
    if (!this.apiBase) return false;
    try {
      const parsed = new URL(this.apiBase);
      return (
        parsed.protocol === "https:" ||
        (parsed.protocol === "http:" && ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname))
      );
    } catch {
      return false;
    }
  }

  async putPublic(payload: Uint8Array, expectedSha256: string) {
    if (!this.isConfigured()) throw new Error("External IPFS node is not configured (RUBRIC_IPFS_API_URL).");
    const actualSha = createHash("sha256").update(payload).digest("hex");
    if (actualSha !== expectedSha256) throw new Error("Payload digest mismatch before replication.");

    const form = new FormData();
    const copy = Uint8Array.from(payload);
    form.append("file", new Blob([copy], { type: "application/json" }), `${expectedSha256}.json`);
    const res = await fetch(`${this.apiBase}/api/v0/add?pin=true`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`IPFS upload failed (${res.status}).`);
    const json = z.object({ Hash: z.string().regex(cidPattern) }).parse(await res.json());
    const verified = await this.verifyPublic(`ipfs://${json.Hash}`, expectedSha256);
    if (!verified.ok) throw new Error("IPFS readback digest verification failed.");
    return { externalRef: `ipfs://${json.Hash}`, verifiedSha256: expectedSha256 };
  }

  async verifyPublic(externalRef: string, expectedSha256: string) {
    if (!this.isConfigured()) return { ok: false, verifiedAt: Date.now() };
    const cid = externalRef.replace(/^ipfs:\/\//, "");
    if (!cidPattern.test(cid)) return { ok: false, verifiedAt: Date.now() };
    const res = await fetch(`${this.apiBase}/api/v0/cat?arg=${encodeURIComponent(cid)}`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, verifiedAt: Date.now() };
    const buf = new Uint8Array(await res.arrayBuffer());
    const digest = createHash("sha256").update(buf).digest("hex");
    return { ok: digest === expectedSha256, verifiedAt: Date.now() };
  }
}

export const archiveSchema = z.strictObject({
  version: z.literal(2),
  taskId: z.string().min(1).max(64),
  exportedAt: z.string().datetime(),
  archiveDigest: z.string().regex(hashPattern),
  entries: z.array(
    z.strictObject({
      kind: z.enum(["rubric", "submission", "verdict", "hold", "workflow"]),
      hash: z.string().regex(hashPattern),
      body: z.unknown(),
    }),
  ).max(50),
  manifests: z.array(
    z.strictObject({
      evidenceId: z.string().min(1).max(128),
      kind: z.string().min(1).max(32),
      sha256: z.string().regex(hashPattern),
      evidenceType: z.string().min(1).max(32),
      source: z.string().max(200),
      adapterVersion: z.string().max(64),
      verificationPolicy: z.string().max(64),
      privacy: z.enum(["public", "private", "restricted"]),
      availability: z.string().max(32),
      externalRef: z.string().max(200),
      body: z.unknown(),
    }),
  ).max(50),
});

export type PortableArchive = z.infer<typeof archiveSchema>;

/** Build a deterministic, SHA-256 verified portable archive for backup and recovery. */
export async function buildPortableEvidenceArchive(
  scope: string,
  taskId: string,
  options: { publicOnly?: boolean } = {},
): Promise<PortableArchive> {
  const [rawEntries, rawManifests] = await Promise.all([
    listAllTaskEvidence(scope, taskId),
    listEvidenceManifests(scope, taskId),
  ]);

  const entries = options.publicOnly
    ? []
    : rawEntries.map((row) => ({
        kind: row.kind as "rubric" | "submission" | "verdict" | "hold" | "workflow",
        hash: row.hash,
        body: JSON.parse(row.body) as unknown,
      }));

  const manifests = rawManifests
    .filter((m) => (!options.publicOnly ? true : m.privacy === "public"))
    .map((m) => ({
      evidenceId: m.evidence_id,
      kind: m.kind,
      sha256: m.sha256,
      evidenceType: m.evidence_type,
      source: m.source,
      adapterVersion: m.adapter_version,
      verificationPolicy: m.verification_policy,
      privacy: m.privacy,
      availability: m.availability,
      externalRef: m.external_ref,
      body: m.manifest,
    }));

  const core = { version: 2 as const, taskId, entries, manifests };
  const archiveDigest = createHash("sha256").update(stableStringify(core)).digest("hex");
  return { ...core, exportedAt: new Date().toISOString(), archiveDigest };
}

/** Verify a portable archive's canonical digest and restore missing records without altering existing proofs. */
export async function verifyAndImportEvidenceArchive(scope: string, raw: unknown) {
  const archive = archiveSchema.parse(raw);
  const recomputed = createHash("sha256")
    .update(
      stableStringify({
        version: archive.version,
        taskId: archive.taskId,
        entries: archive.entries,
        manifests: archive.manifests,
      }),
    )
    .digest("hex");
  if (recomputed !== archive.archiveDigest) {
    throw new Error("Portable archive SHA-256 integrity verification failed.");
  }

  let restoredEntries = 0;
  let restoredManifests = 0;
  for (const entry of archive.entries) {
    restoredEntries += await saveEvidence(scope, archive.taskId, entry.kind, entry.hash, entry.body);
  }
  for (const m of archive.manifests) {
    await saveEvidenceManifest(scope, {
      task: archive.taskId,
      evidenceId: m.evidenceId,
      kind: m.kind,
      sha256: m.sha256,
      evidenceType: m.evidenceType,
      source: m.source,
      adapterVersion: m.adapterVersion,
      verificationPolicy: m.verificationPolicy,
      privacy: m.privacy,
      availability: m.externalRef ? "replicated" : "database",
      body: m.body,
      externalRef: m.externalRef,
      lastVerifiedAt: Date.now(),
    });
    restoredManifests++;
  }
  return {
    verified: true,
    archiveDigest: archive.archiveDigest,
    restoredEntries,
    restoredManifests,
  };
}

/** Summarize on-chain commitments, database records, and external replication availability for a task. */
export async function inspectEvidenceAvailability(
  scope: string,
  taskId: string,
  adapter: ExternalStorageAdapter = new IpfsStorageAdapter(),
) {
  const [chainTask, dbEntries, manifests] = await Promise.all([
    hashPattern.test(taskId) ? getTask(taskId).catch(() => null) : Promise.resolve(null),
    listAllTaskEvidence(scope, taskId),
    listEvidenceManifests(scope, taskId),
  ]);

  const missing: string[] = [];
  if (chainTask) {
    const haveKind = (k: string, h: string) => dbEntries.some((e) => e.kind === k && e.hash === h);
    if (chainTask.rubricHash && !haveKind("rubric", chainTask.rubricHash)) missing.push("rubric");
    if (chainTask.submissionHash && !haveKind("submission", chainTask.submissionHash)) missing.push("submission");
    if (chainTask.verdictHash && !haveKind("verdict", chainTask.verdictHash)) missing.push("verdict");
  }

  const replicated = manifests.filter((m) => Boolean(m.external_ref));
  const lastVerifiedAt = manifests.reduce<number | null>(
    (max, m) => (m.last_verified_at && (!max || m.last_verified_at > max) ? m.last_verified_at : max),
    null,
  );

  return {
    taskId,
    onChain: {
      found: Boolean(chainTask),
      rubricCommitted: Boolean(chainTask?.rubricHash),
      submissionCommitted: Boolean(chainTask?.submissionHash),
      verdictCommitted: Boolean(chainTask?.verdictHash),
    },
    database: {
      available: dbEntries.length > 0 || manifests.length > 0,
      evidenceRecords: dbEntries.length,
      manifestCount: manifests.length,
      missingCommitments: missing,
    },
    archive: {
      exportSupported: true,
      importHashVerified: true,
    },
    externalReplication: {
      adapter: adapter.name,
      configured: adapter.isConfigured(),
      replicatedPublicCount: replicated.length,
      lastVerifiedAt,
      note: adapter.isConfigured()
        ? "Only explicitly public manifests can replicate to configured IPFS storage; persistence depends on pinning retention."
        : "External IPFS node not configured (zero-cost database + portable archive mode active).",
    },
    manifests,
  };
}
