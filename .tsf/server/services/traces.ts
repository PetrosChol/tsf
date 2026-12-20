import type { Trace } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

export interface TraceInput {
  kind: string; // turn | tool | summary | subagent | cron | job | pulse | compaction | self_change | image | classifier | error
  title: string;
  data?: unknown;
  tokensIn?: number;
  tokensOut?: number;
  cost?: number;
  durationMs?: number;
}

function clip(value: unknown, max = 20_000): unknown {
  const s = JSON.stringify(value ?? null);
  if (s.length <= max) return value ?? null;
  return { truncated: true, bytes: s.length, head: s.slice(0, max) };
}

/** Observability: one row per measured thing. Everything that costs tokens or time goes here. */
export class TraceService {
  private f: Factory;
  constructor(f: Factory) {
    this.f = f;
  }

  add(t: TraceInput): number {
    const now = Date.now();
    const sessionId = this.f.agent?.sessionId ?? 0;
    const { lastInsertRowid } = this.f.db.run(
      "INSERT INTO traces(session_id, kind, title, json, tokens_in, tokens_out, cost, duration_ms, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
      sessionId, t.kind, t.title.slice(0, 300), JSON.stringify(clip(t.data)), Math.round(t.tokensIn ?? 0), Math.round(t.tokensOut ?? 0), t.cost ?? 0, Math.round(t.durationMs ?? 0), now,
    );
    this.f.hub.emit("trace", { id: lastInsertRowid, kind: t.kind, title: t.title, cost: t.cost ?? 0, durationMs: t.durationMs ?? 0, createdAt: now });
    return lastInsertRowid;
  }

  list(opts: { kind?: string; query?: string; limit?: number; sessionId?: number } = {}): Trace[] {
    const where: string[] = [];
    const params: any[] = [];
    if (opts.kind) {
      where.push("kind = ?");
      params.push(opts.kind);
    }
    if (opts.query) {
      where.push("(title LIKE ? OR json LIKE ?)");
      params.push(`%${opts.query}%`, `%${opts.query}%`);
    }
    if (opts.sessionId) {
      where.push("session_id = ?");
      params.push(opts.sessionId);
    }
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    return this.f.db
      .all(`SELECT id, session_id, kind, title, tokens_in, tokens_out, cost, duration_ms, created_at FROM traces ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`, ...params, limit)
      .map(rowToTrace);
  }

  read(id: number): Trace | undefined {
    const r = this.f.db.get("SELECT * FROM traces WHERE id = ?", id);
    return r ? { ...rowToTrace(r), data: r.json ? JSON.parse(r.json) : null } : undefined;
  }

  stats(): { byKind: { kind: string; count: number; tokensIn: number; tokensOut: number; cost: number; durationMs: number }[]; total: { count: number; cost: number; tokensIn: number; tokensOut: number }; today: number } {
    const byKind = this.f.db
      .all("SELECT kind, COUNT(*) AS count, SUM(tokens_in) AS tokensIn, SUM(tokens_out) AS tokensOut, SUM(cost) AS cost, SUM(duration_ms) AS durationMs FROM traces GROUP BY kind ORDER BY kind")
      .map((r: any) => ({ kind: r.kind, count: r.count, tokensIn: r.tokensIn ?? 0, tokensOut: r.tokensOut ?? 0, cost: r.cost ?? 0, durationMs: r.durationMs ?? 0 }));
    const total = byKind.reduce((a, k) => ({ count: a.count + k.count, cost: a.cost + k.cost, tokensIn: a.tokensIn + k.tokensIn, tokensOut: a.tokensOut + k.tokensOut }), { count: 0, cost: 0, tokensIn: 0, tokensOut: 0 });
    return { byKind, total, today: this.spendToday() };
  }

  /** Cost of everything since local midnight. Used for the daily spend cap. */
  spendToday(): number {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    return this.f.db.get<{ c: number }>("SELECT COALESCE(SUM(cost), 0) AS c FROM traces WHERE created_at >= ?", midnight.getTime())!.c;
  }

  overDailyCap(): boolean {
    return this.spendToday() >= this.f.settings.all().limits.maxDailySpendUsd;
  }
}

function rowToTrace(r: any): Trace {
  return { id: r.id, sessionId: r.session_id, kind: r.kind, title: r.title, tokensIn: r.tokens_in, tokensOut: r.tokens_out, cost: r.cost, durationMs: r.duration_ms, createdAt: r.created_at };
}
