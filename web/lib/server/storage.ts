import type { HoldNote, Receipt, Task } from "../circuit";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Pool, types } from "pg";
import { randomUUID } from "node:crypto";
import type { AgentListing, AgentProfile } from "../agent-profile";
import { activityRetention, defaultActivityPreferences, type ActivityPreferences, type Notice, type NoticeInput } from "../activity";
import type { VerificationTrace, VerdictResult } from "../verifier";

type RecordKind = "rubric" | "submission" | "verdict" | "hold" | "workflow";
type JudgeAttempt = { note: string; retry_at: number; pending: string | null };
export type Settlement = {
  method: "RecordHold" | "RecordVerdict";
  args: string[];
  hash: string;
};

export async function otherSubmissionCount(scope: string, task: string, digest: string) {
  const row = await first<{ count: number }>(
    "SELECT COUNT(*) AS count FROM evidence WHERE scope=? AND hash=? AND kind='submission' AND task<>?",
    scope, digest, task,
  );
  return Number(row?.count ?? 0);
}

type Value = string | number | null;

interface Database {
  dialect: "postgres" | "sqlite";
  run(sql: string, ...args: Value[]): Promise<number>;
  rows<T>(sql: string, ...args: Value[]): Promise<T[]>;
  transaction<T>(fn: (tx: Pick<Database, "run" | "rows">) => Promise<T>): Promise<T>;
}

const mainnetLedger = `
    CREATE TABLE IF NOT EXISTS mainnet_signatures (
      scope TEXT NOT NULL, task TEXT NOT NULL, slot INTEGER NOT NULL
        CONSTRAINT mainnet_signatures_slot_v2 CHECK(slot BETWEEN 1 AND 11),
      reserved_at INTEGER NOT NULL, PRIMARY KEY (scope, task), UNIQUE (scope, slot)
    ) STRICT;`;

// Run under the same migration lock as schema creation. A deploy, rotation or
// rollback must never recreate the production ledger or free a used attempt.
const extendPostgresLedger = `
  DO $ledger$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='mainnet_signatures'::regclass
      AND conname='mainnet_signatures_slot_v2') THEN
      ALTER TABLE mainnet_signatures
        DROP CONSTRAINT mainnet_signatures_slot_check,
        ADD CONSTRAINT mainnet_signatures_slot_v2 CHECK(slot BETWEEN 1 AND 11);
    END IF;
  END
  $ledger$;`;

const schema = mainnetLedger + `
    CREATE TABLE IF NOT EXISTS evidence (
      scope TEXT NOT NULL, task TEXT NOT NULL, kind TEXT NOT NULL,
      hash TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (scope, task, kind, hash)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS attempts (
      scope TEXT NOT NULL, task TEXT NOT NULL, note TEXT NOT NULL,
      retry_at INTEGER NOT NULL, pending TEXT, PRIMARY KEY (scope, task)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS leases (
      scope TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS receipts (
      scope TEXT NOT NULL, task TEXT NOT NULL, method TEXT NOT NULL, hash TEXT NOT NULL,
      height INTEGER NOT NULL, time INTEGER NOT NULL, signer TEXT NOT NULL, commitment TEXT NOT NULL,
      PRIMARY KEY (scope,task,method)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS notes (
      scope TEXT NOT NULL, task TEXT NOT NULL, nonce TEXT NOT NULL, signer TEXT NOT NULL,
      reason TEXT NOT NULL, time INTEGER NOT NULL, proof TEXT NOT NULL,
      PRIMARY KEY (scope,task,nonce)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS revision_receipts (
      scope TEXT NOT NULL, task TEXT NOT NULL, method TEXT NOT NULL, hash TEXT NOT NULL, height INTEGER NOT NULL,
      time INTEGER NOT NULL, signer TEXT NOT NULL, commitment TEXT NOT NULL,
      PRIMARY KEY (scope,task,method,hash)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS wallet_sessions (
      scope TEXT NOT NULL, nonce TEXT NOT NULL, origin TEXT NOT NULL, wallet TEXT NOT NULL,
      expires_at INTEGER NOT NULL, token_digest TEXT UNIQUE, PRIMARY KEY (scope,nonce)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS wallet_sessions_expiry ON wallet_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS agent_profiles (
      scope TEXT NOT NULL, wallet TEXT NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (scope,wallet)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS notification_preferences (
      scope TEXT NOT NULL, wallet TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (scope,wallet)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS wallet_notifications (
      scope TEXT NOT NULL, wallet TEXT NOT NULL, id TEXT NOT NULL, task TEXT NOT NULL, kind TEXT NOT NULL,
      delivered_at INTEGER NOT NULL, read_at INTEGER, PRIMARY KEY (scope,wallet,id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS wallet_notifications_delivery ON wallet_notifications(scope,wallet,delivered_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS github_events (
      scope TEXT NOT NULL, digest TEXT NOT NULL, delivery TEXT NOT NULL, repository TEXT NOT NULL,
      event TEXT NOT NULL, action TEXT NOT NULL, resource TEXT NOT NULL, time INTEGER NOT NULL,
      PRIMARY KEY (scope,digest), UNIQUE(scope,delivery)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS github_events_repository ON github_events(scope,repository,time DESC);
    CREATE TABLE IF NOT EXISTS teams (
      scope TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL,
      capabilities TEXT NOT NULL, created_at INTEGER NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 12),
      PRIMARY KEY(scope,id), UNIQUE(scope,owner,slot)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS teams_owner ON teams(scope,owner,created_at DESC);
    CREATE TABLE IF NOT EXISTS team_members (
      scope TEXT NOT NULL, team TEXT NOT NULL, wallet TEXT NOT NULL,
      slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 8), status TEXT NOT NULL CHECK (status IN ('invited','active')),
      PRIMARY KEY(scope,team,wallet), UNIQUE(scope,team,slot), FOREIGN KEY(scope,team) REFERENCES teams(scope,id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS team_members_wallet ON team_members(scope,wallet,team);
    CREATE TABLE IF NOT EXISTS monitor (
      scope TEXT PRIMARY KEY, height INTEGER NOT NULL DEFAULT 0,
      lastRun INTEGER, lastWork INTEGER, result TEXT, healthy INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS quotas (
      scope TEXT PRIMARY KEY, day INTEGER NOT NULL, used INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS verification_jobs (
      scope TEXT NOT NULL, task TEXT NOT NULL, status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0,
      queued_at INTEGER NOT NULL, due_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      lease_token TEXT, lease_until INTEGER, detail TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (scope,task)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS verification_runs (
      scope TEXT NOT NULL, id TEXT NOT NULL, task TEXT NOT NULL, rubric TEXT NOT NULL, submission TEXT NOT NULL,
      policy TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, attempt INTEGER NOT NULL,
      outcome TEXT, model TEXT, body TEXT, PRIMARY KEY (scope,id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS verification_recent ON verification_runs(scope,task,started_at DESC);
    CREATE INDEX IF NOT EXISTS verification_retention ON verification_runs(scope,started_at);

    CREATE TABLE IF NOT EXISTS task_index (
      scope TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, rank INTEGER NOT NULL,
      poster TEXT NOT NULL, worker TEXT NOT NULL, signer TEXT NOT NULL,
      rubric_hash TEXT NOT NULL, verdict_hash TEXT NOT NULL, category TEXT,
      amount INTEGER NOT NULL, method TEXT NOT NULL, confidence INTEGER NOT NULL,
      body TEXT NOT NULL, PRIMARY KEY (scope,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS disputes (
      scope TEXT NOT NULL, task TEXT NOT NULL, signer TEXT NOT NULL, nonce TEXT NOT NULL,
      reason TEXT NOT NULL, time INTEGER NOT NULL, proof TEXT NOT NULL, PRIMARY KEY(scope,task,signer)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS task_snapshot (
      scope TEXT PRIMARY KEY, initialized_count INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS tasks_state ON task_index(scope,state,id);
    CREATE INDEX IF NOT EXISTS tasks_category ON task_index(scope,category,id);
    CREATE INDEX IF NOT EXISTS tasks_poster ON task_index(scope,poster,id);
    CREATE INDEX IF NOT EXISTS tasks_worker ON task_index(scope,worker,id);
    CREATE INDEX IF NOT EXISTS tasks_signer ON task_index(scope,signer,id);
    CREATE INDEX IF NOT EXISTS tasks_rubric ON task_index(scope,rubric_hash,id);
    CREATE INDEX IF NOT EXISTS tasks_verdict ON task_index(scope,verdict_hash,id);
    CREATE INDEX IF NOT EXISTS receipts_signer ON receipts(scope,signer,task);
    CREATE INDEX IF NOT EXISTS jobs_due ON verification_jobs(scope,status,due_at);
    CREATE INDEX IF NOT EXISTS evidence_hash ON evidence(scope,hash);
    CREATE INDEX IF NOT EXISTS receipts_hash ON receipts(scope,hash);
    CREATE INDEX IF NOT EXISTS receipts_recent_method ON receipts(scope,method,height DESC);
    CREATE INDEX IF NOT EXISTS verifier_vote_time ON revision_receipts(scope,method,time);
    CREATE INDEX IF NOT EXISTS hold_signer ON notes(scope,signer,task);

    CREATE TABLE IF NOT EXISTS verifier_profiles (
      scope TEXT NOT NULL, wallet TEXT NOT NULL, name TEXT NOT NULL,
      capabilities TEXT NOT NULL, categories TEXT NOT NULL, provider_mode TEXT NOT NULL,
      operator_note TEXT NOT NULL DEFAULT '', available INTEGER NOT NULL DEFAULT 1,
      last_heartbeat INTEGER, updated_at INTEGER NOT NULL,
      PRIMARY KEY (scope, wallet)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS verifier_profiles_available ON verifier_profiles(scope, available, updated_at DESC);

    CREATE TABLE IF NOT EXISTS verifier_jobs (
      scope TEXT NOT NULL, task TEXT NOT NULL, verifier TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','claimed','submitted','completed','referred','expired')),
      tries INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until INTEGER,
      report_digest TEXT, tx_hash TEXT, error_detail TEXT NOT NULL DEFAULT '',
      claimed_at INTEGER, completed_at INTEGER, updated_at INTEGER NOT NULL,
      PRIMARY KEY (scope, task, verifier)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS verifier_jobs_status ON verifier_jobs(scope, verifier, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS verifier_jobs_lease ON verifier_jobs(scope, status, lease_until);

    CREATE TABLE IF NOT EXISTS provider_telemetry (
      scope TEXT NOT NULL, id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL,
      agent_role TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('ok','cached','refused','quota','timeout','unreachable','unusable','circuit_open')),
      latency_ms INTEGER NOT NULL, cached INTEGER NOT NULL DEFAULT 0, error_kind TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
      PRIMARY KEY (scope, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS provider_telemetry_recent ON provider_telemetry(scope, provider, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_cache (
      scope TEXT NOT NULL, cache_key TEXT NOT NULL, policy TEXT NOT NULL,
      provider TEXT NOT NULL, model TEXT NOT NULL, response_json TEXT NOT NULL,
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
      PRIMARY KEY (scope, cache_key)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS ai_cache_expiry ON ai_cache(expires_at);

    CREATE TABLE IF NOT EXISTS risk_observations (
      scope TEXT NOT NULL, id TEXT NOT NULL, subject_type TEXT NOT NULL, subject_id TEXT NOT NULL,
      risk_category TEXT NOT NULL, severity TEXT NOT NULL CHECK (severity IN ('info','low','medium','high')),
      score INTEGER NOT NULL, sample_size INTEGER NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (scope, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS risk_observations_subject ON risk_observations(scope, subject_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS evidence_manifests (
      scope TEXT NOT NULL, task TEXT NOT NULL, evidence_id TEXT NOT NULL, kind TEXT NOT NULL,
      sha256 TEXT NOT NULL, evidence_type TEXT NOT NULL, source TEXT NOT NULL,
      adapter_version TEXT NOT NULL, verification_policy TEXT NOT NULL,
      privacy TEXT NOT NULL CHECK (privacy IN ('public','private','restricted')),
      availability TEXT NOT NULL, body TEXT NOT NULL,
      external_ref TEXT NOT NULL DEFAULT '', last_verified_at INTEGER, created_at INTEGER NOT NULL,
      PRIMARY KEY (scope, task, evidence_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS evidence_manifests_sha ON evidence_manifests(scope, sha256);

    CREATE TABLE IF NOT EXISTS github_subscriptions (
      scope TEXT NOT NULL, repository TEXT NOT NULL, owner_wallet TEXT NOT NULL,
      track_issues INTEGER NOT NULL DEFAULT 1, track_prs INTEGER NOT NULL DEFAULT 1,
      track_workflows INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
      last_delivery_at INTEGER, last_error TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL,
      PRIMARY KEY (scope, repository)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS github_subscriptions_active ON github_subscriptions(scope, active, updated_at DESC);

    CREATE TABLE IF NOT EXISTS agent_jobs (
      scope TEXT NOT NULL, id TEXT NOT NULL, task TEXT NOT NULL, agent_wallet TEXT NOT NULL,
      capability TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('queued','running','retry','completed','dead','cancelled')),
      tries INTEGER NOT NULL DEFAULT 0, priority INTEGER NOT NULL DEFAULT 0,
      lease_token TEXT, lease_until INTEGER, due_at INTEGER NOT NULL, deadline_at INTEGER NOT NULL,
      idempotency_key TEXT, result_json TEXT, error_detail TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (scope, id), UNIQUE (scope, idempotency_key)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS agent_jobs_due ON agent_jobs(scope, status, due_at);
    CREATE INDEX IF NOT EXISTS agent_jobs_wallet ON agent_jobs(scope, agent_wallet, created_at DESC);

    CREATE TABLE IF NOT EXISTS agent_executions (
      scope TEXT NOT NULL, id TEXT NOT NULL, job_id TEXT, task TEXT NOT NULL,
      agent_wallet TEXT NOT NULL, pipeline_id TEXT NOT NULL DEFAULT '', step_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('success','failed','skipped')),
      duration_ms INTEGER NOT NULL, submission_hash TEXT NOT NULL DEFAULT '',
      tx_hash TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
      PRIMARY KEY (scope, id), FOREIGN KEY (scope, job_id) REFERENCES agent_jobs(scope, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS agent_executions_wallet ON agent_executions(scope, agent_wallet, created_at DESC);
    CREATE INDEX IF NOT EXISTS agent_executions_task ON agent_executions(scope, task, created_at DESC);

`;

let connection: Promise<Database> | undefined;

async function connect(): Promise<Database> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const pool = new Pool({
      connectionString: url,
      max: 4,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
      query_timeout: 12000,
      allowExitOnIdle: true,
      types: { getTypeParser: (oid, format) => (oid === 20 ? Number : types.getTypeParser(oid, format)) },
    });
    pool.on("error", () => console.error("Evidence database connection closed."));
    const migration = schema.replaceAll("INTEGER", "BIGINT").replaceAll(" STRICT", "") + extendPostgresLedger +
      " ALTER TABLE evidence_manifests ADD COLUMN IF NOT EXISTS owner_wallet TEXT;";
    try {
      await pool.query(`BEGIN; SELECT pg_advisory_xact_lock(6571361901); ${migration} COMMIT;`);
    } catch (error) {
      await pool.end();
      throw error;
    }

    function prepare(sql: string) {
      let i = 0;
      return sql.replace(/\?/g, () => "$" + ++i);
    }
    return {
      dialect: "postgres",
      async run(sql: string, ...args: Value[]) {
        return (await pool.query(prepare(sql), args)).rowCount ?? 0;
      },
      async rows<T>(sql: string, ...args: Value[]) {
        return (await pool.query(prepare(sql), args)).rows as T[];
      },
      async transaction<T>(fn: (tx: Pick<Database, "run" | "rows">) => Promise<T>) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await fn({
            run: async (sql: string, ...args: Value[]) => (await client.query(prepare(sql), args)).rowCount ?? 0,
            rows: async <R>(sql: string, ...args: Value[]) => (await client.query(prepare(sql), args)).rows as R[],
          });
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      },
    };
  }

  if (process.env.VERCEL === "1") throw new Error("Configure a durable Postgres database for Vercel.");
  const localPath = process.env.RUBRIC_DB_PATH || "data/rubric.sqlite";
  const file = localPath === ":memory:" ? localPath : resolve(/* turbopackIgnore: true */ localPath);
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; ${schema}`);
  // Older private rows have no trustworthy owner. Never assign them to the first reader.
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mainnet_signatures' AND sql NOT LIKE '%mainnet_signatures_slot_v2%'").get())
      db.exec(`ALTER TABLE mainnet_signatures RENAME TO mainnet_signatures_v1;
        ${mainnetLedger}
        INSERT INTO mainnet_signatures (scope, task, slot, reserved_at)
          SELECT scope, task, slot, reserved_at FROM mainnet_signatures_v1;
        DROP TABLE mainnet_signatures_v1;`);
    if (!db.prepare("SELECT 1 FROM pragma_table_info('evidence_manifests') WHERE name='owner_wallet'").get())
      db.exec("ALTER TABLE evidence_manifests ADD COLUMN owner_wallet TEXT");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  let sqliteTxQueue: Promise<unknown> = Promise.resolve();
  return {
    dialect: "sqlite",
    async run(sql: string, ...args: Value[]) {
      await sqliteTxQueue;
      return Number(db.prepare(sql).run(...args).changes);
    },
    async rows<T>(sql: string, ...args: Value[]) {
      await sqliteTxQueue;
      return db.prepare(sql).all(...args) as T[];
    },
    transaction<T>(fn: (tx: Pick<Database, "run" | "rows">) => Promise<T>) {
      const next = sqliteTxQueue.then(async () => {
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn({
            run: async (sql: string, ...args: Value[]) => Number(db.prepare(sql).run(...args).changes),
            rows: async <R>(sql: string, ...args: Value[]) => db.prepare(sql).all(...args) as R[],
          });
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      });
      sqliteTxQueue = next.catch(() => undefined);
      return next;
    },
  };
}

async function database() {
  connection ??= connect().catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function run(sql: string, ...args: Value[]) {
  return (await database()).run(sql, ...args);
}

async function rows<T>(sql: string, ...args: Value[]) {
  return (await database()).rows<T>(sql, ...args);
}

async function first<T>(sql: string, ...args: Value[]) {
  return (await rows<T>(sql, ...args))[0];
}

export const dbRun = run;
export const dbRows = rows;
export const dbFirst = first;
export async function dbDialect() {
  return (await database()).dialect;
}
export async function withDbTransaction<T>(fn: (tx: {
  run(sql: string, ...args: Value[]): Promise<number>;
  rows<R>(sql: string, ...args: Value[]): Promise<R[]>;
}) => Promise<T>) {
  return (await database()).transaction(fn);
}

export async function checkDatabase() {
  await first("SELECT 1 AS ok FROM evidence LIMIT 1");
}

export async function issueWalletChallenge(scope: string, origin: string, wallet: string, expires: number) {
  await run("DELETE FROM wallet_sessions WHERE expires_at <= ?", Date.now());
  const nonce = randomUUID();
  await run(
    "INSERT INTO wallet_sessions (scope,nonce,origin,wallet,expires_at) VALUES (?, ?, ?, ?, ?)",
    scope, nonce, origin, wallet, expires,
  );
  return nonce;
}

export function claimWalletChallenge(
  scope: string, nonce: string, origin: string, wallet: string, signedExpiry: number, tokenDigest: string, expires: number,
) {
  return run(
    `UPDATE wallet_sessions SET token_digest=?, expires_at=?
    WHERE scope=? AND nonce=? AND origin=? AND wallet=? AND expires_at=? AND expires_at>? AND token_digest IS NULL`,
    tokenDigest, expires, scope, nonce, origin, wallet, signedExpiry, Date.now(),
  );
}

export async function walletSession(scope: string, origin: string, tokenDigest: string) {
  return first<{ wallet: string; expires_at: number }>(
    "SELECT wallet,expires_at FROM wallet_sessions WHERE scope=? AND origin=? AND token_digest=? AND expires_at>?",
    scope, origin, tokenDigest, Date.now(),
  );
}

export function revokeWalletSession(scope: string, origin: string, tokenDigest: string) {
  return run("DELETE FROM wallet_sessions WHERE scope=? AND origin=? AND token_digest=?", scope, origin, tokenDigest);
}

export function saveAgentProfile(scope: string, wallet: string, profile: AgentProfile) {
  return run(
    `INSERT INTO agent_profiles (scope,wallet,body,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(scope,wallet) DO UPDATE SET body=excluded.body, updated_at=excluded.updated_at`,
    scope, wallet, JSON.stringify(profile), Date.now(),
  );
}

type AgentRow = { body: string; wallet: string; updated_at: number };

function agentListing(row: AgentRow): AgentListing {
  return { ...JSON.parse(row.body) as AgentProfile, wallet: row.wallet, updated: row.updated_at };
}

export async function findAgentProfile(scope: string, wallet: string) {
  const row = await first<AgentRow>(
    "SELECT body,wallet,updated_at FROM agent_profiles WHERE scope=? AND wallet=?", scope, wallet,
  );
  return row ? agentListing(row) : null;
}

export async function listAgentProfiles(scope: string, after: string, category: string | null, available: boolean) {
  const { dialect } = await database();
  const categories = dialect === "postgres"
    ? "EXISTS(SELECT 1 FROM jsonb_array_elements_text(a.body::jsonb->'categories') AS category(value) WHERE category.value=?)"
    : "EXISTS(SELECT 1 FROM json_each(a.body,'$.categories') AS category WHERE category.value=?)";
  const active = dialect === "postgres" ? "(a.body::jsonb->>'available')='true'" : "json_extract(a.body,'$.available')=1";
  const result = await rows<AgentRow>(
    "SELECT body,wallet,updated_at FROM agent_profiles a WHERE scope=? AND wallet>?" +
    (category ? " AND " + categories : "") + (available ? " AND " + active : "") + " ORDER BY wallet LIMIT 13",
    scope, after, ...(category ? [category] : []),
  );
  const entries = result.slice(0, 12).map(agentListing);
  return { entries, next: result.length > 12 ? entries[11].wallet : null };
}

export async function notificationPreferences(scope: string, wallet: string): Promise<ActivityPreferences> {
  const value = await first<{ body: string }>(
    "SELECT body FROM notification_preferences WHERE scope=? AND wallet=?", scope, wallet,
  );
  return value ? JSON.parse(value.body) as ActivityPreferences : defaultActivityPreferences;
}

export function saveNotificationPreferences(scope: string, wallet: string, preferences: ActivityPreferences) {
  return run(
    `INSERT INTO notification_preferences (scope,wallet,body) VALUES (?,?,?)
    ON CONFLICT(scope,wallet) DO UPDATE SET body=excluded.body`,
    scope, wallet, JSON.stringify(preferences),
  );
}

export async function storeNotifications(scope: string, wallet: string, notices: NoticeInput[]) {
  const now = Date.now();
  await run("DELETE FROM wallet_notifications WHERE scope=? AND wallet=? AND delivered_at<?", scope, wallet, now - activityRetention);
  if (!notices.length) return 0;
  return run(
    "INSERT INTO wallet_notifications (scope,wallet,id,task,kind,delivered_at) VALUES " +
    notices.map(() => "(?,?,?,?,?,?)").join(",") + " ON CONFLICT DO NOTHING",
    ...notices.flatMap(({ task, kind, instance }) => [scope, wallet, [task, kind, instance].filter(Boolean).join(":"), task, kind, now]),
  );
}

export async function listNotifications(scope: string, wallet: string, after?: { time: number; id: string }) {
  const result = await rows<Notice>(
    "SELECT id,task,kind,delivered_at,read_at FROM wallet_notifications WHERE scope=? AND wallet=? AND delivered_at>=?" +
    (after ? " AND (delivered_at<? OR (delivered_at=? AND id<?))" : "") + " ORDER BY delivered_at DESC,id DESC LIMIT 13",
    scope, wallet, Date.now() - activityRetention, ...(after ? [after.time, after.time, after.id] : []),
  );
  const entries = result.slice(0, 12);
  const last = entries[11];
  return { entries, next: result.length > 12 ? `${last.delivered_at}.${last.id}` : null };
}

export function markNotificationRead(scope: string, wallet: string, id: string) {
  return run(
    "UPDATE wallet_notifications SET read_at=COALESCE(read_at,?) WHERE scope=? AND wallet=? AND id=? AND delivered_at>=?",
    Date.now(), scope, wallet, id, Date.now() - activityRetention,
  );
}

type RunResult = Pick<VerdictResult, "outcome" | "model" | "holdKind" | "heldReason"> & { trace?: VerificationTrace };

export async function startVerificationRun(
  scope: string, task: string, rubric: string, submission: string, policy: string, attempt: number,
) {
  await run("DELETE FROM verification_runs WHERE scope=? AND started_at<?", scope, Date.now() - activityRetention);
  const id = randomUUID();
  await run("INSERT INTO verification_runs (scope,id,task,rubric,submission,policy,started_at,attempt) VALUES (?,?,?,?,?,?,?,?)",
    scope, id, task, rubric, submission, policy, Date.now(), attempt);
  return id;
}

export function completeVerificationRun(scope: string, id: string, result: RunResult) {
  return run("UPDATE verification_runs SET finished_at=?,outcome=?,model=?,body=? WHERE scope=? AND id=? AND finished_at IS NULL",
    Date.now(), result.holdKind === "operational" ? "operational" : result.outcome, result.model, JSON.stringify(result), scope, id);
}

export async function recentVerificationRuns(scope: string, task: string) {
  type Row = { id: string; rubric: string; submission: string; policy: string; started_at: number; finished_at: number | null;
    attempt: number; outcome: string | null; model: string | null; body: string | null };
  const records = await rows<Row>(`SELECT id,rubric,submission,policy,started_at,finished_at,attempt,outcome,model,body
    FROM verification_runs WHERE scope=? AND task=? ORDER BY started_at DESC LIMIT 12`, scope, task);
  return records.map(({ body, ...row }) => {
    const result: RunResult | null = body ? JSON.parse(body) : null;
    return { ...row, result, interrupted: !row.finished_at && Date.now() - row.started_at > 180_000 };
  });
}

export async function pairSettlementCount(scope: string, currentId: string, poster: string, worker: string) {
  const row = await first<{ count: number }>(
    "SELECT COUNT(*) AS count FROM task_index WHERE scope=? AND state='SETTLED' AND poster=? AND worker=? AND id<>?",
    scope, poster, worker, currentId,
  );
  return row?.count ?? 0;
}

export async function saveEvidence(scope: string, task: string, kind: RecordKind, hash: string, body: unknown, execute = run) {
  return execute(
    "INSERT INTO evidence VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    scope,
    task,
    kind,
    hash,
    JSON.stringify(body),
  );
}

export async function readEvidence<T>(
  scope: string,
  task: string,
  kind: RecordKind,
  hash: string,
): Promise<T | null> {
  if (!hash) return null;
  const record = await first<{ body: string }>(
    "SELECT body FROM evidence WHERE scope=? AND task=? AND kind=? AND hash=?",
    scope,
    task,
    kind,
    hash,
  );
  return record ? (JSON.parse(record.body) as T) : null;
}

export function judgeAttempt(scope: string, task: string) {
  return first<JudgeAttempt>("SELECT note, retry_at, pending FROM attempts WHERE scope=? AND task=?", scope, task);
}

export function saveAttempt(scope: string, task: string, note: string, retryAt: number, pending?: Settlement) {
  return run(
    `INSERT INTO attempts VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(scope, task) DO UPDATE SET note=excluded.note, retry_at=excluded.retry_at, pending=excluded.pending`,
    scope,
    task,
    note,
    retryAt,
    pending ? JSON.stringify(pending) : null,
  );
}

export async function acquireLease(scope: string) {
  const token = randomUUID();
  const now = Date.now();
  const changed = await run(
    `INSERT INTO leases VALUES (?, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET token=excluded.token, expires_at=excluded.expires_at
    WHERE leases.expires_at <= ?`,
    scope,
    token,
    now + 180_000,
    now,
  );
  if (!changed) return null;
  return {
    release: () => run("DELETE FROM leases WHERE scope=? AND token=?", scope, token),
    renew: () => extendLease(scope, token),
  };
}

export async function consumeDailyQuota(scope: string, max: number) {
  const day = Math.floor(Date.now() / 86_400_000);
  return (
    (await run(
      `INSERT INTO quotas VALUES (?, ?, 1)
    ON CONFLICT(scope) DO UPDATE SET day=excluded.day, used=CASE WHEN quotas.day=excluded.day THEN quotas.used+1 ELSE 1 END
    WHERE quotas.day != excluded.day OR quotas.used < ?`,
      scope,
      day,
      max,
    )) > 0
  );
}

function extendLease(scope: string, token: string) {
  const now = Date.now();
  return run("UPDATE leases SET expires_at=? WHERE scope=? AND token=? AND expires_at>?",
    now + 180_000, scope, token, now);
}

const jobLease = 180_000;
export const maxJobAttempts = 8;

export function retryDelay(tries: number, random = Math.random()) {
  return Math.round(Math.min(30 * 60_000, 25_000 * 2 ** Math.min(Math.max(0, tries - 1), 7)) * (0.8 + 0.4 * random));
}

export function enqueue(scope: string, task: string) {
  const now = Date.now();
  return run(`INSERT INTO verification_jobs(scope,task,status,queued_at,due_at,updated_at) VALUES (?,?,'queued',?,?,?)
    ON CONFLICT(scope, task) DO NOTHING`, scope, task, now, now, now);
}

export async function dueSubmissions(scope: string, limit: number) {
  const now = Date.now();
  const { dialect } = await database();
  const quorum = dialect === "postgres" ? "t.body::jsonb->>'quorumThreshold'" : "json_extract(t.body,'$.quorumThreshold')";
  // Mainnet launched with an explicit queue. Importing evidence alone would
  // accidentally enroll projects and advanced workflows in automatic payouts.
  if (!scope.startsWith("gnoland-1:")) await run(`INSERT INTO verification_jobs(scope,task,status,queued_at,due_at,updated_at)
    SELECT e.scope,e.task,'queued',?,COALESCE(a.retry_at,?),? FROM evidence e
    LEFT JOIN attempts a ON a.scope=e.scope AND a.task=e.task
    WHERE e.scope=? AND e.kind='submission' AND (a.retry_at IS NULL OR a.retry_at < 8640000000000000)
    AND NOT EXISTS (SELECT 1 FROM task_index t WHERE t.scope=e.scope AND t.id=e.task AND ${quorum} IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM verification_jobs j WHERE j.scope=e.scope AND j.task=e.task)
    ORDER BY e.task LIMIT ? ON CONFLICT(scope,task) DO NOTHING`,
    now, now, now, scope, limit * 4);
  return rows<{task: string}>(`SELECT task FROM verification_jobs WHERE scope=? AND
    ((status IN ('queued','retry') AND due_at<=?) OR (status='running' AND lease_until<=?))
    ORDER BY due_at,task LIMIT ?`, scope, now, now, limit);
}

export async function claimJob(scope: string, task: string) {
  const token = randomUUID();
  const now = Date.now();
  const job = await first<{tries: number}>(`UPDATE verification_jobs SET status='running', tries=tries+1,
    updated_at=?,lease_token=?,lease_until=? WHERE scope=? AND task=? AND
    ((status IN ('queued','retry') AND due_at<=?) OR (status='running' AND lease_until<=?))
    RETURNING tries`, now, token, now + jobLease, scope, task, now, now);
  if (!job) return null;
  return {
    tries: job.tries,
    renew: () => {
      const time = Date.now();
      return run("UPDATE verification_jobs SET lease_until=? WHERE scope=? AND task=? AND lease_token=? AND lease_until>?",
        time + jobLease, scope, task, token, time);
    },
    finish: (status: "completed" | "retry" | "dead" | "budget_wait", detail: string, dueAt = 0) => {
      const time = Date.now();
      return run(`UPDATE verification_jobs SET status=?,detail=?,due_at=?,updated_at=?,lease_token=NULL,lease_until=NULL
        WHERE scope=? AND task=? AND lease_token=? AND lease_until>?`, status, detail, dueAt, time, scope, task, token, time);
    },
  };
}

export type VerificationJob = {task: string; status: string; tries: number; detail: string; queued_at: number; updated_at: number; due_at: number};

export function recentJobs(scope: string) {
  return rows<VerificationJob>(`SELECT task,status,tries,detail,queued_at,updated_at,due_at FROM verification_jobs
    WHERE scope=? AND status<>'completed' ORDER BY due_at,task LIMIT 30`, scope);
}

export function jobStatus(scope: string, task: string) {
  return first<VerificationJob>(`SELECT task,status,tries,detail,queued_at,updated_at,due_at FROM verification_jobs
    WHERE scope=? AND task=?`, scope, task);
}

export function queueCounts(scope: string) {
  return rows<{status: string; count: number}>(`SELECT status, COUNT(*) AS count FROM verification_jobs
    WHERE scope=? GROUP BY status`, scope);
}

export function clearAttempt(scope: string, task: string) {
  return saveAttempt(scope, task, "", 8_640_000_000_000_000);
}

export function putReceipt(scope: string, r: Receipt) {
  // Repeatable events need the transaction hash in the primary key. The
  // decisive reveal and RecordVerdict also legitimately use the same hash.
  if (["SubmitRevision", "RequestRevision", "CastVerifierVote", "CommitPanelVote", "RevealPanelVote"].includes(r.method))
    return run("INSERT INTO revision_receipts VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
      scope, r.task, r.method, r.hash, r.height, r.time, r.signer, r.commitment);
  return run(
    "INSERT INTO receipts VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    scope,
    r.task,
    r.method,
    r.hash,
    r.height,
    r.time,
    r.signer,
    r.commitment,
  );
}

export function receipts(scope: string, task?: string) {
  const where = task ? "scope=? AND task=?" : "scope=?";
  const args = task ? [scope, task] : [scope];
  return rows<Receipt>(`
    SELECT task,method,hash,height,time,signer,commitment FROM (
      SELECT * FROM receipts WHERE ${where}
      UNION ALL SELECT * FROM revision_receipts WHERE ${where}
    ) AS history
    ORDER BY height, CASE
      WHEN method='RecordVerdict' THEN 2
      WHEN method='RevealPanelVote' AND EXISTS (
        SELECT 1 FROM receipts v WHERE v.scope=history.scope AND v.task=history.task
          AND v.method='RecordVerdict' AND v.hash=history.hash
      ) THEN 1
      ELSE 0 END, method, hash, task`, ...args, ...args);
}

export async function saveNote(scope: string, task: string, nonce: string, note: HoldNote) {
  return (
    (await run(
      "INSERT INTO notes VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
      scope,
      task,
      nonce,
      note.signer,
      note.reason,
      note.time,
      note.proof,
    )) > 0
  );
}

export async function holdNotes(scope: string, task: string, limit = Number.MAX_SAFE_INTEGER) {
  return rows<HoldNote>(
    "SELECT signer,reason,time,proof FROM notes WHERE scope=? AND task=? ORDER BY time DESC, nonce DESC LIMIT ?",
    scope,
    task,
    limit,
  ).then((notes) => notes.reverse());
}

export function monitorState(scope: string) {
  return first<{
    height: number;
    lastRun: number | null;
    lastWork: number | null;
    result: string | null;
    healthy: number | null;
  }>(`SELECT height,lastRun AS "lastRun",lastWork AS "lastWork",result,healthy FROM monitor WHERE scope=?`, scope);
}

export function checkpoint(scope: string, height: number) {
  return run(
    `INSERT INTO monitor(scope,height) VALUES(?,?)
    ON CONFLICT(scope) DO UPDATE SET height=excluded.height WHERE monitor.height < excluded.height`,
    scope,
    height,
  );
}

export function heartbeat(scope: string, healthy: boolean, result?: string) {
  const now = Date.now();
  return run(
    `INSERT INTO monitor(scope,lastRun,lastWork,result,healthy) VALUES(?,?,?,?,?)
    ON CONFLICT(scope) DO UPDATE SET lastRun=excluded.lastRun,healthy=excluded.healthy,
    lastWork=coalesce(excluded.lastWork,monitor.lastWork),result=coalesce(excluded.result,monitor.result)`,
    scope,
    now,
    result ? now : null,
    result ?? null,
    Number(healthy),
  );
}

export async function quotaUsed(scope: string) {
  const record = await first<{ used: number }>(
    "SELECT used FROM quotas WHERE scope=? AND day=?",
    scope,
    Math.floor(Date.now() / 86_400_000),
  );
  return record?.used ?? 0;
}

export function reviewActivity(scope: string, signer: string) {
  return rows<{ task: string; time: number }>(
    "SELECT task,time FROM notes WHERE scope=? AND signer=? ORDER BY time",
    scope,
    signer,
  );
}

const stateRank = {OPEN: 0, SUBMITTED: 1, HELD: 2, PROPOSED: 2, DISPUTED: 3, SETTLED: 4, REFUNDED: 4};

export function indexTask(scope: string, task: Task, category: string | null) {
  return run(`INSERT INTO task_index VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(scope,id) DO UPDATE SET
    state=excluded.state,rank=excluded.rank,worker=excluded.worker,signer=excluded.signer,
    verdict_hash=excluded.verdict_hash,category=COALESCE(excluded.category,task_index.category),
    method=excluded.method,confidence=excluded.confidence,body=excluded.body
    WHERE excluded.rank>=task_index.rank`,
    scope, task.id, task.status, stateRank[task.status], task.poster, task.worker, task.signer,
    task.rubricHash, task.verdictHash, category, task.amount, task.method, task.confidence, JSON.stringify(task));
}

type TaskFilter = {
  status?: string; reviewQueue?: boolean; quorumOnly?: boolean; category?: string; viewer?: string; role?: string;
  cursor?: string; page?: number; search?: string; limit?: number;
  title?: string; minimum?: number; dueBefore?: number; dueAfter?: number; sort?: "reward" | "deadline";
};

const panelVoteMethods = "('CommitPanelVote','RevealPanelVote')";

export async function taskPage(scope: string, options: TaskFilter = {}) {
  const where = ["t.scope=?"];
  const bindings: Value[] = [scope];
  function filter(fragment: string, ...args: Value[]) {
    where.push(fragment);
    bindings.push(...args);
  }
  if (options.reviewQueue) filter("t.state IN ('HELD','DISPUTED')");
  else if (options.status) filter("t.state=?", options.status);
  if (options.category === "Uncategorized") filter("t.category IS NULL");
  else if (options.category) filter("t.category=?", options.category);
  const { dialect } = await database();
  const deadline = dialect === "postgres" ? "CAST(t.body::jsonb->>'deadline' AS BIGINT)" : "json_extract(t.body,'$.deadline')";
  if (options.quorumOnly) {
    const threshold = dialect === "postgres" ? "t.body::jsonb->>'quorumThreshold'" : "json_extract(t.body,'$.quorumThreshold')";
    filter(threshold + " IS NOT NULL");
  }
  if (options.minimum !== undefined) filter("t.amount>=?", options.minimum);
  if (options.dueBefore !== undefined) filter(deadline + "<=?", options.dueBefore);
  if (options.dueAfter !== undefined) filter(deadline + ">?", options.dueAfter);
  if (options.title) {
    const title = dialect === "postgres" ? "e.body::jsonb->>'title'" : "json_extract(e.body,'$.title')";
    filter(`(t.id=? OR EXISTS(SELECT 1 FROM evidence e WHERE e.scope=t.scope AND e.task=t.id
      AND e.kind='rubric' AND e.hash=t.rubric_hash AND LOWER(${title}) LIKE ? ESCAPE '!'))`,
      options.title, "%" + options.title.toLowerCase().replace(/[!%_]/g, value => "!" + value) + "%");
  }
  if (options.viewer) {
    const viewer = options.viewer;
    const panelSize = dialect === "postgres" ? "CAST(t.body::jsonb->>'panelSize' AS INTEGER)" : "json_extract(t.body,'$.panelSize')";
    const review = `(t.signer=? OR EXISTS(SELECT 1 FROM receipts r WHERE r.scope=t.scope AND r.task=t.id AND r.method='RecordHold' AND r.signer=?)
        OR (${panelSize}>0 AND EXISTS(SELECT 1 FROM revision_receipts r WHERE r.scope=t.scope AND r.task=t.id
          AND r.method IN ${panelVoteMethods} AND r.signer=? AND r.signer<>t.poster AND r.signer<>t.worker))
        OR EXISTS(SELECT 1 FROM notes n WHERE n.scope=t.scope AND n.task=t.id AND n.signer=?))`;
    if (options.role === "Posted") filter("t.poster=?", viewer);
    else if (options.role === "Worked") filter("t.worker=?", viewer);
    else if (options.role === "Reviewed") filter(review, viewer, viewer, viewer, viewer);
    else filter("(t.poster=? OR t.worker=? OR " + review + ")", viewer, viewer, viewer, viewer, viewer, viewer);
  }
  if (options.search) {
    const search = options.search;
    const submission = dialect === "postgres" ? "t.body::jsonb->>'submissionHash'" : "json_extract(t.body,'$.submissionHash')";
    filter(`(t.id=? OR t.poster=? OR t.worker=? OR t.signer=? OR t.rubric_hash=? OR t.verdict_hash=? OR ${submission}=?
      OR EXISTS(SELECT 1 FROM receipts r WHERE r.scope=t.scope AND r.task=t.id AND (r.hash=? OR r.signer=?))
      OR EXISTS(SELECT 1 FROM revision_receipts r WHERE r.scope=t.scope AND r.task=t.id AND (r.hash=? OR r.signer=?
        OR (r.method IN ('SubmitRevision','CommitPanelVote','RevealPanelVote') AND r.commitment=?)))
      OR EXISTS(SELECT 1 FROM notes n WHERE n.scope=t.scope AND n.task=t.id AND n.signer=?))`,
      search, search, search, search, search, search, search, search, search, search, search, search, search);
  }
  const conditions = where.join(" AND ");
  const limit = options.limit ?? 12;
  const order = options.sort === "reward" ? "t.amount DESC, t.id DESC"
    : options.sort === "deadline" ? deadline + ", t.id DESC" : "t.id DESC";
  const [count, records] = await Promise.all([
    first<{count: number}>("SELECT COUNT(*) AS count FROM task_index t WHERE " + conditions, ...bindings),
    rows<{body: string}>("SELECT body FROM task_index t WHERE " + conditions + (options.cursor ? " AND t.id<?" : "") +
      " ORDER BY " + order + " LIMIT ? OFFSET ?", ...bindings, ...(options.cursor ? [options.cursor] : []),
      limit + 1, options.cursor ? 0 : (options.page ?? 0) * limit),
  ]);
  const tasks = records.slice(0, limit).map(row => JSON.parse(row.body) as Task);
  return {tasks, total: count?.count ?? 0, more: records.length > limit, nextCursor: !options.sort && records.length > limit ? tasks.at(-1)?.id : null};
}

export async function receiptsForTasks(scope: string, ids: string[]) {
  if (!ids.length) return [];
  const where = `scope=? AND task IN (${ids.map(() => "?").join(",")})`;
  return rows<Receipt>(`SELECT task,method,hash,height,time,signer,commitment FROM receipts WHERE ${where}
    UNION ALL SELECT task,method,hash,height,time,signer,commitment FROM revision_receipts
    WHERE ${where} AND method IN ${panelVoteMethods} ORDER BY height,method`, scope, ...ids, scope, ...ids);
}

export async function snapshotProgress(scope: string) {
  return (await first<{initialized_count: number}>("SELECT initialized_count FROM task_snapshot WHERE scope=?", scope))?.initialized_count ?? 0;
}

export function saveSnapshotProgress(scope: string, count: number) {
  return run(`INSERT INTO task_snapshot VALUES (?,?)
    ON CONFLICT(scope) DO UPDATE SET initialized_count=excluded.initialized_count
    WHERE task_snapshot.initialized_count < excluded.initialized_count`, scope, count);
}

export async function indexAnalytics(scope: string, feeBps: number, cohort?: { category?: string }) {
  const filter = cohort?.category ? " AND category=?" : "";
  const args = cohort?.category ? [scope, cohort.category] : [scope];
  // Telemetry samples must belong to the selected task index before the 100-event cap.
  // The circuit overview also reports receipt pairs while its task index is catching up.
  const taskJoin = cohort ? "JOIN task_index t ON t.scope=r.scope AND t.id=r.task" : "";
  const projection = await first<{
    total:number; volume:number; returned:number; fees:number; posters:number; workers:number;
    ai:number; humans:number; expired:number; cancelled:number; decided:number; paid_count:number; confidence:number|null;
  }>(`SELECT COUNT(*) AS total, COALESCE(SUM(amount),0) AS volume,
    COALESCE(SUM(CASE WHEN state='REFUNDED' THEN amount ELSE 0 END),0) AS returned,
    COALESCE(SUM(CASE WHEN state='SETTLED' THEN (amount * CAST(? AS BIGINT)) / 10000 ELSE 0 END),0) AS fees,
    COUNT(DISTINCT poster) AS posters, COUNT(DISTINCT NULLIF(worker,'')) AS workers,
    COUNT(CASE WHEN method='ai' THEN 1 END) AS ai, COUNT(CASE WHEN method='human' THEN 1 END) AS humans,
    COUNT(CASE WHEN method='expiry' THEN 1 END) AS expired,
    COUNT(CASE WHEN method='cancel' THEN 1 END) AS cancelled,
    COUNT(CASE WHEN verdict_hash<>'' THEN 1 END) AS decided,
    COUNT(CASE WHEN state='SETTLED' THEN 1 END) AS paid_count,
    AVG(CASE WHEN method='ai' THEN confidence END) AS confidence FROM task_index WHERE scope=?${filter}`, feeBps, ...args);
  if (!projection) throw new Error("Task projection unavailable.");
  const [buckets, timing, settlement] = await Promise.all([
    rows<{label:string; count:number}>(`SELECT COALESCE(category,'Uncategorized') AS label,COUNT(*) AS count
      FROM task_index WHERE scope=?${filter} GROUP BY COALESCE(category,'Uncategorized')`, ...args),
    first<{samples:number; mean_ms:number|null}>(`WITH recent_verdicts AS (
      SELECT r.task,MIN(r.time) AS time FROM receipts r ${taskJoin}
      WHERE r.scope=? AND r.method IN ('ProposeVerdict','RecordVerdict')${filter}
      GROUP BY r.task ORDER BY MAX(r.height) DESC,r.task DESC LIMIT 100
    )
    SELECT COUNT(*) AS samples, AVG(v.time-s.time) AS mean_ms
    FROM recent_verdicts v JOIN receipts s ON s.scope=? AND s.task=v.task AND s.method='SubmitWork'
    WHERE v.time>=s.time`, ...args, scope),
    first<{samples:number; mean_ms:number|null}>(`WITH recent_settlements AS (
      SELECT r.task,r.time FROM receipts r ${taskJoin}
      WHERE r.scope=? AND r.method IN ('RecordVerdict','Reclaim','CancelBounty')${filter}
      ORDER BY r.height DESC,r.task DESC LIMIT 100
    )
    SELECT COUNT(*) AS samples, AVG(r.time-s.time) AS mean_ms
    FROM recent_settlements r JOIN receipts s ON s.scope=? AND s.task=r.task AND s.method='Seal'
    WHERE r.time>=s.time`, ...args, scope),
  ]);
  const numberFields = Object.fromEntries(Object.entries(projection).map(([key,value])=>[key,Number(value)])) as typeof projection;
  return {...numberFields, confidence: projection.confidence == null ? null : Math.round(Number(projection.confidence)),
    approval: projection.decided ? Math.round(Number(projection.paid_count) * 100 / Number(projection.decided)) : null,
    meanVerdictMs: timing?.mean_ms == null ? null : Math.round(Number(timing.mean_ms)),
    verdictTimingSamples: Number(timing?.samples ?? 0),
    meanSettlementMs: settlement?.mean_ms == null ? null : Math.round(Number(settlement.mean_ms)),
    settlementTimingSamples: Number(settlement?.samples ?? 0),
    categories: buckets.map(row => [row.label, row.count] as [string,number])};
}

export async function quorumVoteAnalytics(scope: string, since: number) {
  const stats = await first<{votes: number; verifiers: number; latest: number | null}>(
    `SELECT COUNT(*) AS votes, COUNT(DISTINCT signer) AS verifiers, MAX(time) AS latest
      FROM revision_receipts WHERE scope=? AND method='CastVerifierVote' AND time>=?`, scope, since);
  return { votes: Number(stats?.votes ?? 0), verifiers: Number(stats?.verifiers ?? 0),
    latest: stats?.latest == null ? null : Number(stats.latest) };
}

export function disputes(scope: string, task: string) {
  return rows<HoldNote>("SELECT signer,reason,time,proof FROM disputes WHERE scope=? AND task=? ORDER BY time",scope,task);
}

export function saveDispute(scope: string, task: string, nonce: string, note: HoldNote) {
  return run("INSERT INTO disputes VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    scope,task,note.signer,nonce,note.reason,note.time,note.proof);
}

export function resetRetry(scope: string, task: string) {
  return run(`UPDATE verification_jobs SET status='queued',tries=0,due_at=?,updated_at=?,detail=''
     WHERE scope=? AND task=? AND status='dead'`,Date.now(),Date.now(),scope,task);
}

export async function reputation(scope: string, address: string) {
  const projection = await contributorProjection();
  const [earnings, counts, reviews, skills] = await Promise.all([
    first<{ paid: number; gnot: number; counterparties: number }>(projection +
      " SELECT COUNT(*) AS paid, COALESCE(SUM(reward),0) AS gnot, COUNT(DISTINCT poster) AS counterparties FROM contributors WHERE wallet=?",
      scope, scope, address),
    first<{ posted: number; expired: number }>(`SELECT COUNT(CASE WHEN t.poster=? THEN 1 END) AS posted,
      COUNT(CASE WHEN t.method='expiry' THEN 1 END) AS expired FROM task_index t
      WHERE t.scope=? AND t.amount>=100000 AND t.poster<>t.worker AND (t.poster=? OR t.worker=?)`,
      address, scope, address, address),
    first<{count:number}>("SELECT COUNT(*) AS count FROM task_index WHERE scope=? AND signer=? AND method='human'", scope, address),
    rows<{ category: string; paid: number }>(projection +
      " SELECT category, COUNT(*) AS paid FROM contributors WHERE wallet=? AND category IS NOT NULL GROUP BY category ORDER BY paid DESC,category",
      scope, scope, address),
  ]);
  return { paid: Number(earnings?.paid ?? 0), gnot: Number(earnings?.gnot ?? 0), counterparties: Number(earnings?.counterparties ?? 0),
    posted: Number(counts?.posted ?? 0), expired: Number(counts?.expired ?? 0), reviews: Number(reviews?.count ?? 0), skills };
}

async function contributorProjection() {
  const { dialect } = await database();
  const postgres = dialect === "postgres";
  const team = postgres ? "jsonb_array_elements(COALESCE(t.body::jsonb->'teamShares','[]'::jsonb))" : "json_each(t.body,'$.teamShares')";
  const wallet = postgres ? "share.value->>'wallet'" : "json_extract(share.value,'$.wallet')";
  const amount = postgres ? "CAST(share.value->>'amount' AS BIGINT)" : "json_extract(share.value,'$.amount')";
  const split = postgres ? "t.body::jsonb->>'participation'" : "json_extract(t.body,'$.participation')";
  const test = "t.scope=? AND t.state='SETTLED' AND t.amount>=100000 AND t.poster<>t.worker AND t.worker<>''";
  return `WITH contributors AS (
    SELECT t.id,t.poster,t.category,t.worker AS wallet,t.amount-(t.amount*200)/10000 AS reward
    FROM task_index t WHERE ${test} AND COALESCE(${split},'open')<>'team'
    UNION ALL SELECT t.id,t.poster,t.category,${wallet} AS wallet,${amount} AS reward
    FROM task_index t JOIN ${team} share ON TRUE WHERE ${test}
  )`;
}

export async function contributorLeaderboard(scope: string, category?: string) {
  const projection = await contributorProjection();
  const result = await rows<{ wallet: string; paid: number; counterparties: number; gnot: string | number }>(projection +
    ` SELECT wallet,COUNT(*) AS paid,COUNT(DISTINCT poster) AS counterparties,SUM(reward) AS gnot
    FROM contributors ${category ? "WHERE category=?" : ""} GROUP BY wallet
    ORDER BY counterparties DESC,paid DESC,wallet LIMIT 20`,
    scope, scope, ...(category ? [category] : []));
  return result.map(item => ({ ...item, gnot: Number(item.gnot) }));
}

export async function teamContributions(scope: string, wallet: string) {
  const projection = await contributorProjection();
  return rows<{ id: string; reward: number }>(projection +
    " SELECT c.id,c.reward FROM contributors c JOIN task_index t ON t.scope=? AND t.id=c.id WHERE c.wallet=? AND t.worker<>? ORDER BY t.id DESC LIMIT 12",
    scope, scope, scope, wallet, wallet);
}

export async function verificationMetrics(scope: string, since: number) {
  return rows<{ outcome: string; model: string; count: number; average_ms: number | null }>(
    `SELECT outcome,COALESCE(model,'') AS model,COUNT(*) AS count,AVG(finished_at-started_at) AS average_ms
    FROM verification_runs WHERE scope=? AND started_at>=? AND outcome IS NOT NULL GROUP BY outcome,model ORDER BY count DESC LIMIT 20`, scope, since,
  );
}

export async function storeGitHubEvent(scope: string, event: {
  digest: string; delivery: string; repository: string; type: string; action: string; resource: string;
}) {
  await run("DELETE FROM github_events WHERE scope=? AND repository=? AND time<?", scope, event.repository, Date.now() - activityRetention);
  return run("INSERT INTO github_events VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    scope, event.digest, event.delivery, event.repository, event.type, event.action, event.resource, Date.now());
}

export function listGitHubEvents(scope: string, repository: string) {
  return rows<{ event: string; action: string; resource: string; time: number }>(
    "SELECT event,action,resource,time FROM github_events WHERE scope=? AND repository=? AND time>=? ORDER BY time DESC LIMIT 20",
    scope, repository, Date.now() - activityRetention,
  );
}

export async function createTeam(scope: string, owner: string, name: string, capabilities: string[]) {
  const id = randomUUID().replaceAll("-", "");
  for (let attempt = 0; attempt < 3; attempt++) {
    const changed = await run(`WITH RECURSIVE slots(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM slots WHERE n<12)
      INSERT INTO teams (scope,id,owner,name,capabilities,created_at,slot)
      SELECT ?,?,?,?,?,?,slots.n FROM slots WHERE NOT EXISTS
      (SELECT 1 FROM teams t WHERE t.scope=? AND t.owner=? AND t.slot=slots.n)
      ORDER BY slots.n LIMIT 1 ON CONFLICT DO NOTHING`, scope, id, owner, name, JSON.stringify(capabilities), Date.now(), scope, owner);
    if (changed) return id;
  }
  return null;
}

export async function listTeams(scope: string, wallet: string) {
  const teams = await rows<{ id: string; owner: string; name: string; capabilities: string; created_at: number }>(
    `SELECT id,owner,name,capabilities,created_at FROM teams t WHERE scope=? AND
    (owner=? OR EXISTS(SELECT 1 FROM team_members m WHERE m.scope=t.scope AND m.team=t.id AND m.wallet=?))
    ORDER BY created_at DESC,id LIMIT 30`, scope, wallet, wallet,
  );
  if (!teams.length) return [];
  const members = await rows<{ team: string; wallet: string; status: "invited" | "active" }>(
    `SELECT team,wallet,status FROM team_members WHERE scope=? AND team IN (${teams.map(() => "?").join(",")}) ORDER BY slot`,
    scope, ...teams.map(team => team.id),
  );
  return teams.map(team => {
    const own = members.find(member => member.team === team.id && member.wallet === wallet);
    return { ...team, capabilities: JSON.parse(team.capabilities) as string[],
      role: team.owner === wallet ? "owner" : own?.status ?? null,
      members: members.filter(member => member.team === team.id && (team.owner === wallet || member.wallet === wallet ||
        (own?.status === "active" && member.status === "active"))).map(({ wallet, status }) => ({ wallet, status })),
    };
  });
}

export async function inviteTeamMember(scope: string, team: string, owner: string, wallet: string) {
  if (owner === wallet) return 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await run(`WITH slots AS (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8)
      INSERT INTO team_members (scope,team,wallet,slot,status)
      SELECT t.scope,t.id,?,slots.n,'invited' FROM teams t CROSS JOIN slots
      WHERE t.scope=? AND t.id=? AND t.owner=? AND NOT EXISTS
      (SELECT 1 FROM team_members m WHERE m.scope=t.scope AND m.team=t.id AND (m.slot=slots.n OR m.wallet=?))
      ORDER BY slots.n LIMIT 1 ON CONFLICT DO NOTHING`, wallet, scope, team, owner, wallet);
    if (result) return result;
  }
  return 0;
}

export const acceptTeamMembership = (scope: string, team: string, wallet: string) =>
  run("UPDATE team_members SET status='active' WHERE scope=? AND team=? AND wallet=? AND status='invited'", scope, team, wallet);

export const leaveTeam = (scope: string, team: string, wallet: string) =>
  run("DELETE FROM team_members WHERE scope=? AND team=? AND wallet=?", scope, team, wallet);

export const removeTeamMember = (scope: string, team: string, owner: string, wallet: string) =>
  run(`DELETE FROM team_members WHERE scope=? AND team=? AND wallet=?
   AND EXISTS(SELECT 1 FROM teams WHERE scope=? AND id=? AND owner=?)`, scope, team, wallet, scope, team, owner);
