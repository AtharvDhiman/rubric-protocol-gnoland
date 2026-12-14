import { randomUUID } from "node:crypto";
import type { Receipt, Task } from "../circuit";
import { dbDialect, dbFirst, dbRows, dbRun, withDbTransaction } from "./storage";

export type VerifierProfileRecord = {
  wallet: string;
  name: string;
  capabilities: string[];
  categories: string[];
  providerMode: string;
  operatorNote: string;
  available: boolean;
  lastHeartbeat: number | null;
  updatedAt: number;
};

export async function upsertVerifierProfile(
  scope: string,
  wallet: string,
  profile: Omit<VerifierProfileRecord, "wallet" | "lastHeartbeat" | "updatedAt">,
) {
  const now = Date.now();
  return dbRun(
    `INSERT INTO verifier_profiles
      (scope, wallet, name, capabilities, categories, provider_mode, operator_note, available, last_heartbeat, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(scope, wallet) DO UPDATE SET
      name=excluded.name, capabilities=excluded.capabilities, categories=excluded.categories,
      provider_mode=excluded.provider_mode, operator_note=excluded.operator_note,
      available=excluded.available, last_heartbeat=excluded.last_heartbeat, updated_at=excluded.updated_at`,
    scope,
    wallet,
    profile.name,
    JSON.stringify(profile.capabilities),
    JSON.stringify(profile.categories),
    profile.providerMode,
    profile.operatorNote,
    profile.available ? 1 : 0,
    now,
    now,
  );
}

export async function listVerifierProfiles(scope: string): Promise<VerifierProfileRecord[]> {
  type Row = {
    wallet: string;
    name: string;
    capabilities: string;
    categories: string;
    provider_mode: string;
    operator_note: string;
    available: number;
    last_heartbeat: number | null;
    updated_at: number;
  };
  const records = await dbRows<Row>(
    `SELECT wallet, name, capabilities, categories, provider_mode, operator_note, available, last_heartbeat, updated_at
     FROM verifier_profiles WHERE scope=? ORDER BY updated_at DESC, wallet LIMIT 60`,
    scope,
  );
  return records.map((row) => ({
    wallet: row.wallet,
    name: row.name,
    capabilities: JSON.parse(row.capabilities) as string[],
    categories: JSON.parse(row.categories) as string[],
    providerMode: row.provider_mode,
    operatorNote: row.operator_note,
    available: Number(row.available) === 1,
    lastHeartbeat: row.last_heartbeat === null ? null : Number(row.last_heartbeat),
    updatedAt: Number(row.updated_at),
  }));
}

export async function getVerifierProfile(scope: string, wallet: string): Promise<VerifierProfileRecord | null> {
  const profiles = await listVerifierProfiles(scope);
  return profiles.find((p) => p.wallet === wallet) ?? null;
}

const verifierJobLeaseMs = 180_000;

export async function claimVerifierJob(scope: string, task: string, verifier: string) {
  const token = randomUUID();
  const now = Date.now();
  const leaseUntil = now + verifierJobLeaseMs;
  const rows = await dbRows<{ tries: number }>(
    `INSERT INTO verifier_jobs (scope, task, verifier, status, tries, lease_token, lease_until, claimed_at, updated_at)
     VALUES (?, ?, ?, 'claimed', 1, ?, ?, ?, ?)
     ON CONFLICT(scope, task, verifier) DO UPDATE SET
       status='claimed', tries=verifier_jobs.tries+1, lease_token=excluded.lease_token,
       lease_until=excluded.lease_until, claimed_at=COALESCE(verifier_jobs.claimed_at, excluded.claimed_at),
       updated_at=excluded.updated_at
     WHERE verifier_jobs.status IN ('pending','expired') OR (verifier_jobs.status='claimed' AND verifier_jobs.lease_until <= ?)
     RETURNING tries`,
    scope,
    task,
    verifier,
    token,
    leaseUntil,
    now,
    now,
    now,
  );
  if (!rows.length) return null;
  return { token, tries: Number(rows[0].tries), leaseUntil };
}

export function completeVerifierJob(
  scope: string,
  task: string,
  verifier: string,
  token: string,
  status: "submitted" | "completed" | "referred",
  reportDigest = "",
  txHash = "",
) {
  const now = Date.now();
  return dbRun(
    `UPDATE verifier_jobs SET status=?, report_digest=?, tx_hash=?, lease_token=NULL, lease_until=NULL,
      completed_at=?, updated_at=?
     WHERE scope=? AND task=? AND verifier=? AND lease_token=? AND status='claimed' AND lease_until>?`,
    status,
    reportDigest,
    txHash,
    now,
    now,
    scope,
    task,
    verifier,
    token,
    now,
  );
}

export function releaseVerifierJob(scope: string, task: string, verifier: string, token: string, errorDetail = "") {
  const now = Date.now();
  return dbRun(
    `UPDATE verifier_jobs SET status='pending', lease_token=NULL, lease_until=NULL, error_detail=?, updated_at=?
     WHERE scope=? AND task=? AND verifier=? AND lease_token=? AND status='claimed' AND lease_until>?`,
    errorDetail.slice(0, 300),
    now,
    scope,
    task,
    verifier,
    token,
    now,
  );
}

export function recoverStaleVerifierJobs(scope: string) {
  const now = Date.now();
  return dbRun(
    `UPDATE verifier_jobs SET status='expired', lease_token=NULL, lease_until=NULL,
      error_detail='Claim lease expired before vote publication.', updated_at=?
     WHERE scope=? AND status='claimed' AND lease_until <= ?`,
    now,
    scope,
    now,
  );
}

export async function listVerifierJobs(scope: string, verifier?: string) {
  type Row = {
    task: string;
    verifier: string;
    status: string;
    tries: number;
    report_digest: string | null;
    tx_hash: string | null;
    error_detail: string;
    claimed_at: number | null;
    completed_at: number | null;
    updated_at: number;
  };
  return dbRows<Row>(
    `SELECT task, verifier, status, tries, report_digest, tx_hash, error_detail, claimed_at, completed_at, updated_at
     FROM verifier_jobs WHERE scope=? ${verifier ? "AND verifier=?" : ""} ORDER BY updated_at DESC LIMIT 60`,
    ...(verifier ? [scope, verifier] : [scope]),
  );
}

export type TelemetryStatus = "ok" | "cached" | "refused" | "quota" | "timeout" | "unreachable" | "unusable" | "circuit_open";

export function recordProviderTelemetry(
  scope: string,
  entry: {
    provider: string;
    model: string;
    agentRole: string;
    status: TelemetryStatus;
    latencyMs: number;
    cached?: boolean;
    errorKind?: string;
    detail?: string;
  },
) {
  return dbRun(
    `INSERT INTO provider_telemetry
      (scope, id, provider, model, agent_role, status, latency_ms, cached, error_kind, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    scope,
    randomUUID(),
    entry.provider,
    entry.model,
    entry.agentRole,
    entry.status,
    Math.max(0, Math.round(entry.latencyMs)),
    entry.cached ? 1 : 0,
    (entry.errorKind ?? "").slice(0, 60),
    (entry.detail ?? "").slice(0, 300),
    Date.now(),
  );
}

export async function summarizeProviderTelemetry(scope: string, since: number) {
  type Row = {
    provider: string;
    model: string;
    status: string;
    count: number;
    avg_latency_ms: number;
    cached_count: number;
  };
  const rows = await dbRows<Row>(
    `SELECT provider, model, status, COUNT(*) AS count, AVG(latency_ms) AS avg_latency_ms,
      SUM(cached) AS cached_count
     FROM provider_telemetry WHERE scope=? AND created_at >= ?
     GROUP BY provider, model, status ORDER BY count DESC LIMIT 60`,
    scope,
    since,
  );
  return rows.map((row) => ({
    provider: row.provider,
    model: row.model,
    status: row.status,
    count: Number(row.count),
    avgLatencyMs: Math.round(Number(row.avg_latency_ms ?? 0)),
    cachedCount: Number(row.cached_count ?? 0),
  }));
}

export async function readAiCache(scope: string, cacheKey: string) {
  const row = await dbFirst<{ response_json: string; expires_at: number }>(
    "SELECT response_json, expires_at FROM ai_cache WHERE scope=? AND cache_key=? AND expires_at > ?",
    scope,
    cacheKey,
    Date.now(),
  );
  return row ? JSON.parse(row.response_json) as unknown : null;
}

export async function writeAiCache(
  scope: string,
  cacheKey: string,
  policy: string,
  provider: string,
  model: string,
  value: unknown,
  ttlMs = 15 * 60_000,
) {
  const now = Date.now();
  await dbRun("DELETE FROM ai_cache WHERE expires_at <= ?", now);
  return dbRun(
    `INSERT INTO ai_cache (scope, cache_key, policy, provider, model, response_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(scope, cache_key) DO UPDATE SET
      response_json=excluded.response_json, created_at=excluded.created_at, expires_at=excluded.expires_at`,
    scope,
    cacheKey,
    policy,
    provider,
    model,
    JSON.stringify(value),
    now,
    now + ttlMs,
  );
}

export function saveRiskObservation(
  scope: string,
  item: {
    subjectType: string;
    subjectId: string;
    riskCategory: string;
    severity: "info" | "low" | "medium" | "high";
    score: number;
    sampleSize: number;
    body: unknown;
  },
) {
  return dbRun(
    `INSERT INTO risk_observations (scope, id, subject_type, subject_id, risk_category, severity, score, sample_size, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    scope,
    randomUUID(),
    item.subjectType,
    item.subjectId,
    item.riskCategory,
    item.severity,
    Math.max(0, Math.min(100, Math.round(item.score))),
    Math.max(0, Math.round(item.sampleSize)),
    JSON.stringify(item.body),
    Date.now(),
  );
}

export async function recentRiskObservations(scope: string, subjectId?: string) {
  type Row = {
    id: string;
    subject_type: string;
    subject_id: string;
    risk_category: string;
    severity: string;
    score: number;
    sample_size: number;
    body: string;
    created_at: number;
  };
  const records = await dbRows<Row>(
    `SELECT id, subject_type, subject_id, risk_category, severity, score, sample_size, body, created_at
     FROM risk_observations WHERE scope=? ${subjectId ? "AND subject_id=?" : ""}
     ORDER BY created_at DESC LIMIT 50`,
    ...(subjectId ? [scope, subjectId] : [scope]),
  );
  return records.map((r) => ({ ...r, body: JSON.parse(r.body) as unknown, created_at: Number(r.created_at) }));
}

export async function graphSourceData(scope: string, limitTasks = 240) {
  const [taskRows, receiptRows, revisionRows, agentRows] = await Promise.all([
    dbRows<{ body: string; category: string | null }>(
      "SELECT body, category FROM task_index WHERE scope=? ORDER BY id DESC LIMIT ?",
      scope,
      limitTasks,
    ),
    dbRows<Receipt>(
      "SELECT task, method, hash, height, time, signer, commitment FROM receipts WHERE scope=? ORDER BY height DESC LIMIT ?",
      scope,
      limitTasks * 4,
    ),
    dbRows<Receipt>(
      "SELECT task, method, hash, height, time, signer, commitment FROM revision_receipts WHERE scope=? ORDER BY height DESC LIMIT ?",
      scope,
      limitTasks * 3,
    ),
    dbRows<{ wallet: string }>(
      "SELECT wallet FROM agent_profiles WHERE scope=? ORDER BY updated_at DESC LIMIT 100",
      scope,
    ),
  ]);
  const tasks = taskRows.map((row) => JSON.parse(row.body) as Task);
  return {
    tasks,
    receipts: [...receiptRows, ...revisionRows],
    agentWallets: agentRows.map((row) => row.wallet),
  };
}

export async function recentPublicSubmissions(scope: string, limit = 160) {
  return dbRows<{ task: string; hash: string; body: string }>(
    "SELECT task, hash, body FROM evidence WHERE scope=? AND kind='submission' ORDER BY task DESC LIMIT ?",
    scope,
    limit,
  );
}

export function saveEvidenceManifest(
  scope: string,
  record: {
    task: string;
    evidenceId: string;
    kind: string;
    sha256: string;
    evidenceType: string;
    source: string;
    adapterVersion: string;
    verificationPolicy: string;
    privacy: "public" | "private" | "restricted";
    availability: string;
    body: unknown;
    externalRef?: string;
    lastVerifiedAt?: number | null;
    ownerWallet?: string;
  },
  execute = dbRun,
) {
  const now = Date.now();
  return execute(
    `INSERT INTO evidence_manifests
      (scope, task, evidence_id, kind, sha256, evidence_type, source, adapter_version, verification_policy,
       privacy, availability, body, external_ref, last_verified_at, created_at, owner_wallet)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(scope, task, evidence_id) DO NOTHING`,
    scope,
    record.task,
    record.evidenceId,
    record.kind,
    record.sha256,
    record.evidenceType,
    record.source.slice(0, 200),
    record.adapterVersion,
    record.verificationPolicy,
    record.privacy,
    record.availability,
    JSON.stringify(record.body),
    record.externalRef ?? "",
    record.lastVerifiedAt ?? null,
    now,
    record.ownerWallet ?? null,
  );
}

export async function listEvidenceManifests(scope: string, task: string, viewer?: string) {
  type Row = {
    task: string;
    evidence_id: string;
    kind: string;
    sha256: string;
    evidence_type: string;
    source: string;
    adapter_version: string;
    verification_policy: string;
    privacy: "public" | "private" | "restricted";
    availability: string;
    body: string;
    external_ref: string;
    last_verified_at: number | null;
    created_at: number;
  };
  const rows = await dbRows<Row>(
    `SELECT task, evidence_id, kind, sha256, evidence_type, source, adapter_version, verification_policy,
       privacy, availability, body, external_ref, last_verified_at, created_at
     FROM evidence_manifests WHERE scope=? AND task=? AND (privacy='public' OR owner_wallet=?)
     ORDER BY created_at DESC, evidence_id LIMIT 50`,
    scope,
    task,
    viewer || null,
  );
  return rows.map((row) => ({
    ...row,
    last_verified_at: row.last_verified_at === null ? null : Number(row.last_verified_at),
    created_at: Number(row.created_at),
    manifest: JSON.parse(row.body) as unknown,
  }));
}

export function listAllTaskEvidence(scope: string, task: string) {
  return dbRows<{ kind: string; hash: string; body: string }>(
    "SELECT kind, hash, body FROM evidence WHERE scope=? AND task=? ORDER BY kind, hash",
    scope,
    task,
  );
}

export function upsertGitHubSubscription(
  scope: string,
  sub: {
    repository: string;
    ownerWallet: string;
    trackIssues: boolean;
    trackPrs: boolean;
    trackWorkflows: boolean;
    active: boolean;
  },
) {
  return dbRun(
    `INSERT INTO github_subscriptions
      (scope, repository, owner_wallet, track_issues, track_prs, track_workflows, active, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(scope, repository) DO UPDATE SET
      track_issues=excluded.track_issues,
      track_prs=excluded.track_prs, track_workflows=excluded.track_workflows,
      active=excluded.active, updated_at=excluded.updated_at WHERE github_subscriptions.owner_wallet=excluded.owner_wallet`,
    scope,
    sub.repository.toLowerCase(),
    sub.ownerWallet,
    sub.trackIssues ? 1 : 0,
    sub.trackPrs ? 1 : 0,
    sub.trackWorkflows ? 1 : 0,
    sub.active ? 1 : 0,
    Date.now(),
  );
}

export async function listGitHubSubscriptions(scope: string, repository?: string) {
  type Row = {
    repository: string;
    owner_wallet: string;
    track_issues: number;
    track_prs: number;
    track_workflows: number;
    active: number;
    last_delivery_at: number | null;
    last_error: string;
    updated_at: number;
  };
  const rows = await dbRows<Row>(
    `SELECT repository, owner_wallet, track_issues, track_prs, track_workflows, active,
       last_delivery_at, last_error, updated_at
     FROM github_subscriptions WHERE scope=?${repository ? " AND repository=?" : ""} ORDER BY updated_at DESC LIMIT 30`,
    scope, ...(repository ? [repository] : []),
  );
  return rows.map((r) => ({
    repository: r.repository,
    ownerWallet: r.owner_wallet,
    trackIssues: Number(r.track_issues) === 1,
    trackPrs: Number(r.track_prs) === 1,
    trackWorkflows: Number(r.track_workflows) === 1,
    active: Number(r.active) === 1,
    lastDeliveryAt: r.last_delivery_at === null ? null : Number(r.last_delivery_at),
    lastError: r.last_error,
    updatedAt: Number(r.updated_at),
  }));
}

export function touchGitHubSubscription(scope: string, repository: string, error = "") {
  const now = Date.now();
  return dbRun(
    `UPDATE github_subscriptions SET last_delivery_at=?, last_error=?, updated_at=?
     WHERE scope=? AND repository=?`,
    now,
    error.slice(0, 240),
    now,
    scope,
    repository.toLowerCase(),
  );
}

const agentLeaseMs = 120_000;
export const maxAgentAttempts = 5;

export async function enqueueAgentJob(
  scope: string,
  job: {
    task: string;
    agentWallet: string;
    capability: string;
    priority?: number;
    dueAt?: number;
    deadlineAt: number;
    idempotencyKey?: string;
  },
) {
  const id = randomUUID().replaceAll("-", "");
  const now = Date.now();
  const key = job.idempotencyKey ? JSON.stringify([job.agentWallet, job.task, job.capability, job.idempotencyKey]) : null;
  const inserted = await dbRun(
    `INSERT INTO agent_jobs
      (scope, id, task, agent_wallet, capability, status, tries, priority, due_at, deadline_at, idempotency_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
    scope,
    id,
    job.task,
    job.agentWallet,
    job.capability,
    job.priority ?? 0,
    job.dueAt ?? now,
    job.deadlineAt,
    key,
    now,
    now,
  );
  if (inserted > 0) return id;
  if (job.idempotencyKey) {
    const existing = await dbFirst<{ id: string }>(
      "SELECT id FROM agent_jobs WHERE scope=? AND idempotency_key=?",
      scope,
      key,
    );
    return existing?.id ?? null;
  }
  return null;
}

export async function claimAgentJob(scope: string, agentWallet: string, capability?: string) {
  const token = randomUUID();
  const now = Date.now();
  const leaseUntil = now + agentLeaseMs;
  return withDbTransaction(async (tx) => {
    const candidates = await tx.rows<{ id: string; task: string; capability: string; tries: number; deadline_at: number }>(
      `SELECT id, task, capability, tries, deadline_at FROM agent_jobs
       WHERE scope=? AND agent_wallet=? ${capability ? "AND capability=?" : ""}
         AND deadline_at > ? AND tries < ${maxAgentAttempts}
         AND ((status IN ('queued','retry') AND due_at <= ?) OR (status='running' AND lease_until <= ?))
       ORDER BY priority DESC, due_at ASC, id ASC LIMIT 1`,
      ...(capability ? [scope, agentWallet, capability, now, now, now] : [scope, agentWallet, now, now, now]),
    );
    const chosen = candidates[0];
    if (!chosen) return null;
    const updated = await tx.rows<{ id: string; tries: number }>(
      `UPDATE agent_jobs SET status='running', tries=tries+1, lease_token=?, lease_until=?, updated_at=?
       WHERE scope=? AND id=? AND ((status IN ('queued','retry') AND due_at <= ?) OR (status='running' AND lease_until <= ?))
       RETURNING id, tries`,
      token,
      leaseUntil,
      now,
      scope,
      chosen.id,
      now,
      now,
    );
    if (!updated.length) return null;
    return {
      id: chosen.id,
      task: chosen.task,
      capability: chosen.capability,
      tries: Number(updated[0].tries),
      deadlineAt: Number(chosen.deadline_at),
      token,
    };
  });
}

export function finishAgentJob(
  scope: string,
  id: string,
  token: string,
  status: "completed" | "retry" | "dead" | "cancelled",
  result: unknown,
  errorDetail = "",
  nextDueAt = 0,
  execute = dbRun,
) {
  const now = Date.now();
  return execute(
    `UPDATE agent_jobs SET status=CASE WHEN ?='retry' AND (tries>=? OR deadline_at<=?) THEN 'dead' ELSE ? END, result_json=?, error_detail=?, due_at=?, lease_token=NULL, lease_until=NULL, updated_at=?
     WHERE scope=? AND id=? AND lease_token=? AND status='running' AND lease_until>? AND deadline_at>?`,
    status,
    maxAgentAttempts,
    nextDueAt || now,
    status,
    result === undefined ? null : JSON.stringify(result),
    errorDetail.slice(0, 400),
    nextDueAt || now,
    now,
    scope,
    id,
    token,
    now,
    now,
  );
}

export function recoverStaleAgentJobs(scope: string) {
  const now = Date.now();
  return dbRun(
    `UPDATE agent_jobs SET status=CASE WHEN tries >= ? OR deadline_at <= ? THEN 'dead' ELSE 'retry' END,
      lease_token=NULL, lease_until=NULL, due_at=?,
      error_detail=CASE WHEN deadline_at <= ? THEN 'Execution deadline expired.' ELSE 'Recovered stale worker lease.' END,
      updated_at=?
     WHERE scope=? AND ((status='running' AND lease_until <= ?) OR
       (status IN ('running','queued','retry') AND deadline_at <= ?))`,
    maxAgentAttempts,
    now,
    now,
    now,
    now,
    scope,
    now,
    now,
  );
}

export async function listAgentJobs(scope: string, agentWallet?: string) {
  type Row = {
    id: string;
    task: string;
    agent_wallet: string;
    capability: string;
    status: string;
    tries: number;
    priority: number;
    due_at: number;
    deadline_at: number;
    result_json: string | null;
    error_detail: string;
    created_at: number;
    updated_at: number;
  };
  const rows = await dbRows<Row>(
    `SELECT id, task, agent_wallet, capability, status, tries, priority, due_at, deadline_at,
       result_json, error_detail, created_at, updated_at
     FROM agent_jobs WHERE scope=? ${agentWallet ? "AND agent_wallet=?" : ""}
     ORDER BY updated_at DESC, id DESC LIMIT 40`,
    ...(agentWallet ? [scope, agentWallet] : [scope]),
  );
  return rows.map((row) => ({
    ...row,
    tries: Number(row.tries),
    priority: Number(row.priority),
    due_at: Number(row.due_at),
    deadline_at: Number(row.deadline_at),
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
    result: row.result_json ? JSON.parse(row.result_json) as unknown : null,
  }));
}

export function recordAgentExecution(
  scope: string,
  entry: {
    jobId?: string | null;
    task: string;
    agentWallet: string;
    pipelineId?: string;
    stepName: string;
    status: "success" | "failed" | "skipped";
    durationMs: number;
    submissionHash?: string;
    txHash?: string;
    detail?: string;
  },
  execute = dbRun,
) {
  return execute(
    `INSERT INTO agent_executions
      (scope, id, job_id, task, agent_wallet, pipeline_id, step_name, status, duration_ms, submission_hash, tx_hash, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    scope,
    randomUUID(),
    entry.jobId ?? null,
    entry.task,
    entry.agentWallet,
    entry.pipelineId ?? "",
    entry.stepName,
    entry.status,
    Math.max(0, Math.round(entry.durationMs)),
    entry.submissionHash ?? "",
    entry.txHash ?? "",
    (entry.detail ?? "").slice(0, 400),
    Date.now(),
  );
}

export async function listAgentExecutions(scope: string, agentWallet?: string) {
  type Row = {
    id: string;
    job_id: string | null;
    task: string;
    agent_wallet: string;
    pipeline_id: string;
    step_name: string;
    status: string;
    duration_ms: number;
    submission_hash: string;
    tx_hash: string;
    detail: string;
    created_at: number;
  };
  const rows = await dbRows<Row>(
    `SELECT id, job_id, task, agent_wallet, pipeline_id, step_name, status, duration_ms,
       submission_hash, tx_hash, detail, created_at
     FROM agent_executions WHERE scope=? ${agentWallet ? "AND agent_wallet=?" : ""}
     ORDER BY created_at DESC LIMIT 50`,
    ...(agentWallet ? [scope, agentWallet] : [scope]),
  );
  return rows.map((r) => ({ ...r, duration_ms: Number(r.duration_ms), created_at: Number(r.created_at) }));
}

export async function agentPerformanceMetrics(scope: string, since: number) {
  type Row = {
    agent_wallet: string;
    total: number;
    succeeded: number;
    failed: number;
    avg_duration_ms: number;
  };
  const rows = await dbRows<Row>(
    `SELECT agent_wallet, COUNT(*) AS total,
       SUM(CASE WHEN status='success' THEN 1 ELSE 0 END) AS succeeded,
       SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
       AVG(duration_ms) AS avg_duration_ms
     FROM agent_executions WHERE scope=? AND created_at >= ?
     GROUP BY agent_wallet ORDER BY total DESC LIMIT 30`,
    scope,
    since,
  );
  return rows.map((row) => ({
    agentWallet: row.agent_wallet,
    total: Number(row.total),
    succeeded: Number(row.succeeded ?? 0),
    failed: Number(row.failed ?? 0),
    avgDurationMs: Math.round(Number(row.avg_duration_ms ?? 0)),
  }));
}

export async function advancedAnalyticsSummary(scope: string, since: number, category?: string) {
  const dialect = await dbDialect();
  const teamExpr = dialect === "postgres" ? "t.body::jsonb->>'participation'" : "json_extract(t.body,'$.participation')";
  const disputeExpr = dialect === "postgres" ? "t.body::jsonb->>'disputeHash'" : "json_extract(t.body,'$.disputeHash')";
  const catFilter = category ? " AND category=?" : "";
  const catArgs = category ? [scope, category] : [scope];
  const [protocolRow, agentRow, riskRows, queueRows, verifierRow] = await Promise.all([
    dbFirst<{
      total: number;
      settled: number;
      refunded: number;
      disputed: number;
      team_bounties: number;
      settled_team: number;
      unique_counterparties: number;
    }>(
      `SELECT COUNT(*) AS total,
         SUM(CASE WHEN state='SETTLED' THEN 1 ELSE 0 END) AS settled,
         SUM(CASE WHEN state='REFUNDED' THEN 1 ELSE 0 END) AS refunded,
         SUM(CASE WHEN COALESCE(${disputeExpr},'')<>'' THEN 1 ELSE 0 END) AS disputed,
         SUM(CASE WHEN ${teamExpr}='team' THEN 1 ELSE 0 END) AS team_bounties,
         SUM(CASE WHEN ${teamExpr}='team' AND state='SETTLED' THEN 1 ELSE 0 END) AS settled_team,
         COUNT(DISTINCT CASE WHEN worker<>'' THEN poster || ':' || worker END) AS unique_counterparties
       FROM task_index t WHERE scope=?${catFilter}`,
      ...catArgs,
    ),
    dbFirst<{ jobs: number; succeeded: number; failed: number; avg_ms: number | null }>(
      `SELECT COUNT(*) AS jobs,
         SUM(CASE WHEN status='success' THEN 1 ELSE 0 END) AS succeeded,
         SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
         AVG(duration_ms) AS avg_ms
       FROM agent_executions WHERE scope=? AND created_at >= ?`,
      scope,
      since,
    ),
    dbRows<{ risk_category: string; severity: string; count: number }>(
      `SELECT risk_category, severity, COUNT(*) AS count
       FROM risk_observations WHERE scope=? AND created_at >= ?
       GROUP BY risk_category, severity ORDER BY count DESC LIMIT 20`,
      scope,
      since,
    ),
    dbRows<{ status: string; count: number }>(
      "SELECT status, COUNT(*) AS count FROM agent_jobs WHERE scope=? GROUP BY status",
      scope,
    ),
    dbFirst<{ active_verifiers: number }>(
      "SELECT COUNT(*) AS active_verifiers FROM verifier_profiles WHERE scope=? AND available=1",
      scope,
    ),
  ]);
  return {
    protocol: {
      total: Number(protocolRow?.total ?? 0),
      settled: Number(protocolRow?.settled ?? 0),
      refunded: Number(protocolRow?.refunded ?? 0),
      disputed: Number(protocolRow?.disputed ?? 0),
      teamBounties: Number(protocolRow?.team_bounties ?? 0),
      settledTeam: Number(protocolRow?.settled_team ?? 0),
      uniqueCounterparties: Number(protocolRow?.unique_counterparties ?? 0),
    },
    agents: {
      executions: Number(agentRow?.jobs ?? 0),
      succeeded: Number(agentRow?.succeeded ?? 0),
      failed: Number(agentRow?.failed ?? 0),
      avgDurationMs: agentRow?.avg_ms == null ? null : Math.round(Number(agentRow.avg_ms)),
      activeVerifiers: Number(verifierRow?.active_verifiers ?? 0),
      queue: queueRows.map((r) => ({ status: r.status, count: Number(r.count) })),
    },
    risk: riskRows.map((r) => ({ riskCategory: r.risk_category, severity: r.severity, count: Number(r.count) })),
  };
}
