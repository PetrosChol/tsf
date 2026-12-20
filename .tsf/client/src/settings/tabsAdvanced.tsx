// Advanced tabs: Cron, Jobs, Subagents, Preferences, Tool Summary, Pulse, Traces, Harness, Theme,
// Animations, Nav Bars, Hotkeys.
import { useEffect, useState } from "react";
import { DEFAULT_SUMMARY_PROMPT, HOTKEY_ACTIONS, NAVBAR_ITEMS, THEME_VARS, formatCost, formatDuration, formatTokens, relativeTime } from "../../../shared/defaults.ts";
import { TIERS } from "../../../shared/types.ts";
import type { CronEntry, ExtensionInfo, Job, NavbarConfig, Preference, SubagentRun, SummaryLine, Tier, Trace } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { comboOf, hotkeyCapture } from "../App.tsx";
import { TierName } from "../navbar.tsx";
import { act, setSetting, useStore, useVersion } from "../store.ts";
import { Empty, Icon, Markdown, Segmented, Toggle, useNow } from "../ui.tsx";
import { Card, TabHead, useLoad } from "./SettingsModal.tsx";

const tierOptions = TIERS.map((t) => ({ value: t, label: t }));
const thinkOptions = (["off", "low", "medium", "high"] as const).map((t) => ({ value: t, label: t }));

// ---------- Cron ----------

export function CronTab() {
  const v = useVersion("cron");
  const [list] = useLoad<CronEntry[]>("cron.list", {}, [v]);
  const [form, setForm] = useState({ name: "", schedule: "every 30m", prompt: "" });
  const [editing, setEditing] = useState<number | null>(null);
  const now = useNow(10000);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void act(async () => {
      if (editing) await api("cron.update", { params: { id: editing }, body: form });
      else await api("cron.create", { body: form });
      setForm({ name: "", schedule: "every 30m", prompt: "" });
      setEditing(null);
    });
  };
  return (
    <>
      <TabHead title="Cron">Prompts on a schedule. Each one arrives in the agent's session when due, whether or not this window is open.</TabHead>
      <Card title={editing ? "Edit cron" : "New cron"}>
        <form onSubmit={save} className="stack">
          <div className="field-row">
            <input aria-label="Cron name" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input aria-label="Cron schedule" placeholder="every 30m · daily · 0 9 * * 1-5" value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })} style={{ maxWidth: 220 }} />
          </div>
          <textarea aria-label="Cron prompt" rows={3} placeholder="What the agent should do each time" value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} />
          <div className="btn-row end">
            {editing && <button type="button" className="ghost" onClick={() => {
              setEditing(null);
              setForm({ name: "", schedule: "every 30m", prompt: "" });
            }}>Cancel</button>}
            <button className="btn primary" type="submit" disabled={!form.name.trim() || !form.prompt.trim()}>{editing ? "Save" : "Add cron"}</button>
          </div>
        </form>
      </Card>
      {list?.length === 0 && <Empty icon="clock" title="No cron prompts yet" hint={'Ask the agent: "every weekday at 9, summarize yesterday\'s signups on a page".'} />}
      {list?.map((c) => (
        <Card key={c.id} title={c.name} hint={c.schedule} right={<Toggle on={c.enabled} label={`Cron ${c.name}`} onChange={(enabled) => act(() => api("cron.update", { params: { id: c.id }, body: { enabled } }))} />}>
          <p className="pre-wrap">{c.prompt}</p>
          <div className="btn-row">
            <span className="muted small grow">{c.lastRun ? `last ran ${relativeTime(c.lastRun, now)}` : "never ran"}{c.enabled && c.nextRun ? ` · next in ${formatDuration(Math.max(0, c.nextRun - now))}` : ""}</span>
            <button className="ghost" onClick={() => act(() => api("cron.run", { params: { id: c.id } }))}>Run now</button>
            <button className="ghost" onClick={() => {
              setEditing(c.id);
              setForm({ name: c.name, schedule: c.schedule, prompt: c.prompt });
            }}>Edit</button>
            <button className="ghost danger" onClick={() => confirm(`Delete cron "${c.name}"?`) && act(() => api("cron.delete", { params: { id: c.id } }))}>Delete</button>
          </div>
        </Card>
      ))}
    </>
  );
}

// ---------- Jobs ----------

export function JobsTab() {
  const v = useVersion("job");
  const [list] = useLoad<Job[]>("jobs.list", {}, [v]);
  const [open, setOpen] = useState<string | null>(null);
  const [detail] = useLoad<Job & { log: string }>(open ? "jobs.get" : "jobs.list", open ? { params: { id: open }, query: { tail: 200 } } : {}, [open, v]);
  const [form, setForm] = useState({ name: "", command: "" });
  const now = useNow(5000);
  return (
    <>
      <TabHead title="Jobs">Long-running background work: shell commands or agent tasks. Jobs keep their status and logs across server restarts.</TabHead>
      <Card title="Run a shell job">
        <form className="field-row" onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await api("jobs.run", { body: { name: form.name, kind: "shell", command: form.command } });
            setForm({ name: "", command: "" });
          });
        }}>
          <input aria-label="Job name" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={{ maxWidth: 180 }} />
          <input aria-label="Job command" placeholder="Command, run in the workspace" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
          <button className="btn primary" type="submit" disabled={!form.name.trim() || !form.command.trim()}>Run</button>
        </form>
      </Card>
      {list?.length === 0 && <Empty icon="briefcase" title="No jobs yet" hint={'Ask the agent: "run the test suite as a job and tell me when it ends".'} />}
      {list?.map((j) => (
        <div key={j.id} className={`run-row ${open === j.id ? "open" : ""}`}>
          <button className="run-line" onClick={() => setOpen(open === j.id ? null : j.id)}>
            <Icon name="briefcase" className="accent" />
            <b>{j.name}</b>
            <code>{j.id}</code>
            <span className={`status-tag ${j.status}`}>{j.status}</span>
            <span className="muted small">{j.kind}</span>
            <span className="grow" />
            <span className="muted small">{j.startedAt ? relativeTime(j.startedAt, now) : ""}</span>
          </button>
          {open === j.id && detail && "log" in detail && (
            <div className="run-detail">
              <p className="muted small">{j.spec.command ?? j.spec.task}{j.exitCode !== null ? ` · exit ${j.exitCode}` : ""}{j.restartOnBoot ? " · restarts on boot" : ""}{j.notify ? " · notifies the agent" : ""}</p>
              <pre className="log">{detail.log || "(no output yet)"}</pre>
              {(j.status === "running" || j.status === "queued") && <button className="btn" onClick={() => act(() => api("jobs.stop", { params: { id: j.id } }))}><Icon name="stop" size={12} /> Stop</button>}
            </div>
          )}
        </div>
      ))}
    </>
  );
}

// ---------- Subagents ----------

function SubagentDetail({ id, version, onClose }: { id: string; version: number; onClose: () => void }) {
  const [r] = useLoad<SubagentRun>("subagents.get", { params: { id } }, [id, version]);
  if (!r) return null;
  const used = r.startedAt ? (r.endedAt ?? Date.now()) - r.startedAt : 0;
  const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;
  return (
    <section className="card run-open">
      <div className="card-head">
        <span><Icon name="fork" className="accent" /> <b>{r.name}</b> <code>{r.id}</code> <span className={`status-tag ${r.status}`}>{r.status}</span></span>
        <span className="btn-row">
          {(r.status === "running" || r.status === "queued") && <button className="btn" onClick={() => act(() => api("subagents.stop", { params: { id } }))}>Stop</button>}
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </span>
      </div>
      <p className="muted">
        {formatCost(r.cost)} of {formatCost(r.budgetUsd)} spent ({pct(r.cost, r.budgetUsd)}), {formatDuration(used)} of {formatDuration(r.timeLimitSeconds * 1000)} used ({pct(used, r.timeLimitSeconds * 1000)}). Extensions {r.extensions.join(", ")}, tools {r.tools.join(", ")}.
      </p>
      <div className="label">Specialization</div>
      <div className="box">{r.specialization}</div>
      <div className="label">Task</div>
      <div className="box"><Markdown text={r.task} /></div>
      <div className="label">Answer</div>
      <div className="box">{r.answer ? <Markdown text={r.answer} /> : <span className="muted">Nothing yet.</span>}</div>
      {r.calls.length > 0 && (
        <>
          <div className="label">Tool calls</div>
          {r.calls.map((c, i) => (
            <details key={i} className="item-details">
              <summary><code>{c.name}</code> <span className="muted small">{formatDuration(c.durationMs)}{c.isError ? " · error" : ""}</span></summary>
              <pre>{JSON.stringify(c.args, null, 2)}</pre>
              <pre>{c.result}</pre>
            </details>
          ))}
        </>
      )}
    </section>
  );
}

export function SubagentsTab() {
  const v = useVersion("subagent");
  const d = useStore((s) => s.factory!.settings.subagents.defaults);
  const [data] = useLoad<{ runs: SubagentRun[]; running: number }>("subagents.list", {}, [v]);
  const [open, setOpen] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [form, setForm] = useState({ name: "", task: "" });
  const now = useNow(5000);
  const num = (path: string, value: string) => {
    const n = Number(value);
    if (value !== "" && Number.isFinite(n) && n > 0) void setSetting(path, n);
  };
  return (
    <>
      <TabHead title="Subagents" action={<button className="btn primary" onClick={() => setStarting(!starting)}><Icon name="fork" /> Start a subagent</button>}>
        One-off agents for one task each, with their own tier, prompt and tools, inside a budget code enforces. {data?.running ?? 0} running.
      </TabHead>
      {starting && (
        <Card title="Start a subagent" hint="Uses the defaults below">
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const run = await api("subagents.run", { body: form });
              setForm({ name: "", task: "" });
              setStarting(false);
              setOpen(run.id);
            });
          }}>
            <input aria-label="Subagent name" placeholder="Name, e.g. Changelog reader" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <textarea aria-label="Subagent task" rows={4} placeholder="The task: purpose, steps, and what a finished answer looks like" value={form.task} onChange={(e) => setForm({ ...form, task: e.target.value })} />
            <div className="btn-row end"><button className="btn primary" type="submit" disabled={!form.task.trim()}>Start</button></div>
          </form>
        </Card>
      )}
      <Card title="Defaults" hint="When a call leaves a field out">
        <div className="field-row"><span className="field-label">Tier</span><Segmented label="Default tier" options={tierOptions} value={d.tier} onChange={(t) => setSetting("subagents.defaults.tier", t)} /></div>
        <div className="field-row"><span className="field-label">Thinking</span><Segmented label="Default thinking" options={thinkOptions} value={d.thinking as "off"} onChange={(t) => setSetting("subagents.defaults.thinking", t)} /></div>
        <div className="field-row">
          <span className="field-label">Budget</span>
          <span className="muted">$</span>
          <input className="num" aria-label="Default budget in dollars" key={`b${d.budgetUsd}`} defaultValue={d.budgetUsd} inputMode="decimal" onBlur={(e) => num("subagents.defaults.budgetUsd", e.target.value)} />
          <input className="num" aria-label="Default minutes" key={`m${d.minutes}`} defaultValue={d.minutes} inputMode="numeric" onBlur={(e) => num("subagents.defaults.minutes", e.target.value)} />
          <span className="muted">minutes &nbsp; up to</span>
          <input className="num" aria-label="Maximum at once" key={`c${d.maxConcurrent}`} defaultValue={d.maxConcurrent} inputMode="numeric" onBlur={(e) => num("subagents.defaults.maxConcurrent", e.target.value)} />
          <span className="muted">at once</span>
        </div>
      </Card>
      {data?.runs.length === 0 && <Empty icon="fork" title="No subagents yet" hint={'Ask the agent: "start three Lightweight subagents to compare these libraries in parallel, 10 cents each".'} />}
      {data?.runs.map((r) => (
        <div key={r.id} className={`run-row ${open === r.id ? "open" : ""}`}>
          <button className="run-line" onClick={() => setOpen(open === r.id ? null : r.id)} data-subagent={r.id}>
            <Icon name="fork" className={r.status === "running" ? "accent" : "good"} />
            <b>{r.name}</b>
            <span className="badge"><Icon name="bot" size={11} /> <TierName tier={r.tier} /></span>
            <span className="badge"><Icon name="bot" size={11} /> {r.origin === "engineer" ? "You" : r.origin === "job" ? "Job" : "Agent"}</span>
            <span className="grow" />
            <span className="spend-bar" title={`${formatCost(r.cost)} of ${formatCost(r.budgetUsd)}`}><span style={{ width: `${Math.min(100, Math.max(2, (r.cost / r.budgetUsd) * 100))}%` }} /></span>
            <span className="mono">{formatCost(r.cost)}</span>
            <span className="muted small">{relativeTime(r.createdAt, now)}</span>
          </button>
        </div>
      ))}
      {open && <SubagentDetail id={open} version={v} onClose={() => setOpen(null)} />}
    </>
  );
}

// ---------- Preferences ----------

export function PreferencesTab() {
  const v = useVersion("preferences");
  const [list] = useLoad<Preference[]>("preferences.list", {}, [v]);
  const [form, setForm] = useState({ text: "", category: "general" });
  return (
    <>
      <TabHead title="Preferences">Things you want the agent to remember about how you work. Enabled ones are part of its prompt; it can add and change them too.</TabHead>
      <Card title="New preference">
        <form className="field-row" onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await api("preferences.create", { body: form });
            setForm({ text: "", category: form.category });
          });
        }}>
          <input aria-label="Preference category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} style={{ maxWidth: 130 }} />
          <input aria-label="Preference text" placeholder="e.g. Use tables, not paragraphs, for comparisons" maxLength={500} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          <button className="btn primary" type="submit" disabled={!form.text.trim()}>Add</button>
        </form>
      </Card>
      {list?.length === 0 && <Empty icon="heart" title="No preferences yet" hint="Tell the agent how you like things done and it will save it here." />}
      {list?.map((p) => (
        <div key={p.id} className="item-row boxed">
          <span className="badge">{p.category}</span>
          <div className="grow">{p.text}</div>
          <button className="icon-btn" aria-label="Edit preference" onClick={() => {
            const text = prompt("Preference", p.text);
            if (text?.trim()) void act(() => api("preferences.update", { params: { id: p.id }, body: { text } }));
          }}><Icon name="edit" /></button>
          <button className="icon-btn" aria-label="Delete preference" onClick={() => act(() => api("preferences.delete", { params: { id: p.id } }))}><Icon name="trash" /></button>
          <Toggle on={p.enabled} label={`Preference ${p.id}`} onChange={(enabled) => act(() => api("preferences.update", { params: { id: p.id }, body: { enabled } }))} />
        </div>
      ))}
    </>
  );
}

// ---------- Tool Summary ----------

export function ToolSummaryTab() {
  const ts = useStore((s) => s.factory!.settings.toolSummary);
  const v = useVersion("traces");
  const [recent] = useLoad<{ lines: SummaryLine[]; total: number }>("summaries.list", { query: { limit: 12 } }, [v]);
  const [draft, setDraft] = useState(ts.prompt);
  const now = useNow();
  useEffect(() => setDraft(ts.prompt), [ts.prompt]);
  return (
    <>
      <TabHead title="Tool Summary" action={<Toggle on={ts.enabled} label="Tool summary" onChange={(v2) => setSetting("toolSummary.enabled", v2)} />}>
        A fast model sums up the agent's tool calls in one line in the agent panel. Click a line to see the calls under it.
      </TabHead>
      <Card>
        <div className="field-row"><span className="field-label">Every</span><Segmented label="Summarize every" options={[1, 2, 3, 5, 10].map((n) => ({ value: n, label: `${n} call${n > 1 ? "s" : ""}` }))} value={ts.every} onChange={(n) => setSetting("toolSummary.every", n)} /></div>
        <div className="field-row"><span className="field-label">Lines</span><Segmented label="Visible lines" options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} value={ts.lines} onChange={(n) => setSetting("toolSummary.lines", n)} /></div>
        <div className="field-row"><span className="field-label">Tier</span><Segmented label="Summary tier" options={tierOptions} value={ts.tier} onChange={(t) => setSetting("toolSummary.tier", t)} /></div>
        <div className="field-row"><span className="field-label">Thinking</span><Segmented label="Summary thinking" options={thinkOptions} value={ts.thinking as "off"} onChange={(t) => setSetting("toolSummary.thinking", t)} /></div>
      </Card>
      <Card title="Prompt" hint={<button className="ghost small-btn" onClick={() => setDraft(DEFAULT_SUMMARY_PROMPT)}>Default prompt</button>} right={<span className={`muted small ${draft.length > 4000 ? "bad" : ""}`}>{draft.length} of 4000</span>}>
        <textarea className="code-area" aria-label="Summary prompt" rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="btn-row end"><button className="btn primary" disabled={draft === ts.prompt || draft.length > 4000 || !draft.trim()} onClick={() => setSetting("toolSummary.prompt", draft)}>Save</button></div>
      </Card>
      <Card title="Recent lines" right={<span className="muted small">All summaries <b className="mono">{formatCost(recent?.total ?? 0)}</b></span>}>
        {recent?.lines.length === 0 && <p className="muted">No summaries yet.</p>}
        {recent?.lines.map((l) => (
          <div key={l.id} className="recent-line">
            <span className="muted small">{relativeTime(l.createdAt, now)}</span>
            <span className="grow">{l.text}</span>
            <span className="muted mono">{l.cost ? `$${l.cost.toFixed(6)}` : "$0"}</span>
          </div>
        ))}
      </Card>
    </>
  );
}

// ---------- Pulse ----------

export function PulseTab() {
  const p = useStore((s) => s.factory!.settings.pulse);
  const nextAt = useStore((s) => s.factory!.pulse.nextAt);
  const [draft, setDraft] = useState(p.prompt);
  const now = useNow(5000);
  useEffect(() => setDraft(p.prompt), [p.prompt]);
  return (
    <>
      <TabHead title="Pulse" action={<Toggle on={p.enabled} label="Pulse" onChange={(v) => setSetting("pulse.enabled", v)} />}>
        A regular wake-up that makes the agent proactive: when it is idle, it reviews its mission, jobs and unfinished work without being asked.
      </TabHead>
      <Card>
        <div className="field-row">
          <span className="field-label">Every</span>
          <Segmented label="Pulse interval" options={[5, 15, 30, 60, 240].map((n) => ({ value: n, label: n < 60 ? `${n}m` : `${n / 60}h` }))} value={p.minutes} onChange={(n) => setSetting("pulse.minutes", n)} />
          <span className="grow" />
          <span className="muted small">{p.enabled && nextAt ? `next in ${formatDuration(Math.max(0, nextAt - now))}` : "off"}</span>
          <button className="btn" onClick={() => act(() => api("pulse.fire"))}><Icon name="pulse" /> Pulse now</button>
        </div>
        <p className="muted small">A pulse is skipped while the agent is busy or has queued messages, and when the daily spend cap is reached.</p>
      </Card>
      <Card title="Pulse prompt">
        <textarea className="code-area" aria-label="Pulse prompt" rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="btn-row end"><button className="btn primary" disabled={draft === p.prompt || !draft.trim()} onClick={() => setSetting("pulse.prompt", draft)}>Save</button></div>
      </Card>
    </>
  );
}

// ---------- Traces ----------

const KINDS = ["", "turn", "tool", "summary", "subagent", "cron", "job", "pulse", "compaction", "self_change", "image", "classifier", "error"];

export function TracesTab() {
  const v = useVersion("traces");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [list] = useLoad<Trace[]>("traces.list", { query: { kind, q, limit: 150 } }, [v, kind, q]);
  const [stats] = useLoad<{ byKind: { kind: string; count: number; cost: number }[]; total: { count: number; cost: number; tokensIn: number; tokensOut: number }; today: number }>("traces.stats", {}, [v]);
  const [open, setOpen] = useState<number | null>(null);
  const [detail] = useLoad<Trace>(open ? "traces.get" : "traces.stats", open ? { params: { id: open } } : {}, [open]);
  const cap = useStore((s) => s.factory!.settings.limits.maxDailySpendUsd);
  const now = useNow();
  return (
    <>
      <TabHead title="Traces">Everything the factory did, measured: turns, tool calls, summaries, subagents, cron, jobs, pulses and the agent's changes to itself.</TabHead>
      {stats && (
        <div className="stat-grid">
          <div className="stat"><div className="muted small">Traces</div><b>{stats.total.count}</b></div>
          <div className="stat"><div className="muted small">Tokens in / out</div><b>{formatTokens(stats.total.tokensIn)} / {formatTokens(stats.total.tokensOut)}</b></div>
          <div className="stat"><div className="muted small">Total cost</div><b>{formatCost(stats.total.cost)}</b></div>
          <div className="stat"><div className="muted small">Today, of ${cap} cap</div><b>{formatCost(stats.today)}</b></div>
        </div>
      )}
      <div className="tools-bar">
        <label className="search"><Icon name="search" /><input aria-label="Search traces" placeholder="Search traces" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <select aria-label="Trace kind" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k} value={k}>{k || "all kinds"}</option>)}</select>
      </div>
      {list?.length === 0 && <Empty icon="spark" title="No traces match" />}
      <div className="trace-list">
        {list?.map((t) => (
          <div key={t.id}>
            <button className={`trace-row ${open === t.id ? "open" : ""}`} onClick={() => setOpen(open === t.id ? null : t.id)}>
              <span className="muted small">{relativeTime(t.createdAt, now)}</span>
              <span className={`status-tag kind-${t.kind}`}>{t.kind}</span>
              <span className="trace-title">{t.title}</span>
              <span className="muted small mono">{t.durationMs ? formatDuration(t.durationMs) : ""}</span>
              <span className="muted small mono">{t.tokensIn || t.tokensOut ? `${formatTokens(t.tokensIn)}/${formatTokens(t.tokensOut)}` : ""}</span>
              <span className="small mono">{t.cost ? formatCost(t.cost) : ""}</span>
            </button>
            {open === t.id && detail && "data" in detail && <pre className="log">{JSON.stringify(detail.data, null, 2)}</pre>}
          </div>
        ))}
      </div>
    </>
  );
}

// ---------- Harness ----------

export function HarnessTab() {
  const harness = useStore((s) => s.factory!.settings.harness);
  const [list] = useLoad<ExtensionInfo[]>("harness.list", {}, [harness]);
  return (
    <>
      <TabHead title="Harness">The extensions that create your harness live in <code>harness_engineering/</code>.</TabHead>
      {list?.map((e) => (
        <section key={e.id} className={`card ${e.enabled ? "" : "off"}`} data-extension={e.id}>
          <div className="card-head">
            <span><b>{e.name}</b> <code>{e.id}</code></span>
            {e.locked ? <span className="muted" title="Always on"><Icon name="lock" /></span> : <Toggle on={e.enabled} label={`Extension ${e.name}`} onChange={(v) => setSetting(`harness.${e.id}.enabled`, v)} />}
          </div>
          <p className="muted">{e.description}</p>
          {e.tools.length > 0 && <div className="chips">{e.tools.map((t) => <code key={t}>{t}</code>)}</div>}
        </section>
      ))}
    </>
  );
}

// ---------- Theme ----------

export function ThemeTab() {
  const themes = useStore((s) => s.themes);
  const active = useStore((s) => s.factory!.settings.theme.active);
  const current = themes.find((t) => t.id === active);
  const [name, setName] = useState("");
  return (
    <>
      <TabHead title="Theme">Colours for the whole app, pages included. The agent can create and switch themes too.</TabHead>
      <div className="theme-grid">
        {themes.map((t) => (
          <div key={t.id} className={`theme-card ${t.id === active ? "selected" : ""}`}>
            <button className="theme-pick" onClick={() => act(() => api("themes.set", { params: { id: t.id } }))} aria-pressed={t.id === active} data-theme={t.id}>
              <span className="swatches">{["bg", "panel", "accent", "text", "muted"].map((k) => <span key={k} style={{ background: t.vars[k] }} />)}</span>
              <b>{t.name}</b>
              <span className="muted small">{t.builtin ? "built in" : "custom"}</span>
            </button>
            {!t.builtin && <button className="icon-btn" aria-label={`Delete theme ${t.name}`} onClick={() => confirm(`Delete theme "${t.name}"?`) && act(() => api("themes.delete", { params: { id: t.id } }))}><Icon name="trash" /></button>}
          </div>
        ))}
      </div>
      <Card title="New theme" hint="Starts as a copy of the current one">
        <form className="field-row" onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            const t = await api("themes.create", { body: { name, vars: current?.vars ?? {} } });
            await api("themes.set", { params: { id: t.id } });
            setName("");
          });
        }}>
          <input aria-label="Theme name" placeholder="Theme name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" type="submit" disabled={!name.trim()}>Create</button>
        </form>
      </Card>
      {current && !current.builtin && (
        <Card title={`Edit ${current.name}`}>
          <div className="var-grid">
            {THEME_VARS.map((k) => (
              <label key={k} className="var-row">
                <input type="color" aria-label={`Colour ${k}`} value={/^#[0-9a-f]{6}$/i.test(current.vars[k]) ? current.vars[k] : "#000000"} onChange={(e) => act(() => api("themes.update", { params: { id: current.id }, body: { vars: { [k]: e.target.value } } }))} />
                <code>{k}</code>
                <span className="muted small mono">{current.vars[k]}</span>
              </label>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}

// ---------- Animations ----------

export function AnimationsTab() {
  const a = useStore((s) => s.factory!.settings.animations);
  return (
    <>
      <TabHead title="Animations">Motion that tells you what the agent is doing at a glance.</TabHead>
      <div className="item-row boxed"><div className="grow"><b>Working indicator</b><div className="muted small">The status chip and logo animate while the agent is running.</div></div><Toggle on={a.working} label="Working indicator" onChange={(v) => setSetting("animations.working", v)} /></div>
      <div className="item-row boxed"><div className="grow"><b>Crown pulse</b><div className="muted small">The logo flashes when a pulse fires.</div></div><Toggle on={a.crownPulse} label="Crown pulse" onChange={(v) => setSetting("animations.crownPulse", v)} /></div>
      <p className="muted small">Both are switched off automatically when your system asks for reduced motion.</p>
    </>
  );
}

// ---------- Nav Bars ----------

function NavEditor({ which, title, hint }: { which: "global" | "agent"; title: string; hint: string }) {
  const nav = useStore((s) => s.factory!.settings.navbars[which]);
  const save = (patch: Partial<NavbarConfig>) => setSetting(`navbars.${which}`, { ...nav, ...patch });
  const move = (id: string, delta: number) => {
    const items = [...nav.items];
    const i = items.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    void save({ items });
  };
  return (
    <Card title={title} hint={hint}>
      <div className="field-row">
        <span className="field-label">Mode</span>
        <Segmented label={`${title} mode`} options={[{ value: "small", label: "Small" }, { value: "full", label: "Full width" }]} value={nav.mode} onChange={(mode) => save({ mode })} />
        {which === "global" && (
          <>
            <span className="field-label">Side</span>
            <Segmented label={`${title} side`} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} value={nav.side} onChange={(side) => save({ side })} />
          </>
        )}
      </div>
      {NAVBAR_ITEMS.map((it) => {
        const on = nav.items.includes(it.id);
        return (
          <div key={it.id} className="item-row">
            <div className="grow">{it.label}{on && <span className="muted small"> · position {nav.items.indexOf(it.id) + 1}</span>}</div>
            {on && <button className="icon-btn" aria-label={`Move ${it.label} earlier`} onClick={() => move(it.id, -1)}><Icon name="up" /></button>}
            {on && <button className="icon-btn" aria-label={`Move ${it.label} later`} onClick={() => move(it.id, 1)}><Icon name="down" /></button>}
            <Toggle on={on} label={`${title}: ${it.label}`} onChange={(v) => save({ items: v ? [...nav.items, it.id] : nav.items.filter((x) => x !== it.id) })} />
          </div>
        );
      })}
    </Card>
  );
}

export function NavBarsTab() {
  return (
    <>
      <TabHead title="Nav Bars">What the bars show, on which side, and how much room they take.</TabHead>
      <NavEditor which="global" title="Global nav bar" hint="The bar at the top of the app" />
      <NavEditor which="agent" title="Agent nav bar" hint="The bar under the agent's name" />
    </>
  );
}

// ---------- Hotkeys ----------

function pretty(combo: string): React.ReactNode {
  const mac = navigator.platform.toLowerCase().includes("mac");
  return combo.split("+").map((p, i) => <kbd key={i}>{p === "mod" ? (mac ? "Cmd" : "Ctrl") : p.length === 1 ? p.toUpperCase() : p}</kbd>);
}

export function HotkeysTab() {
  const hotkeys = useStore((s) => s.factory!.settings.hotkeys);
  const [capturing, setCapturing] = useState<string | null>(null);

  useEffect(() => {
    if (!capturing) return;
    hotkeyCapture.active = true;
    const onKey = (e: KeyboardEvent) => {
      if (["Shift", "Control", "Meta", "Alt"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      setCapturing(null);
      if (e.key !== "Escape") void setSetting(`hotkeys.${capturing}`, comboOf(e));
    };
    addEventListener("keydown", onKey, true);
    return () => {
      hotkeyCapture.active = false;
      removeEventListener("keydown", onKey, true);
    };
  }, [capturing]);

  return (
    <>
      <TabHead title="Hotkeys">
        Keys without {navigator.platform.toLowerCase().includes("mac") ? "Cmd" : "Ctrl"} work when the message box does not have focus. Press <kbd>{hotkeys["agent-focus"]}</kbd> to jump into it and <kbd>Esc</kbd> to leave. Edit changes a combo.
      </TabHead>
      {(["Panels", "Agent", "Settings"] as const).map((group) => (
        <div key={group}>
          <div className="group-label">{group}</div>
          <div className="hotkey-grid">
            {HOTKEY_ACTIONS.filter((a) => a.group === group).map((a) => (
              <div key={a.id} className="hotkey-row" data-hotkey={a.id}>
                <span className="grow">{a.label}</span>
                {a.fixed ? (
                  <span className="keys">{a.id === "page-open" ? <><kbd>1</kbd> to <kbd>9</kbd></> : <kbd>↑↓</kbd>}</span>
                ) : capturing === a.id ? (
                  <span className="accent small">Press a key… (Esc cancels)</span>
                ) : (
                  <>
                    <span className="keys">{pretty(hotkeys[a.id] ?? a.combo)}</span>
                    <button className="ghost small-btn" onClick={() => setCapturing(a.id)} aria-label={`Edit hotkey: ${a.label}`}>Edit</button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="btn-row"><button className="ghost" onClick={() => act(() => api("settings.reset", { body: { path: "hotkeys" } }))}>Reset all to defaults</button></div>
    </>
  );
}

// Re-exported so the unused-type check stays quiet when a tab is removed during configure.
export type { Tier };
