import type { Actor, AgentStatus, Counters, InboxItem, SummaryLine, TranscriptMessage } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";
import type { RequestConfig, RunHandle, RuntimeEvent, StoredMessage } from "../runtime/types.ts";

interface Compaction {
  summary: string;
  firstKeptSeq: number;
  at: number;
}

interface Row {
  id: number;
  seq: number;
  role: StoredMessage["role"];
  json: string;
  meta_json: string | null;
  created_at: number;
}

const ZERO: Counters = { toolCalls: 0, tokensIn: 0, tokensOut: 0, cost: 0 };

/**
 * The durable factory agent: one long-lived session owned by the server.
 * Every input (engineer, page, cron, pulse, job) goes through the persisted inbox.
 */
export class AgentService {
  sessionId = 0;
  private f: Factory;
  private handle: RunHandle | null = null;
  private status: AgentStatus = { state: "idle", label: "Idle", since: Date.now() };
  private counters: Counters = { ...ZERO };
  private contextUsed = 0;
  private seq = 0;
  private userMeta: { source: string; label: string }[] = [];
  private partial = { text: "", thinking: "" };
  private runningTools = new Map<string, { callId: string; name: string; args: unknown; startedAt: number }>();
  private compacting: Promise<void> | null = null;
  private compactionCheckedAt = -1;
  private idleWaiters: (() => void)[] = [];
  private closed = false;

  constructor(f: Factory) {
    this.f = f;
  }

  // ---------- lifecycle ----------

  start(): void {
    const active = this.f.db.get<{ id: number }>("SELECT id FROM sessions WHERE active = 1 ORDER BY id DESC LIMIT 1");
    if (active) this.sessionId = active.id;
    else this.sessionId = this.f.db.run("INSERT INTO sessions(started_at, active) VALUES(?, 1)", Date.now()).lastInsertRowid;
    this.seq = this.f.db.get<{ s: number }>("SELECT COALESCE(MAX(seq), 0) AS s FROM messages WHERE session_id = ?", this.sessionId)!.s;
    this.counters = this.f.db.kvGet(`counters.${this.sessionId}`, { ...ZERO });
    this.repairInterruptedRun();
    this.contextUsed = this.f.db.kvGet(`context.${this.sessionId}`, 0) || this.f.runtime.estimateTokens(this.loadContext());
    // Anything still pending was accepted before the restart: deliver it now.
    queueMicrotask(() => this.kick());
  }

  async close(): Promise<void> {
    this.closed = true;
    this.handle?.stop();
    await this.handle?.done.catch(() => undefined);
  }

  /** If the server died mid-run, close dangling tool calls so the transcript stays valid. */
  private repairInterruptedRun(): void {
    const rows = this.rows();
    if (!rows.length) return;
    const answered = new Set<string>();
    for (const r of rows) if (r.role === "toolResult") answered.add(JSON.parse(r.json).toolCallId);
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].role !== "assistant") continue;
      const msg = JSON.parse(rows[i].json);
      const calls = (Array.isArray(msg.content) ? msg.content : []).filter((b: any) => b.type === "toolCall" && !answered.has(b.id));
      for (const c of calls) {
        this.persist({ role: "toolResult", toolCallId: c.id, toolName: c.name, content: [{ type: "text", text: "Interrupted: the factory server restarted before this call finished." }], isError: true, timestamp: Date.now() });
      }
      if (calls.length) this.f.traces.add({ kind: "error", title: "run interrupted by a server restart", data: { calls: calls.map((c: any) => c.name) } });
      break;
    }
  }

  // ---------- inbox ----------

  enqueue(input: { source: InboxItem["source"]; label?: string; text: string; mode?: "steer" | "queue" }): InboxItem {
    const text = (input.text ?? "").trim();
    if (!text) throw new Error("A message needs text");
    const mode = input.mode ?? this.f.settings.all().agent.busyMode;
    const now = Date.now();
    const { lastInsertRowid } = this.f.db.run("INSERT INTO inbox(source, label, text, mode, status, created_at) VALUES(?,?,?,?, 'pending', ?)", input.source, input.label ?? "", text, mode, now);
    const item: InboxItem = { id: lastInsertRowid, source: input.source, label: input.label ?? "", text, mode, status: "pending", createdAt: now };
    if (this.handle && mode === "steer") {
      this.markDelivered(item.id);
      this.userMeta.push({ source: item.source, label: item.label });
      this.handle.steer(wrapInput(item));
      this.f.hub.emit("queue", { queue: this.pending(), steered: item });
    } else {
      this.f.hub.emit("queue", { queue: this.pending() });
      this.kick();
    }
    return item;
  }

  pending(): InboxItem[] {
    return this.f.db.all("SELECT * FROM inbox WHERE status = 'pending' ORDER BY id").map(toInbox);
  }

  drop(id: number): { dropped: number } {
    if (!this.f.db.run("UPDATE inbox SET status = 'dropped' WHERE id = ? AND status = 'pending'", id).changes) throw new Error(`No queued message with id ${id}`);
    this.f.hub.emit("queue", { queue: this.pending() });
    return { dropped: id };
  }

  private markDelivered(id: number): void {
    this.f.db.run("UPDATE inbox SET status = 'delivered', delivered_at = ? WHERE id = ?", Date.now(), id);
  }

  // ---------- running ----------

  isBusy(): boolean {
    return this.handle !== null;
  }

  /** Resolves when the agent is idle and the inbox is empty. */
  whenIdle(): Promise<void> {
    if (!this.handle && !this.pending().length) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  stop(): { stopped: boolean } {
    if (!this.handle) return { stopped: false };
    this.handle.stop();
    return { stopped: true };
  }

  private kick(): void {
    if (this.closed || this.handle) return;
    const next = this.pending()[0];
    if (!next) {
      for (const w of this.idleWaiters.splice(0)) w();
      return;
    }
    this.markDelivered(next.id);
    void this.run(next);
  }

  private async run(item: InboxItem): Promise<void> {
    const fromPerson = item.source === "engineer" || item.source === "cli" || item.source === "page";
    this.setStatus("running", fromPerson ? "Answering you" : `Working · ${item.source}${item.label && item.label !== item.source ? `: ${item.label}` : ""}`);
    this.userMeta.push({ source: item.source, label: item.label });
    this.f.hub.emit("queue", { queue: this.pending() });
    const startedAt = Date.now();
    const handle = this.f.runtime.startRun({
      purpose: "agent",
      sessionKey: `tsf-session-${this.sessionId}`,
      messages: [],
      input: wrapInput(item),
      configure: () => this.configure(),
      onEvent: (e) => this.onEvent(e),
    });
    this.handle = handle;
    const result = await handle.done;
    this.handle = null;
    this.runningTools.clear();
    this.partial = { text: "", thinking: "" };
    this.userMeta = [];
    await this.f.summaries.flush().catch(() => undefined);
    if (result.stopReason === "error") {
      this.f.traces.add({ kind: "error", title: `run failed: ${result.error ?? "unknown error"}`.slice(0, 200), data: { source: item.source, error: result.error }, durationMs: Date.now() - startedAt });
      this.f.hub.emit("notice", { level: "error", text: result.error ?? "The run failed." });
    } else if (result.stopReason === "aborted") {
      this.f.hub.emit("notice", { level: "info", text: "Stopped." });
    }
    this.setStatus("idle", "Idle");
    this.kick();
  }

  /** Asked before every model request, so every setting applies from the next request. */
  private async configure(): Promise<RequestConfig> {
    await this.maybeCompact();
    const s = this.f.settings.all();
    return {
      systemPrompt: this.f.prompt.assemble(),
      tier: s.agent.tier,
      thinking: s.agent.thinking,
      tools: this.f.extensions.runtimeTools(),
      replaceMessages: this.loadContext(),
    };
  }

  private async onEvent(e: RuntimeEvent): Promise<void> {
    switch (e.type) {
      case "request_start":
        break;
      case "delta":
        this.partial[e.kind] += e.text;
        this.f.hub.live("delta", { kind: e.kind, text: e.text });
        break;
      case "message": {
        const meta = e.message.role === "user" ? (this.userMeta.shift() ?? { source: "engineer", label: "" }) : undefined;
        const row = this.persist(e.message, meta);
        if (e.message.role === "assistant") {
          this.partial = { text: "", thinking: "" };
          if (e.usage) {
            this.counters.tokensIn += e.usage.tokensIn;
            this.counters.tokensOut += e.usage.tokensOut;
            this.counters.cost += e.usage.cost;
            this.contextUsed = e.usage.contextTokens;
            this.saveCounters();
            const view = this.f.runtime.textOf(e.message);
            this.f.traces.add({
              kind: "turn",
              title: view.toolCalls.length ? `calls ${view.toolCalls.map((c) => c.name).join(", ")}` : view.text.slice(0, 120) || "(empty reply)",
              data: { tier: e.tier, text: view.text, thinking: view.thinking, toolCalls: view.toolCalls, stopReason: e.message.stopReason, error: e.message.errorMessage },
              tokensIn: e.usage.tokensIn,
              tokensOut: e.usage.tokensOut,
              cost: e.usage.cost,
              durationMs: e.durationMs,
            });
          }
        }
        this.f.hub.emit("message", { message: this.view(row), counters: this.counters, context: this.contextInfo() });
        break;
      }
      case "tool_start":
        this.runningTools.set(e.callId, { callId: e.callId, name: e.name, args: e.args, startedAt: Date.now() });
        this.f.hub.emit("tool_start", { callId: e.callId, name: e.name, args: e.args });
        break;
      case "tool_end":
        this.runningTools.delete(e.callId);
        this.counters.toolCalls += 1;
        this.saveCounters();
        this.f.traces.add({ kind: "tool", title: e.name, data: { callId: e.callId, args: e.args, result: e.result, isError: e.isError }, durationMs: e.durationMs });
        this.f.hub.emit("tool_end", { callId: e.callId, name: e.name, isError: e.isError, durationMs: e.durationMs, counters: this.counters });
        this.f.summaries.onToolCall({ callId: e.callId, name: e.name, args: e.args, result: e.result, isError: e.isError, durationMs: e.durationMs }, this.seq);
        break;
    }
  }

  // ---------- transcript ----------

  private rows(fromSeq = 0): Row[] {
    return this.f.db.all<Row>("SELECT * FROM messages WHERE session_id = ? AND seq >= ? ORDER BY seq", this.sessionId, fromSeq);
  }

  private persist(message: StoredMessage, meta?: { source: string; label: string }): Row {
    const now = Date.now();
    const seq = ++this.seq;
    const json = JSON.stringify(message);
    const metaJson = meta ? JSON.stringify(meta) : null;
    const { lastInsertRowid } = this.f.db.run("INSERT INTO messages(session_id, seq, role, json, meta_json, created_at) VALUES(?,?,?,?,?,?)", this.sessionId, seq, message.role, json, metaJson, now);
    return { id: lastInsertRowid, seq, role: message.role, json, meta_json: metaJson, created_at: now };
  }

  private compaction(): Compaction | null {
    const row = this.f.db.get<{ compaction_json: string | null }>("SELECT compaction_json FROM sessions WHERE id = ?", this.sessionId);
    return row?.compaction_json ? JSON.parse(row.compaction_json) : null;
  }

  /** What the model sees: the compaction summary (if any) followed by the kept messages. */
  loadContext(): StoredMessage[] {
    const c = this.compaction();
    const messages = this.rows(c?.firstKeptSeq ?? 0).map((r) => JSON.parse(r.json) as StoredMessage);
    if (c) messages.unshift(summaryMessage(c.summary));
    return messages;
  }

  private view(r: Row): TranscriptMessage {
    const m = JSON.parse(r.json) as StoredMessage;
    const base: TranscriptMessage = { id: r.id, seq: r.seq, role: r.role, createdAt: r.created_at };
    const { text, thinking, toolCalls } = this.f.runtime.textOf(m);
    if (r.role === "user") {
      const meta = r.meta_json ? JSON.parse(r.meta_json) : { source: "engineer", label: "" };
      return { ...base, source: meta.source, label: meta.label, text: unwrapInput(text) };
    }
    if (r.role === "assistant") return { ...base, text, thinking, toolCalls, error: m.stopReason === "error" ? (m.errorMessage ?? "The model request failed") : m.stopReason === "aborted" ? "Stopped" : undefined };
    return { ...base, text: text.length > 4000 ? text.slice(0, 4000) + `\n… (${text.length - 4000} more characters)` : text, toolCallId: m.toolCallId, toolName: m.toolName, isError: !!m.isError };
  }

  transcript(): { sessionId: number; messages: TranscriptMessage[]; summaries: SummaryLine[]; compactedBeforeSeq: number; partial: { text: string; thinking: string }; runningTools: { callId: string; name: string; args: unknown }[] } {
    return {
      sessionId: this.sessionId,
      messages: this.rows().map((r) => this.view(r)),
      summaries: this.f.summaries.forSession(this.sessionId),
      compactedBeforeSeq: this.compaction()?.firstKeptSeq ?? 0,
      partial: this.partial,
      runningTools: [...this.runningTools.values()],
    };
  }

  // ---------- context and compaction ----------

  thresholds(): { background: number; blocking: number; window: number } {
    const s = this.f.settings.all();
    const window = s.models.stack[s.agent.tier].context;
    const blocking = Math.min(s.context.blockingAt, Math.floor(window * 0.9));
    const background = Math.min(s.context.backgroundAt, Math.floor(blocking * 0.8));
    return { background, blocking, window };
  }

  contextInfo(): { used: number; window: number; compacting: boolean } {
    return { used: this.contextUsed, window: this.thresholds().window, compacting: this.compacting !== null };
  }

  private async maybeCompact(): Promise<void> {
    if (!this.f.settings.all().context.compaction) return;
    const { background, blocking } = this.thresholds();
    if (this.contextUsed >= blocking) {
      const previous = this.status;
      this.setStatus("compacting", "Compacting");
      try {
        await (this.compacting ?? this.startCompaction("blocking"));
      } catch (err) {
        this.f.hub.emit("notice", { level: "error", text: `Compaction failed: ${(err as Error).message}` });
      }
      this.setStatus(previous.state, previous.label);
    } else if (this.contextUsed >= background && !this.compacting && this.compactionCheckedAt !== this.seq) {
      this.compactionCheckedAt = this.seq;
      this.startCompaction("background").catch((err) => this.f.hub.emit("notice", { level: "error", text: `Background compaction failed: ${(err as Error).message}` }));
    }
  }

  /** Summarise everything before a cut point and keep the recent tail. */
  startCompaction(reason: "background" | "blocking" | "manual"): Promise<void> {
    if (this.compacting) return this.compacting;
    const job = (async () => {
      const startedAt = Date.now();
      const prior = this.compaction();
      const rows = this.rows(prior?.firstKeptSeq ?? 0);
      const keep = reason === "manual" ? Math.min(this.f.settings.all().context.keepRecentTokens, Math.floor(this.contextUsed / 2)) : this.f.settings.all().context.keepRecentTokens;
      // Walk back from the end until the tail holds `keep` tokens, then cut at a message that
      // can start a context (a user or assistant message; never between a call and its result).
      let cut = -1;
      let tail = 0;
      for (let i = rows.length - 1; i > 0; i--) {
        tail += Math.ceil(rows[i].json.length / 4);
        if (tail >= keep && rows[i].role !== "toolResult") {
          cut = i;
          break;
        }
      }
      if (cut < 1) {
        for (let i = rows.length - 1; i > 0; i--) {
          if (rows[i].role === "user") {
            cut = i;
            break;
          }
        }
      }
      if (cut < 1) {
        if (reason === "manual") throw new Error("Nothing to compact yet: the conversation is too short.");
        return;
      }
      this.f.hub.emit("compaction", { state: "started", reason });
      const older = rows.slice(0, cut).map((r) => JSON.parse(r.json) as StoredMessage);
      if (prior) older.unshift(summaryMessage(prior.summary));
      const result = await this.f.runtime.compact(older, { tier: this.f.settings.all().context.compactionTier });
      const next: Compaction = { summary: result.text, firstKeptSeq: rows[cut].seq, at: Date.now() };
      this.f.db.run("UPDATE sessions SET compaction_json = ? WHERE id = ?", JSON.stringify(next), this.sessionId);
      const before = this.contextUsed;
      this.contextUsed = this.f.runtime.estimateTokens(this.loadContext());
      this.f.db.kvSet(`context.${this.sessionId}`, this.contextUsed);
      this.counters.cost += result.usage.cost;
      this.saveCounters();
      this.f.traces.add({ kind: "compaction", title: `${reason}: ${before} → ${this.contextUsed} tokens`, data: { reason, summarizedMessages: cut, summary: result.text }, tokensIn: result.usage.tokensIn, tokensOut: result.usage.tokensOut, cost: result.usage.cost, durationMs: Date.now() - startedAt });
      this.f.hub.emit("compaction", { state: "done", reason, context: this.contextInfo(), firstKeptSeq: next.firstKeptSeq });
    })().finally(() => {
      this.compacting = null;
    });
    this.compacting = job;
    return job;
  }

  async compactNow(actor: Actor): Promise<{ used: number; window: number }> {
    await this.startCompaction("manual");
    if (actor === "agent") this.f.traces.add({ kind: "self_change", title: "compacted its own context" });
    return this.contextInfo();
  }

  /** Archive the transcript and start a fresh context. Queued messages are kept. */
  async newSession(actor: Actor): Promise<{ sessionId: number }> {
    const fromInside = actor === "agent" && this.handle !== null;
    if (this.handle && !fromInside) {
      this.handle.stop();
      await this.handle.done.catch(() => undefined);
    }
    if (fromInside) {
      // The agent asked for it mid-run: switch after the run ends so its transcript stays whole.
      void this.handle!.done.then(() => this.switchSession(actor));
      return { sessionId: this.sessionId + 1 };
    }
    this.switchSession(actor);
    return { sessionId: this.sessionId };
  }

  private switchSession(actor: Actor): void {
    const now = Date.now();
    this.f.db.run("UPDATE sessions SET active = 0, ended_at = ? WHERE id = ?", now, this.sessionId);
    this.sessionId = this.f.db.run("INSERT INTO sessions(started_at, active) VALUES(?, 1)", now).lastInsertRowid;
    this.seq = 0;
    this.counters = { ...ZERO };
    this.contextUsed = 0;
    this.compactionCheckedAt = -1;
    this.saveCounters();
    this.f.summaries.reset();
    if (actor === "agent") this.f.traces.add({ kind: "self_change", title: "started a new session" });
    this.f.hub.emit("session", { id: this.sessionId, startedAt: now, counters: this.counters, context: this.contextInfo() });
  }

  // ---------- status ----------

  getStatus(): AgentStatus {
    return this.status;
  }

  getCounters(): Counters {
    return this.counters;
  }

  sessionInfo(): { id: number; startedAt: number } {
    const r = this.f.db.get<{ started_at: number }>("SELECT started_at FROM sessions WHERE id = ?", this.sessionId);
    return { id: this.sessionId, startedAt: r?.started_at ?? Date.now() };
  }

  private setStatus(state: AgentStatus["state"], label: string): void {
    this.status = { state, label, since: Date.now() };
    this.f.hub.emit("status", { status: this.status });
  }

  private saveCounters(): void {
    this.f.db.kvSet(`counters.${this.sessionId}`, this.counters);
    this.f.db.kvSet(`context.${this.sessionId}`, this.contextUsed);
  }
}

function toInbox(r: any): InboxItem {
  return { id: r.id, source: r.source, label: r.label, text: r.text, mode: r.mode, status: r.status, createdAt: r.created_at };
}

function summaryMessage(summary: string): StoredMessage {
  return { role: "user", content: [{ type: "text", text: `<context-summary>\nEarlier conversation was compressed to save context. Summary:\n\n${summary}\n</context-summary>` }], timestamp: 0 };
}

/** Engineer input goes in as typed; everything else is labelled so the model knows who is speaking. */
export function wrapInput(item: Pick<InboxItem, "source" | "label" | "text">): string {
  if (item.source === "engineer" || item.source === "cli") return item.text;
  const name = item.label ? ` name="${item.label.replace(/"/g, "'")}"` : "";
  return `<event source="${item.source}"${name}>\n${item.text}\n</event>`;
}

export function unwrapInput(text: string): string {
  const m = /^<event source="[^"]*"(?: name="[^"]*")?>\n?([\s\S]*?)\n?<\/event>$/.exec(text.trim());
  return m ? m[1] : text;
}
