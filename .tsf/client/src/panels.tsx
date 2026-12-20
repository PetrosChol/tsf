// The three panes: List (left), Focus (center), Agent (right).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatDuration, relativeTime } from "../../shared/defaults.ts";
import type { PageNode, TranscriptMessage } from "../../shared/types.ts";
import { api } from "./api.ts";
import { buildFrameDoc } from "./frame.ts";
import { NavItems } from "./navbar.tsx";
import { act, findNode, openSettings, uiAct, useStore, useVersion } from "./store.ts";
import type { Summary } from "./store.ts";
import { Empty, Icon, Markdown, useNow } from "./ui.tsx";

// ---------- List ----------

function ListRow({ node, depth, focus, now, collapsed, toggle }: { node: PageNode; depth: number; focus: string | null; now: number; collapsed: Set<string>; toggle: (id: string) => void }) {
  const isFolder = node.kind === "folder";
  const open = !collapsed.has(node.id);
  const [menu, setMenu] = useState(false);
  const rename = () => {
    const title = prompt("New title", node.title);
    if (title?.trim()) void act(() => api("pages.update", { params: { id: node.id }, body: { title } }));
  };
  const remove = () => {
    if (confirm(isFolder ? `Delete the folder "${node.title}" and everything in it?` : `Delete "${node.title}"?`)) void act(() => api("pages.delete", { params: { id: node.id } }));
  };
  const move = (delta: number) => void act(() => api("pages.update", { params: { id: node.id }, body: { position: Math.max(0, node.position + delta) } }));
  return (
    <>
      <div className={`list-row ${focus === node.id ? "selected" : ""}`} style={{ paddingLeft: 14 + depth * 16 }} data-page-id={node.id} onMouseLeave={() => setMenu(false)}>
        <button className="list-main" onClick={() => (isFolder ? toggle(node.id) : uiAct({ action: "focus", id: node.id }))} onDoubleClick={() => isFolder && uiAct({ action: "focus", id: node.id })}>
          <Icon name={isFolder ? (open ? "folder" : "folder") : "doc"} className={isFolder ? "muted" : ""} />
          <span className="list-text">
            <span className="list-title-line">
              <span className="list-title">{node.title}</span>
              {node.tag && <span className="list-tag">{node.tag}</span>}
              <span className="list-time">{relativeTime(node.updatedAt, now)}</span>
            </span>
            {node.description && <span className="list-desc">{node.description}</span>}
          </span>
        </button>
        <button className="icon-btn list-more" aria-label={`Actions for ${node.title}`} onClick={() => setMenu(!menu)}>⋯</button>
        {menu && (
          <div className="menu" role="menu">
            <button role="menuitem" onClick={rename}>Rename</button>
            <button role="menuitem" onClick={() => move(-1)}>Move up</button>
            <button role="menuitem" onClick={() => move(1)}>Move down</button>
            {isFolder && <button role="menuitem" onClick={() => uiAct({ action: "focus", id: node.id })}>Open folder</button>}
            <button role="menuitem" className="danger" onClick={remove}>Delete</button>
          </div>
        )}
      </div>
      {isFolder && open && (node.children ?? []).map((c) => <ListRow key={c.id} node={c} depth={depth + 1} focus={focus} now={now} collapsed={collapsed} toggle={toggle} />)}
    </>
  );
}

export function ListPanel() {
  const tree = useStore((s) => s.tree);
  const focus = useStore((s) => s.focus);
  const domain = useStore((s) => s.factory!.settings.list.domain);
  const now = useNow();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setCollapsed((c) => {
    const n = new Set(c);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const newFolder = () => {
    const title = prompt("Folder name");
    if (title?.trim()) void act(() => api("pages.create", { body: { title, kind: "folder" } }));
  };
  return (
    <aside className="pane list-pane" aria-label={domain.plural}>
      <header className="pane-head">
        <span className="pane-title">{domain.plural}</span>
        <span className="pane-actions">
          <button className="ghost" onClick={() => uiAct({ action: "unfocus" })} disabled={!focus}><Icon name="unselect" /> Unselect</button>
          <button className="ghost" onClick={newFolder}><Icon name="folder" /> New folder</button>
        </span>
      </header>
      <div className="pane-body list-body">
        {tree.length === 0 ? <Empty icon="doc" title={`No ${domain.plural.toLowerCase()} yet`} hint={`Ask the agent to make one.`} /> : tree.map((n) => <ListRow key={n.id} node={n} depth={0} focus={focus} now={now} collapsed={collapsed} toggle={toggle} />)}
      </div>
    </aside>
  );
}

// ---------- Focus ----------

export function FocusPanel() {
  const focus = useStore((s) => s.focus);
  const tree = useStore((s) => s.tree);
  const themes = useStore((s) => s.themes);
  const active = useStore((s) => s.factory!.settings.theme.active);
  const pagesVersion = useVersion("pages");
  const node = findNode(tree, focus);
  const now = useNow();
  const [doc, setDocRaw] = useState("");
  const [docKey, setDocKey] = useState(0);
  const setDoc = (d: string) => {
    setDocRaw(d);
    setDocKey((k) => k + 1);
  };
  const frame = useRef<HTMLIFrameElement>(null);
  const vars = useMemo(() => (themes.find((t) => t.id === active) ?? themes[0])?.vars ?? {}, [themes, active]);

  useEffect(() => {
    let live = true;
    if (!node || node.kind !== "page") {
      setDoc("");
      return;
    }
    api("pages.get", { params: { id: node.id } })
      .then((p) => buildFrameDoc(p.rendered ?? "", vars))
      .then((d) => live && setDoc(d))
      .catch(() => live && setDoc(""));
    return () => {
      live = false;
    };
  }, [node?.id, node?.updatedAt, node?.kind, vars, pagesVersion]);

  // The page-side bridge: only messages from this iframe's own window are accepted.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      if (e.data?.__tsf !== "send" || typeof e.data.text !== "string") return;
      const text = e.data.text.trim().slice(0, 4000);
      if (text) void act(() => api("agent.message", { body: { text, source: "page", label: node?.title ?? "page" } }));
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [node?.title]);

  if (!node) {
    return (
      <main className="pane focus-pane">
        <Empty icon="grid" title="Nothing selected" hint="Pick something from the list, or ask the agent for a page." />
      </main>
    );
  }
  return (
    <main className="pane focus-pane">
      <header className="pane-head">
        <span className="pane-title">{node.title}</span>
        <span className="muted small">made {relativeTime(node.createdAt, now)}{node.updatedAt - node.createdAt > 5000 ? `, changed ${relativeTime(node.updatedAt, now)}` : ""}</span>
      </header>
      {node.kind === "folder" ? (
        <div className="pane-body folder-view">
          {(node.children ?? []).length === 0 && <Empty icon="folder" title="Empty folder" />}
          {(node.children ?? []).map((c) => (
            <button key={c.id} className="folder-card" onClick={() => uiAct({ action: "focus", id: c.id })}>
              <Icon name={c.kind === "folder" ? "folder" : "doc"} />
              <b>{c.title}</b>
              <span className="muted small">{c.description || (c.kind === "folder" ? `${c.children?.length ?? 0} items` : "")}</span>
            </button>
          ))}
        </div>
      ) : (
        // Remount on every new document: a sandboxed frame does not reliably reload when only srcdoc changes.
        doc ? <iframe key={docKey} ref={frame} className="page-frame" title={node.title} sandbox="allow-scripts" srcDoc={doc} /> : <div className="page-frame" />
      )}
    </main>
  );
}

// ---------- Agent ----------

function argHint(args: any): string {
  if (!args || typeof args !== "object") return "";
  const v = args.name ?? args.title ?? args.command ?? args.path ?? args.id ?? args.action ?? "";
  return String(v).slice(0, 60);
}

function RawCall({ call, result }: { call: { id: string; name: string; args: unknown }; result?: TranscriptMessage }) {
  return (
    <div className="raw-call">
      <div className="raw-head"><code>{call.name}</code>{result?.isError && <span className="bad small"> error</span>}</div>
      <pre>{JSON.stringify(call.args, null, 2)}</pre>
      {result && <pre className={result.isError ? "bad" : ""}>{result.text}</pre>}
    </div>
  );
}

function SummaryRow({ s, calls, results, lines }: { s: Summary; calls: Map<string, { id: string; name: string; args: unknown }>; results: Map<string, TranscriptMessage>; lines: number }) {
  const [open, setOpen] = useState(false);
  const names = [...new Set(s.toolNames)];
  return (
    <div className="summary">
      <button className="summary-line" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="spark" className="accent" />
        <span className="summary-text" style={{ WebkitLineClamp: lines }}>{s.text}</span>
        <span className="summary-meta">{names.length === 1 ? names[0] : `${s.callIds.length} calls`} {formatDuration(s.durationMs)}</span>
        <Icon name="chevron" className={`chev ${open ? "open" : ""}`} size={12} />
      </button>
      {open && <div className="summary-calls">{s.callIds.map((id) => (calls.get(id) ? <RawCall key={id} call={calls.get(id)!} result={results.get(id)} /> : null))}</div>}
    </div>
  );
}

function ToolRow({ call, result }: { call: { id: string; name: string; args: unknown }; result?: TranscriptMessage }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="summary">
      <button className="summary-line" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`dot ${result ? (result.isError ? "bad" : "good") : "spin"}`} />
        <code className="accent">{call.name}</code>
        <span className="summary-text muted" style={{ WebkitLineClamp: 1 }}>{argHint(call.args)}</span>
        <Icon name="chevron" className={`chev ${open ? "open" : ""}`} size={12} />
      </button>
      {open && <div className="summary-calls"><RawCall call={call} result={result} /></div>}
    </div>
  );
}

function Thinking({ text, live }: { text: string; live?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="thinking">
      <button className="thinking-head" onClick={() => setOpen(!open)} aria-expanded={open}><Icon name="info" size={12} /> {live ? "Thinking…" : "Thinking"}</button>
      {open && <div className="thinking-body">{text}</div>}
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { cron: "cron", pulse: "pulse", job: "job", page: "from page", subagent: "subagent", cli: "cli", system: "system" };

export function AgentPanel({ inputRef }: { inputRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const messages = useStore((s) => s.messages);
  const summaries = useStore((s) => s.summaries);
  const partial = useStore((s) => s.partial);
  const runningTools = useStore((s) => s.runningTools);
  const notices = useStore((s) => s.notices);
  const factory = useStore((s) => s.factory!);
  const name = factory.identity.name;
  const busy = factory.status.state !== "idle";
  const mode = factory.settings.agent.busyMode;
  const lines = factory.settings.toolSummary.lines;
  const [text, setText] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const history = useRef<{ list: string[]; at: number }>({ list: [], at: -1 });

  const { calls, results, covered } = useMemo(() => {
    const calls = new Map<string, { id: string; name: string; args: unknown }>();
    const results = new Map<string, TranscriptMessage>();
    for (const m of messages) {
      for (const c of m.toolCalls ?? []) calls.set(c.id, c);
      if (m.role === "toolResult" && m.toolCallId) results.set(m.toolCallId, m);
    }
    const covered = new Set(summaries.flatMap((s) => s.callIds));
    return { calls, results, covered };
  }, [messages, summaries]);

  useLayoutEffect(() => {
    if (atBottom && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [messages, summaries, partial, runningTools, notices, atBottom]);

  const send = () => {
    const value = text.trim();
    if (!value) return;
    history.current.list.push(value);
    history.current.at = -1;
    setText("");
    setAtBottom(true);
    void act(() => api("agent.message", { body: { text: value } }));
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (text === "" || history.current.at !== -1)) {
      const h = history.current;
      if (!h.list.length) return;
      e.preventDefault();
      if (e.key === "ArrowUp") h.at = h.at === -1 ? h.list.length - 1 : Math.max(0, h.at - 1);
      else h.at = h.at === -1 || h.at >= h.list.length - 1 ? -1 : h.at + 1;
      setText(h.at === -1 ? "" : h.list[h.at]);
    }
  };

  // Interleave: messages by seq, then the summaries and notices that came after each.
  const items: React.ReactNode[] = [];
  const pendingSummaries = [...summaries];
  const pendingNotices = [...notices];
  const flush = (seq: number) => {
    while (pendingSummaries.length && pendingSummaries[0].afterSeq <= seq) {
      const s = pendingSummaries.shift()!;
      items.push(<SummaryRow key={`s${s.id}`} s={s} calls={calls} results={results} lines={lines} />);
    }
    while (pendingNotices.length && pendingNotices[0].afterSeq <= seq) {
      const n = pendingNotices.shift()!;
      items.push(<div key={`n${n.id}`} className={`notice ${n.level}`}>{n.text}</div>);
    }
  };
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === "user") {
      items.push(
        <div key={m.id} className={`msg user ${m.source !== "engineer" && m.source !== "cli" ? "event" : ""}`}>
          {m.source && SOURCE_LABEL[m.source] && <span className="msg-source"><Icon name={m.source === "cron" ? "clock" : m.source === "pulse" ? "pulse" : "bot"} size={11} /> {SOURCE_LABEL[m.source]}{m.label && m.label !== m.source ? `: ${m.label}` : ""}</span>}
          <div className="bubble">{m.text}</div>
        </div>,
      );
    } else if (m.role === "assistant") {
      const loose = (m.toolCalls ?? []).filter((c) => !covered.has(c.id));
      items.push(
        <div key={m.id} className="msg assistant">
          {m.thinking && <Thinking text={m.thinking} />}
          {m.text && <Markdown text={m.text} />}
          {m.error && <div className="notice error">{m.error}</div>}
          {loose.map((c) => <ToolRow key={c.id} call={c} result={results.get(c.id)} />)}
        </div>,
      );
    }
    // Summaries attach after the tool results they cover: wait until the next non-result message.
    if (messages[i + 1]?.role !== "toolResult") flush(m.seq);
  }
  flush(Infinity);

  const placeholder = busy ? (mode === "steer" ? "Steer the current run" : "Queue for after this run") : `Message ${name || "the agent"}`;

  return (
    <aside className="pane agent-pane" aria-label="Agent">
      <header className="pane-head">
        <span className="pane-title" data-testid="agent-name">{name || "Agent"}</span>
        <button className="ghost" onClick={() => confirm("Start a new session? The current conversation is archived.") && act(() => api("agent.session.new"))}><Icon name="session" /> New session</button>
      </header>
      {factory.settings.navbars.agent.items.length > 0 && <div className={`agent-nav ${factory.settings.navbars.agent.mode}`}><NavItems config={factory.settings.navbars.agent} /></div>}
      <div className="pane-body transcript" ref={scroller} onScroll={(e) => {
        const el = e.currentTarget;
        setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
      }}>
        {items.length === 0 && !busy && <Empty icon="bot" title={name ? `${name} is ready` : "The agent is ready"} hint={factory.mock ? "No model key is set, so replies come from the built-in mock. Add OPENROUTER_API_KEY to .env and restart." : "Always on, one message away."} />}
        {items}
        {busy && (partial.thinking || partial.text) && (
          <div className="msg assistant live">
            {partial.thinking && <Thinking text={partial.thinking} live={!partial.text} />}
            {partial.text && <Markdown text={partial.text} />}
          </div>
        )}
        {runningTools.map((t) => (
          <div key={t.callId} className="summary">
            <div className="summary-line running"><span className="dot spin" /><code className="accent">{t.name}</code><span className="summary-text muted" style={{ WebkitLineClamp: 1 }}>{argHint(t.args)}</span></div>
          </div>
        ))}
        {busy && !partial.text && !partial.thinking && runningTools.length === 0 && <div className="working"><span className="dot spin" /> {factory.status.label}</div>}
      </div>
      {!atBottom && <button className="latest" onClick={() => setAtBottom(true)}><Icon name="down" size={12} /> Latest</button>}
      {factory.queue.length > 0 && (
        <div className="queue">
          {factory.queue.map((q) => (
            <div key={q.id} className="queue-item">
              <span className="muted small">queued{q.source !== "engineer" ? ` · ${q.source}` : ""}</span>
              <span className="queue-text">{q.text}</span>
              <button className="icon-btn" aria-label="Remove from queue" onClick={() => act(() => api("agent.queue.drop", { params: { id: q.id } }))}><Icon name="x" size={12} /></button>
            </div>
          ))}
        </div>
      )}
      <div className="composer">
        <textarea ref={inputRef} className={busy ? "busy" : ""} rows={1} value={text} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        <div className="composer-foot">
          <button className="ghost" onClick={() => openSettings()}><Icon name="lines" /> Settings</button>
          <span className="spacer" />
          {busy && <span className="muted small mode-hint">{mode === "steer" ? "steer" : "queue"} <kbd>{factory.settings.hotkeys["agent-busyMode"]}</kbd></span>}
          <button className="btn" onClick={() => act(() => api("agent.stop"))} disabled={!busy}><Icon name="stop" size={12} /> Stop</button>
          <button className="btn primary" onClick={send} disabled={!text.trim()}><Icon name="send" size={12} /> Send</button>
        </div>
      </div>
    </aside>
  );
}
