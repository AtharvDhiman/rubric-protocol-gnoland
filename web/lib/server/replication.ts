import { createHash } from "node:crypto";
import * as z from "zod";
import { readBoundedBytes, readBoundedJson } from "./bounded-json";
import { type Task, hashPattern, idPattern, parseRubric, parseSubmission } from "../circuit";
import { hashRubricHex, hashSubmissionHex, hashVerdictHex, stableStringify } from "../hash";
import { getTask, getVerifierQuorum, getWorkflow, network } from "./chain";
import { challengeHash, reviewHoldHash } from "../review";
import { holdAssessmentDigest } from "../proof";
import { saveEvidence, withDbTransaction } from "./storage";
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
      method: "POST", redirect: "error",
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`IPFS upload failed (${res.status}).`);
    const read = await readBoundedJson(res, 16_384);
    if (!read.ok) throw new Error("IPFS returned invalid metadata.");
    const json = z.object({ Hash: z.string().regex(cidPattern) }).parse(read.value);
    const verified = await this.verifyPublic(`ipfs://${json.Hash}`, expectedSha256);
    if (!verified.ok) throw new Error("IPFS readback digest verification failed.");
    return { externalRef: `ipfs://${json.Hash}`, verifiedSha256: expectedSha256 };
  }

  async verifyPublic(externalRef: string, expectedSha256: string) {
    if (!this.isConfigured()) return { ok: false, verifiedAt: Date.now() };
    const cid = externalRef.replace(/^ipfs:\/\//, "");
    if (!cidPattern.test(cid)) return { ok: false, verifiedAt: Date.now() };
    const res = await fetch(`${this.apiBase}/api/v0/cat?arg=${encodeURIComponent(cid)}`, {
      method: "POST", redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, verifiedAt: Date.now() };
    const read = await readBoundedBytes(res, 64_000);
    if (!read.ok) return { ok: false, verifiedAt: Date.now() };
    const buf = read.value;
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

// Never export a staged or superseded assessment as confirmed evidence.
async function committedEntries(
  taskId: string, entries: PortableArchive["entries"], knownTask?: Task,
) {
  if (!entries.length) return [];
  if (!idPattern.test(taskId)) throw new Error("Invalid bounty identifier.");
  const task = knownTask ?? await getTask(taskId);
  if (!task || task.id !== taskId) throw new Error("Unknown bounty.");
  const [workflow, quorum] = await Promise.all([
    entries.some(e => e.kind === "workflow" || (e.kind === "submission" && e.hash !== task.submissionHash))
      ? getWorkflow(taskId) : null,
    task.quorumThreshold ? getVerifierQuorum(taskId) : null,
  ]);
  const work = new Set([task.submissionHash, ...(workflow?.revisions.flatMap(r => [r.before, r.after]) ?? [])]);
  const details = new Set([...(workflow?.applications.map(a => a.proposal) ?? []),
    ...(workflow?.revisions.map(r => r.detail) ?? [])]);
  const hold = entries.find(e => e.kind === "hold" && e.hash === task.holdHash)?.body;
  const verdicts = new Set([task.verdictHash, task.proposedHash, holdAssessmentDigest(hold, task.holdHash),
    ...(quorum?.votes.map(v => v.evidence) ?? [])]);
  const net = network();
  return entries.filter(item => {
    const { kind, hash, body } = item;
    if (kind === "rubric") {
      const rubric = parseRubric(body);
      if (rubric && hash === task.rubricHash && hashRubricHex(rubric) === hash) {
        item.body = rubric;
        return true;
      }
    } else if (kind === "workflow" || kind === "submission") {
      const content = parseSubmission(body);
      if (content && (kind === "submission" ? work : details).has(hash) && hashSubmissionHex(content) === hash) {
        item.body = content;
        return true;
      }
    } else if (kind === "hold" && typeof body === "string") {
      if (hash === task.holdHash && reviewHoldHash(body) === hash) return true;
      if (hash === task.disputeHash && task.proposedHash &&
          challengeHash(net.chainId, net.realm, taskId, task.proposedHash, body) === hash) return true;
    } else if (kind === "verdict" && body && typeof body === "object" &&
        verdicts.has(hash) && hashVerdictHex(body) === hash) return true;
    return false;
  });
}

/** Build a deterministic, SHA-256 verified portable archive for backup and recovery. */
export async function buildPortableEvidenceArchive(
  scope: string,
  taskId: string,
  options: { publicOnly?: boolean; viewer?: string; task?: Task } = {},
): Promise<PortableArchive> {
  const [rawEntries, rawManifests] = await Promise.all([
    options.publicOnly ? [] : listAllTaskEvidence(scope, taskId),
    listEvidenceManifests(scope, taskId, options.publicOnly ? undefined : options.viewer),
  ]);

  const candidates = options.publicOnly
    ? []
    : rawEntries.map((row) => ({
        kind: row.kind as "rubric" | "submission" | "verdict" | "hold" | "workflow",
        hash: row.hash,
        body: JSON.parse(row.body) as unknown,
      }));

  const entries = await committedEntries(taskId, candidates, options.task);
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
export async function verifyAndImportEvidenceArchive(scope: string, raw: unknown, ownerWallet?: string) {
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

  // A digest supplied alongside an archive only detects accidental damage.
  // Bind every record to the current network before opening a transaction.
  const { taskId, entries, manifests } = archive;
  if (taskId.startsWith("github:")) throw new Error("Refresh repository snapshots via GitHub.");
  if ((await committedEntries(taskId, entries)).length !== entries.length)
    throw new Error("Evidence does not match a confirmed commitment.");
  return withDbTransaction(async tx => {
    let restoredEntries = 0;
    let restoredManifests = 0;
    for (const entry of entries) {
      restoredEntries += await saveEvidence(scope, taskId, entry.kind, entry.hash, entry.body, tx.run);
    }
    for (const m of manifests) {
      if (m.body === undefined || Buffer.byteLength(JSON.stringify(m.body)) > 64_000)
        throw new Error("Invalid manifest size.");
      restoredManifests += await saveEvidenceManifest(scope, {
        task: taskId, evidenceId: m.evidenceId, kind: m.kind, sha256: m.sha256,
        evidenceType: m.evidenceType, source: m.source, adapterVersion: m.adapterVersion,
        verificationPolicy: m.verificationPolicy, privacy: m.privacy, ownerWallet,
        availability: "database", body: m.body,
      }, tx.run);
    }
    return { verified: true, archiveDigest: archive.archiveDigest, restoredEntries, restoredManifests };
  });
}

/** Summarize on-chain commitments, database records, and external replication availability for a task. */
export async function inspectEvidenceAvailability(
  scope: string,
  taskId: string,
  adapter: ExternalStorageAdapter = new IpfsStorageAdapter(),
  viewer?: string,
) {
  const [chainTask, dbEntries, manifests] = await Promise.all([
    idPattern.test(taskId) ? getTask(taskId).catch(() => null) : Promise.resolve(null),
    listAllTaskEvidence(scope, taskId),
    listEvidenceManifests(scope, taskId, viewer),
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
