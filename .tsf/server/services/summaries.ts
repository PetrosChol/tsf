import type { SummaryLine } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

export interface ToolCallRecord {
  callId: string;
  name: string;
  args: unknown;
  result: string;
  isError: boolean;
  durationMs: number;
}

/** Tool summary: a cheap model turns every N tool calls into one line for the agent panel. */
export class SummaryService {
  private f: Factory;
  private buffer: ToolCallRecord[] = [];
  private afterSeq = 0;
  private inFlight = new Set<Promise<void>>();

  constructor(f: Factory) {
    this.f = f;
  }

  private active(): boolean {
    const s = this.f.settings.all();
    return s.toolSummary.enabled && s.harness["tool-summary"]?.enabled !== false;
  }

  onToolCall(call: ToolCallRecord, seq: number): void {
    if (!this.active()) {
      this.buffer = [];
      return;
    }
    this.buffer.push(call);
    this.afterSeq = seq;
    if (this.buffer.length >= this.f.settings.all().toolSummary.every) this.dispatch();
  }

  /** Summarise whatever is left (end of a run) and wait for outstanding summaries. */
  async flush(): Promise<void> {
    if (this.buffer.length && this.active()) this.dispatch();
    else this.buffer = [];
    await Promise.all([...this.inFlight]);
  }

  reset(): void {
    this.buffer = [];
  }

  private dispatch(): void {
    const batch = this.buffer.splice(0);
    const afterSeq = this.afterSeq;
    const sessionId = this.f.agent.sessionId;
    const p = this.summarize(batch, sessionId, afterSeq).finally(() => this.inFlight.delete(p));
    this.inFlight.add(p);
  }

  private async summarize(batch: ToolCallRecord[], sessionId: number, afterSeq: number): Promise<void> {
    const s = this.f.settings.all().toolSummary;
    const startedAt = Date.now();
    const prompt = batch
      .map((c) => `Tool: ${c.name}\nArgs: ${JSON.stringify(c.args ?? {}).slice(0, 1500)}\nResult${c.isError ? " (error)" : ""}: ${c.result.slice(0, 3000)}`)
      .join("\n\n---\n\n");
    let text: string;
    let cost = 0;
    let tokensIn = 0;
    let tokensOut = 0;
    try {
      const r = await this.f.runtime.complete({ purpose: "summary", tier: s.tier, thinking: s.thinking, system: s.prompt, prompt, maxTokens: 200 });
      text = r.text.split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "";
      cost = r.usage.cost;
      tokensIn = r.usage.tokensIn;
      tokensOut = r.usage.tokensOut;
    } catch (err) {
      text = "";
      this.f.traces.add({ kind: "error", title: `tool summary failed: ${(err as Error).message}`.slice(0, 200) });
    }
    if (!text) text = `Called ${[...new Set(batch.map((c) => c.name))].join(", ")}.`;
    const line: Omit<SummaryLine, "id"> = {
      text: text.slice(0, 400),
      callIds: batch.map((c) => c.callId),
      toolNames: batch.map((c) => c.name),
      durationMs: batch.reduce((a, c) => a + c.durationMs, 0),
      cost,
      createdAt: Date.now(),
    };
    const { lastInsertRowid } = this.f.db.run(
      "INSERT INTO summaries(session_id, text, call_ids_json, tool_names_json, duration_ms, cost, after_seq, created_at) VALUES(?,?,?,?,?,?,?,?)",
      sessionId, line.text, JSON.stringify(line.callIds), JSON.stringify(line.toolNames), line.durationMs, cost, afterSeq, line.createdAt,
    );
    this.f.traces.add({ kind: "summary", title: line.text, data: { calls: batch.map((c) => c.name) }, tokensIn, tokensOut, cost, durationMs: Date.now() - startedAt });
    this.f.hub.emit("summary", { summary: { id: lastInsertRowid, ...line, afterSeq } });
  }

  forSession(sessionId: number): (SummaryLine & { afterSeq: number })[] {
    return this.f.db.all("SELECT * FROM summaries WHERE session_id = ? ORDER BY id", sessionId).map(toLine);
  }

  recent(limit = 20): { lines: SummaryLine[]; total: number } {
    const lines = this.f.db.all("SELECT * FROM summaries ORDER BY id DESC LIMIT ?", limit).map(toLine);
    const total = this.f.db.get<{ c: number }>("SELECT COALESCE(SUM(cost), 0) AS c FROM summaries")!.c;
    return { lines, total };
  }
}

function toLine(r: any): SummaryLine & { afterSeq: number } {
  return { id: r.id, text: r.text, callIds: JSON.parse(r.call_ids_json), toolNames: JSON.parse(r.tool_names_json), durationMs: r.duration_ms, cost: r.cost, createdAt: r.created_at, afterSeq: r.after_seq };
}
