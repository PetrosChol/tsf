import type { ServerResponse } from "node:http";
import type { Db } from "./db.ts";
import type { StreamEvent } from "../shared/types.ts";

const KEEP_EVENTS = 5000;

/**
 * Event hub: persists events with increasing ids, fans them out to SSE clients, and replays
 * missed events on reconnect. `live()` sends id-less events (text deltas) that are not stored.
 */
export class Hub {
  private db: Db;
  private clients = new Set<ServerResponse>();
  private listeners = new Set<(e: StreamEvent) => void>();
  private sinceTrim = 0;

  constructor(db: Db) {
    this.db = db;
  }

  emit(type: string, data: unknown = {}): StreamEvent {
    const ts = Date.now();
    const { lastInsertRowid } = this.db.run("INSERT INTO events(type, json, created_at) VALUES(?, ?, ?)", type, JSON.stringify(data), ts);
    const event: StreamEvent = { id: lastInsertRowid, type, data, ts };
    this.fanOut(event);
    if (++this.sinceTrim >= 500) {
      this.sinceTrim = 0;
      this.db.run("DELETE FROM events WHERE id <= ?", lastInsertRowid - KEEP_EVENTS);
    }
    return event;
  }

  live(type: string, data: unknown = {}): void {
    this.fanOut({ id: 0, type, data, ts: Date.now() });
  }

  /** In-process subscription (used by services and tests). */
  on(listener: (e: StreamEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  lastId(): number {
    return this.db.get<{ id: number }>("SELECT COALESCE(MAX(id), 0) AS id FROM events")!.id;
  }

  replaySince(lastId: number): StreamEvent[] {
    return this.db
      .all<{ id: number; type: string; json: string; created_at: number }>("SELECT * FROM events WHERE id > ? ORDER BY id", lastId)
      .map((r) => ({ id: r.id, type: r.type, data: JSON.parse(r.json), ts: r.created_at }));
  }

  /** Attach an SSE response. `hello` is sent first, then anything after `lastEventId`. */
  attach(res: ServerResponse, lastEventId: number | null, hello: unknown): void {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    write(res, { id: 0, type: "hello", data: hello, ts: Date.now() });
    if (lastEventId !== null) for (const e of this.replaySince(lastEventId)) write(res, e);
    this.clients.add(res);
    const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
    res.on("close", () => {
      clearInterval(ping);
      this.clients.delete(res);
    });
  }

  clientCount(): number {
    return this.clients.size;
  }

  closeAll(): void {
    for (const c of this.clients) c.end();
    this.clients.clear();
  }

  private fanOut(event: StreamEvent): void {
    for (const c of this.clients) write(c, event);
    for (const l of this.listeners) {
      try {
        l(event);
      } catch (err) {
        console.error("[hub] listener failed", err);
      }
    }
  }
}

function write(res: ServerResponse, e: StreamEvent): void {
  let frame = "";
  if (e.id) frame += `id: ${e.id}\n`;
  frame += `event: ${e.type}\ndata: ${JSON.stringify({ data: e.data, ts: e.ts })}\n\n`;
  res.write(frame);
}
