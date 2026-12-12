import type { HoldNote, Receipt } from "../circuit";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Pool, types } from "pg";
import { randomUUID } from "node:crypto";

type RecordKind = "rubric" | "submission" | "verdict" | "hold";
type JudgeAttempt = { note: string; retry_at: number; pending: string | null };
export type Settlement = {
  method: "RecordHold" | "RecordVerdict";
  args: string[];
  hash: string;
};

type Value = string | number | null;

interface Database {
  run(sql: string, ...args: Value[]): Promise<number>;
  rows<T>(sql: string, ...args: Value[]): Promise<T[]>;
}

const schema = `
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
    CREATE TABLE IF NOT EXISTS monitor (
      scope TEXT PRIMARY KEY, height INTEGER NOT NULL DEFAULT 0,
      lastRun INTEGER, lastWork INTEGER, result TEXT, healthy INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS quotas (
      scope TEXT PRIMARY KEY, day INTEGER NOT NULL, used INTEGER NOT NULL
    ) STRICT;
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
    const migration = schema.replaceAll("INTEGER", "BIGINT").replaceAll(" STRICT", "");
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
      async run(sql, ...args) {
        return (await pool.query(prepare(sql), args)).rowCount ?? 0;
      },
      async rows<T>(sql: string, ...args: Value[]) {
        return (await pool.query(prepare(sql), args)).rows as T[];
      },
    };
  }

  if (process.env.VERCEL === "1") throw new Error("Configure a durable Postgres database for Vercel.");
  const file = resolve(/* turbopackIgnore: true */ process.env.RUBRIC_DB_PATH || "data/rubric.sqlite");
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; ${schema}`);
  return {
    async run(sql, ...args) {
      return Number(db.prepare(sql).run(...args).changes);
    },
    async rows<T>(sql: string, ...args: Value[]) {
      return db.prepare(sql).all(...args) as T[];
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

export async function checkDatabase() {
  await first("SELECT 1 AS ok FROM evidence LIMIT 1");
}

export async function saveEvidence(scope: string, task: string, kind: RecordKind, hash: string, body: unknown) {
  return run(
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
  return changed
    ? async () => {
        await run("DELETE FROM leases WHERE scope=? AND token=?", scope, token);
      }
    : null;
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

export function dueSubmissions(scope: string, limit: number) {
  return rows<{ task: string }>(
    `SELECT evidence.task FROM evidence
    LEFT JOIN attempts ON evidence.scope=attempts.scope AND evidence.task=attempts.task
    WHERE evidence.scope=? AND evidence.kind='submission' AND (attempts.retry_at IS NULL OR attempts.retry_at<=?)
    ORDER BY COALESCE(attempts.retry_at, 0), evidence.task LIMIT ?`,
    scope,
    Date.now(),
    limit,
  );
}

export function clearAttempt(scope: string, task: string) {
  return saveAttempt(scope, task, "", 8_640_000_000_000_000);
}

export function putReceipt(scope: string, r: Receipt) {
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
  if (task)
    return rows<Receipt>(
      `SELECT task,method,hash,height,time,signer,commitment FROM receipts
    WHERE scope=? AND task=? ORDER BY height,method`,
      scope,
      task,
    );
  return rows<Receipt>(
    `SELECT task,method,hash,height,time,signer,commitment FROM receipts
    WHERE scope=? ORDER BY height,method`,
    scope,
  );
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

export function holdNotes(scope: string, task: string) {
  return rows<HoldNote>(
    "SELECT signer,reason,time,proof FROM notes WHERE scope=? AND task=? ORDER BY time",
    scope,
    task,
  );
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
