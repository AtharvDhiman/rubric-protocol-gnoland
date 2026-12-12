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
    CREATE TABLE IF NOT EXISTS quotas (
      scope TEXT PRIMARY KEY, day INTEGER NOT NULL, used INTEGER NOT NULL
    ) STRICT;
  `);
  instance = db;
  return db;
}

export function saveEvidence(scope: string, task: string, kind: RecordKind, hash: string, body: unknown) {
  database().prepare("INSERT OR IGNORE INTO evidence VALUES (?, ?, ?, ?, ?)").run(scope, task, kind, hash, JSON.stringify(body));
}

export function readEvidence<T>(scope: string, task: string, kind: RecordKind, hash: string): T | null {
  if (!hash) return null;
  const row = database().prepare("SELECT body FROM evidence WHERE scope=? AND task=? AND kind=? AND hash=?")
    .get(scope, task, kind, hash) as { body: string } | undefined;
  return row ? JSON.parse(row.body) as T : null;
}

export function judgeAttempt(scope: string, task: string) {
  return database().prepare("SELECT note, retry_at, pending FROM attempts WHERE scope=? AND task=?")
    .get(scope, task) as JudgeAttempt | undefined;
}

export function saveAttempt(scope: string, task: string, note: string, retryAt: number, pending?: Settlement) {
  database().prepare(`
    INSERT INTO attempts VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(scope, task) DO UPDATE SET note=excluded.note, retry_at=excluded.retry_at, pending=excluded.pending
  `).run(scope, task, note, retryAt, pending ? JSON.stringify(pending) : null);
}

export function acquireLease(scope: string) {
  const token = randomUUID();
  const now = Date.now();
  const db = database();
  const result = db.prepare(`
    INSERT INTO leases VALUES (?, ?, ?)
    ON CONFLICT(scope) DO UPDATE SET token=excluded.token, expires_at=excluded.expires_at
    WHERE leases.expires_at <= ?
  `).run(scope, token, now + 180_000, now);
  return result.changes ? () => {
    db.prepare("DELETE FROM leases WHERE scope=? AND token=?").run(scope, token);
  } : null;
}

export function consumeDailyQuota(scope: string, max: number) {
  const day = Math.floor(Date.now() / 86_400_000);
  return database().prepare(`
    INSERT INTO quotas VALUES (?, ?, 1)
    ON CONFLICT(scope) DO UPDATE SET day=excluded.day, used=CASE WHEN quotas.day=excluded.day THEN quotas.used+1 ELSE 1 END
    WHERE quotas.day != excluded.day OR quotas.used < ?
  `).run(scope, day, max).changes > 0;
}

export function dueSubmissions(scope: string, limit: number) {
  return database().prepare(`
    SELECT evidence.task FROM evidence
    LEFT JOIN attempts ON evidence.scope=attempts.scope AND evidence.task=attempts.task
    WHERE evidence.scope=? AND evidence.kind='submission' AND (attempts.retry_at IS NULL OR attempts.retry_at<=?)
    ORDER BY COALESCE(attempts.retry_at, 0), evidence.rowid LIMIT ?
  `).all(scope, Date.now(), limit) as { task: string }[];
}

export function clearAttempt(scope: string, task: string) {
  saveAttempt(scope, task, "", 8_640_000_000_000_000);
}
