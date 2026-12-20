import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, started_at INTEGER NOT NULL, ended_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1, compaction_json TEXT);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL, seq INTEGER NOT NULL,
  role TEXT NOT NULL, json TEXT NOT NULL, meta_json TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS messages_session ON messages(session_id, seq);
CREATE TABLE IF NOT EXISTS inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL, delivered_at INTEGER);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, json TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS traces (
  id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL,
  title TEXT NOT NULL, json TEXT, tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS traces_kind ON traces(kind, created_at);
CREATE TABLE IF NOT EXISTS summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL, text TEXT NOT NULL,
  call_ids_json TEXT NOT NULL, tool_names_json TEXT NOT NULL DEFAULT '[]', duration_ms INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0, after_seq INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cron (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, schedule TEXT NOT NULL, prompt TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, last_run INTEGER, next_run INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, spec_json TEXT NOT NULL, status TEXT NOT NULL,
  exit_code INTEGER, cost REAL NOT NULL DEFAULT 0, started_at INTEGER, ended_at INTEGER,
  restart_on_boot INTEGER NOT NULL DEFAULT 0, notify INTEGER NOT NULL DEFAULT 0, result TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS subagents (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, json TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS preferences (
  id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'general',
  enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS components (
  name TEXT PRIMARY KEY, description TEXT NOT NULL DEFAULT '', html TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, prompt TEXT NOT NULL, file TEXT NOT NULL, mime TEXT NOT NULL,
  cost REAL NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
`;

export class Db {
  raw: DatabaseSync;

  constructor(dataDir: string) {
    this.raw = new DatabaseSync(join(dataDir, "tsf.db"));
    this.raw.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    this.raw.exec(SCHEMA);
  }

  run(sql: string, ...params: any[]): { changes: number; lastInsertRowid: number } {
    const r = this.raw.prepare(sql).run(...params);
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }
  get<T = any>(sql: string, ...params: any[]): T | undefined {
    return this.raw.prepare(sql).get(...params) as T | undefined;
  }
  all<T = any>(sql: string, ...params: any[]): T[] {
    return this.raw.prepare(sql).all(...params) as T[];
  }
  kvGet<T>(key: string, fallback: T): T {
    const row = this.get<{ value: string }>("SELECT value FROM kv WHERE key = ?", key);
    return row ? (JSON.parse(row.value) as T) : fallback;
  }
  kvSet(key: string, value: unknown): void {
    this.run("INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
  }
  close(): void {
    try {
      this.raw.close();
    } catch {
      /* already closed */
    }
  }
}
