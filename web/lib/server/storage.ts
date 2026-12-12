import type { HoldNote, Receipt } from "../circuit";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";

type RecordKind = "rubric" | "submission" | "verdict" | "hold";
type JudgeAttempt = { note: string; retry_at: number; pending: string | null };
export type Settlement = {
  method: "RecordHold" | "RecordVerdict";
  args: string[];
  hash: string;
};

let instance: DatabaseSync | undefined;

export function database() {
  if (instance) return instance;
  const file = resolve(/* turbopackIgnore: true */ process.env.RUBRIC_DB_PATH || "data/rubric.sqlite");
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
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
  `);
  instance = db;
  return db;
}

export function saveEvidence(scope: string, task: string, kind: RecordKind, hash: string, body: unknown) {
  database()
    .prepare("INSERT OR IGNORE INTO evidence VALUES (?, ?, ?, ?, ?)")
    .run(scope, task, kind, hash, JSON.stringify(body));
}

export function readEvidence<T>(scope: string, task: string, kind: RecordKind, hash: string): T | null {
  if (!hash) return null;
  const row = database()
    .prepare("SELECT body FROM evidence WHERE scope=? AND task=? AND kind=? AND hash=?")
    .get(scope, task, kind, hash) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as T) : null;
}

export function judgeAttempt(scope: string, task: string) {
  return database()
    .prepare("SELECT note, retry_at, pending FROM attempts WHERE scope=? AND task=?")
    .get(scope, task) as JudgeAttempt | undefined;
}

export function saveAttempt(scope: string, task: string, note: string, retryAt: number, pending?: Settlement) {
  database()
    .prepare(
      `
    INSERT INTO attempts VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(scope, task) DO UPDATE SET note=excluded.note, retry_at=excluded.retry_at, pending=excluded.pending
  `,
    )
    .run(scope, task, note, retryAt, pending ? JSON.stringify(pending) : null);
}

export function acquireLease(scope: string) {
  const token = randomUUID();
  const now = Date.now();
  const db = database();
  const result = db
    .prepare(
      `
    INSERT INTO leases VALUES (?, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET token=excluded.token, expires_at=excluded.expires_at
    WHERE leases.expires_at <= ?
  `,
    )
    .run(scope, token, now + 180_000, now);
  return result.changes
    ? () => {
        db.prepare("DELETE FROM leases WHERE scope=? AND token=?").run(scope, token);
      }
    : null;
}

export function consumeDailyQuota(scope: string, max: number) {
  const day = Math.floor(Date.now() / 86_400_000);
  return (
    database()
      .prepare(
        `
    INSERT INTO quotas VALUES (?, ?, 1)
    ON CONFLICT(scope) DO UPDATE SET day=excluded.day, used=CASE WHEN quotas.day=excluded.day THEN quotas.used+1 ELSE 1 END
    WHERE quotas.day != excluded.day OR quotas.used < ?
  `,
      )
      .run(scope, day, max).changes > 0
  );
}

export function dueSubmissions(scope: string, limit: number) {
  return database()
    .prepare(
      `
    SELECT evidence.task FROM evidence
    LEFT JOIN attempts ON evidence.scope=attempts.scope AND evidence.task=attempts.task
    WHERE evidence.scope=? AND evidence.kind='submission' AND (attempts.retry_at IS NULL OR attempts.retry_at<=?)
    ORDER BY COALESCE(attempts.retry_at, 0), evidence.rowid LIMIT ?
  `,
    )
    .all(scope, Date.now(), limit) as { task: string }[];
}

export function clearAttempt(scope: string, task: string) {
  saveAttempt(scope, task, "", 8_640_000_000_000_000);
}

export function putReceipt(scope: string, r: Receipt) {
  database()
    .prepare("INSERT OR IGNORE INTO receipts VALUES (?,?,?,?,?,?,?,?)")
    .run(scope, r.task, r.method, r.hash, r.height, r.time, r.signer, r.commitment);
}

export function receipts(scope: string, task?: string) {
  return database()
    .prepare(
      `SELECT task,method,hash,height,time,signer,commitment FROM receipts
    WHERE scope=? AND (? IS NULL OR task=?) ORDER BY height,rowid`,
    )
    .all(scope, task ?? null, task ?? null) as Receipt[];
}

export function saveNote(scope: string, task: string, nonce: string, note: HoldNote) {
  return (
    database()
      .prepare("INSERT OR IGNORE INTO notes VALUES (?,?,?,?,?,?,?)")
      .run(scope, task, nonce, note.signer, note.reason, note.time, note.proof).changes > 0
  );
}

export function holdNotes(scope: string, task: string) {
  return database()
    .prepare("SELECT signer,reason,time,proof FROM notes WHERE scope=? AND task=? ORDER BY time")
    .all(scope, task) as HoldNote[];
}

export function monitorState(scope: string) {
  return database()
    .prepare("SELECT height,lastRun,lastWork,result,healthy FROM monitor WHERE scope=?")
    .get(scope) as
    | {
        height: number;
        lastRun: number | null;
        lastWork: number | null;
        result: string | null;
        healthy: number | null;
      }
    | undefined;
}

export function checkpoint(scope: string, height: number) {
  database()
    .prepare(
      `INSERT INTO monitor(scope,height) VALUES(?,?)
    ON CONFLICT(scope) DO UPDATE SET height=max(height,excluded.height)`,
    )
    .run(scope, height);
}

export function heartbeat(scope: string, healthy: boolean, result?: string) {
  const now = Date.now();
  database()
    .prepare(
      `INSERT INTO monitor(scope,lastRun,lastWork,result,healthy) VALUES(?,?,?,?,?)
    ON CONFLICT(scope) DO UPDATE SET lastRun=excluded.lastRun,healthy=excluded.healthy,
    lastWork=coalesce(excluded.lastWork,lastWork),result=coalesce(excluded.result,result)`,
    )
    .run(scope, now, result ? now : null, result ?? null, Number(healthy));
}

export function quotaUsed(scope: string) {
  const row = database()
    .prepare("SELECT used FROM quotas WHERE scope=? AND day=?")
    .get(scope, Math.floor(Date.now() / 86_400_000)) as { used: number } | undefined;
  return row?.used ?? 0;
}

export function reviewActivity(scope: string, signer: string) {
  return database()
    .prepare("SELECT task,time FROM notes WHERE scope=? AND signer=? ORDER BY time")
    .all(scope, signer) as { task: string; time: number }[];
}
