// Essentials and the Core Four: Agent settings, Context, Model, Prompt, Tools.
import { useEffect, useState } from "react";
import { formatTokens } from "../../../shared/defaults.ts";
import { TIERS } from "../../../shared/types.ts";
import type { Thinking, ToolInfo } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { TierName } from "../navbar.tsx";
import { act, setSetting, setState, useStore, useVersion } from "../store.ts";
import { ContextBar, Icon, Segmented, Toggle } from "../ui.tsx";
import { Card, TabHead, useLoad } from "./SettingsModal.tsx";

function ContextCard({ editable }: { editable?: boolean }) {
  const context = useStore((s) => s.factory!.context);
  const c = useStore((s) => s.factory!.settings.context);
  return (
    <ContextBar used={context.used} window={context.window} background={Math.min(c.backgroundAt, context.window)} blocking={Math.min(c.blockingAt, context.window)}
      onChange={editable ? (which, value) => void setSetting(`context.${which}`, value) : undefined} />
  );
}

function TierList() {
  const s = useStore((x) => x.factory!.settings);
  const price = (n: number) => `$${+n.toFixed(3)}`;
  return (
    <div className="tier-list" role="radiogroup" aria-label="Model tier">
      {TIERS.map((t) => {
        const m = s.models.stack[t];
        const selected = s.agent.tier === t;
        return (
          <button key={t} role="radio" aria-checked={selected} className={`tier-row ${selected ? "selected" : ""}`} onClick={() => setSetting("agent.tier", t)}>
            <span className={`tier-badge ${t.startsWith("S") ? "solid" : t === "A" || t === "B" ? "line" : "dim"}`}><Icon name="bot" size={13} /></span>
            <TierName tier={t} full={s.models.fullNames} />
            <span className="tier-meta">
              <span>{formatTokens(m.context)} context</span>
              <span className="muted">{price(m.inPrice)} in {price(m.outPrice)} out</span>
            </span>
            <span className="tier-check">{selected ? <Icon name="check" className="accent" /> : null}</span>
          </button>
        );
      })}
    </div>
  );
}

function ModelCard() {
  const s = useStore((x) => x.factory!.settings);
  const levels: Thinking[] = ["off", "low", "high", "max"];
  return (
    <Card title={<><Icon name="bot" className="accent" /> Model tier</>} right={<label className="inline-toggle">Full Model Names <Toggle on={s.models.fullNames} onChange={(v) => setSetting("models.fullNames", v)} label="Full model names" /></label>}>
      <div className="field-row">
        <span className="field-label">Thinking</span>
        <Segmented label="Thinking" options={levels.map((v) => ({ value: v, label: v }))} value={s.agent.thinking === "medium" ? "high" : s.agent.thinking} onChange={(v) => setSetting("agent.thinking", v)} />
      </div>
      <TierList />
      <p className="muted small">Grades map to models in <code>.tsf/settings.json</code> under <code>models.stack</code>.</p>
    </Card>
  );
}

export function AgentTab() {
  const mode = useStore((s) => s.factory!.settings.agent.busyMode);
  const name = useStore((s) => s.factory!.identity.name);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  return (
    <>
      <TabHead title="Agent settings">What the agent runs on now. Changes apply from its next request.</TabHead>
      <Card title={<><Icon name="brain" className="accent" /> Context</>} right={<button className="ghost" onClick={() => setState({ settingsTab: "context" })}><Icon name="compress" /> Compaction</button>}>
        <ContextCard />
      </Card>
      <ModelCard />
      <Card title="Name" hint="Shown in the agent panel, the message box and the top bar">
        <form className="field-row" onSubmit={(e) => {
          e.preventDefault();
          void act(() => api("identity.set", { body: { name: draft } }));
        }}>
          <input aria-label="Agent name" value={draft} maxLength={40} placeholder="One to three words" onChange={(e) => setDraft(e.target.value)} />
          <button className="btn" type="submit" disabled={draft.trim() === name}>Save</button>
        </form>
      </Card>
      <Card title="When busy" hint="What a new message does while the agent is working">
        <Segmented label="Busy mode" options={[{ value: "steer", label: "Steer the run" }, { value: "queue", label: "Queue for after" }]} value={mode} onChange={(v) => setSetting("agent.busyMode", v)} />
      </Card>
    </>
  );
}

export function ContextTab() {
  const on = useStore((s) => s.factory!.settings.context.compaction);
  const window = useStore((s) => s.factory!.context.window);
  const compacting = useStore((s) => s.factory!.context.compacting);
  return (
    <>
      <TabHead title="Context">What the agent holds in mind: its {formatTokens(window)} token window, and when it summarizes to make room.</TabHead>
      <Card title="Context window">
        <ContextCard editable />
        <p className="muted small">A summary starts in the background at the accent marker while the agent keeps working. At the white marker the next request waits for it. Drag either marker, or focus one and use the arrow keys.</p>
      </Card>
      <Card title="Compaction" right={<Toggle on={on} onChange={(v) => setSetting("context.compaction", v)} label="Automatic compaction" />}>
        <p className="muted">Automatic compaction is {on ? "on" : "off"}.{compacting ? " A summary is being written now." : ""}</p>
        <div className="btn-row">
          <button className="btn" onClick={() => act(() => api("agent.compact"))}><Icon name="compress" /> Compact now</button>
          <button className="ghost" onClick={() => confirm("Start a new context? The current conversation is archived.") && act(() => api("agent.session.new"))}><Icon name="refresh" /> New context</button>
        </div>
      </Card>
    </>
  );
}

export function ModelTab() {
  const image = useStore((s) => s.factory!.settings.models.image);
  const mock = useStore((s) => s.factory!.mock);
  const [draft, setDraft] = useState(image.model);
  return (
    <>
      <TabHead title="Model">Which model answers, and how hard it thinks. Use the cheapest tier that does the job.</TabHead>
      {mock && <div className="notice info">No provider key was found, so the agent is running on the built-in mock. Add <code>OPENROUTER_API_KEY</code> to <code>.env</code> and restart the server.</div>}
      <ModelCard />
      <Card title="Image model" hint="Used by image_create and image_edit">
        <form className="field-row" onSubmit={(e) => {
          e.preventDefault();
          void setSetting("models.image", { ...image, model: draft.trim() });
        }}>
          <span className="field-label">{image.provider}</span>
          <input aria-label="Image model id" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button className="btn" type="submit" disabled={draft.trim() === image.model || !draft.trim()}>Save</button>
        </form>
      </Card>
    </>
  );
}

interface PromptParts {
  system: string;
  snippets: { id: string; name: string; text: string; enabled: boolean }[];
  extensions: { id: string; name: string; text: string }[];
  custom: { id: string; text: string }[];
}

export function PromptTab() {
  const v = useVersion("prompt");
  const settings = useStore((s) => s.factory!.settings.prompt);
  const [parts, reload] = useLoad<PromptParts>("prompt.system.get", {}, [v, settings]);
  const [system, setSystem] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [snippet, setSnippet] = useState({ name: "", text: "" });
  const [preview, setPreview] = useState<{ text: string; chars: number } | null>(null);
  useEffect(() => {
    if (parts && system === null) setSystem(parts.system);
  }, [parts, system]);
  if (!parts) return <TabHead title="Prompt" />;
  return (
    <>
      <TabHead title="Prompt" action={<button className="btn" onClick={async () => setPreview(preview ? null : (await act(() => api("prompt.preview"))) ?? null)}><Icon name="eye" /> {preview ? "Hide" : "Preview"} assembled prompt</button>}>
        What the agent is told before every request: the system prompt, snippets, extension prompts, then your custom prompts.
      </TabHead>
      {preview && <Card title="Assembled prompt" hint={`${preview.chars} characters`}><pre className="prompt-preview">{preview.text}</pre></Card>}
      <Card title="System prompt" hint="SYSTEM_PROMPT.md" right={<button className="btn" disabled={system === parts.system} onClick={() => act(async () => {
        await api("prompt.system.put", { body: { text: system } });
        reload();
      })}>Save</button>}>
        <textarea className="code-area" aria-label="System prompt" rows={12} value={system ?? ""} onChange={(e) => setSystem(e.target.value)} />
      </Card>
      <Card title="Snippets" hint="Short rules you can switch on and off">
        {parts.snippets.map((sn) => (
          <div key={sn.id} className="item-row">
            <div className="grow"><b>{sn.name}</b><div className="muted small">{sn.text}</div></div>
            <button className="icon-btn" aria-label={`Delete snippet ${sn.name}`} onClick={() => act(() => api("prompt.snippets.delete", { params: { id: sn.id } }))}><Icon name="trash" /></button>
            <Toggle on={sn.enabled} label={`Snippet ${sn.name}`} onChange={(enabled) => act(() => api("prompt.snippets.update", { params: { id: sn.id }, body: { enabled } }))} />
          </div>
        ))}
        <form className="field-row" onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await api("prompt.snippets.create", { body: { kind: "snippet", ...snippet } });
            setSnippet({ name: "", text: "" });
          });
        }}>
          <input aria-label="Snippet name" placeholder="Name" value={snippet.name} onChange={(e) => setSnippet({ ...snippet, name: e.target.value })} style={{ maxWidth: 160 }} />
          <input aria-label="Snippet text" placeholder="A rule for the agent" value={snippet.text} onChange={(e) => setSnippet({ ...snippet, text: e.target.value })} />
          <button className="btn" type="submit" disabled={!snippet.text.trim()}>Add</button>
        </form>
      </Card>
      <Card title="Extension prompts" hint="Added by enabled harness extensions">
        {parts.extensions.length === 0 && <p className="muted">None.</p>}
        {parts.extensions.map((e) => (
          <details key={e.id} className="item-details">
            <summary><b>{e.name}</b> <code>{e.id}</code> <span className="muted small">{e.text.length} characters</span></summary>
            <pre className="prompt-preview">{e.text}</pre>
          </details>
        ))}
      </Card>
      <Card title="Custom prompts" hint="Appended at the end, at any time">
        {parts.custom.map((c) => (
          <div key={c.id} className="item-row">
            <div className="grow pre-wrap">{c.text}</div>
            <button className="icon-btn" aria-label="Delete custom prompt" onClick={() => act(() => api("prompt.snippets.delete", { params: { id: c.id } }))}><Icon name="trash" /></button>
          </div>
        ))}
        <form onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await api("prompt.snippets.create", { body: { kind: "custom", text: custom } });
            setCustom("");
          });
        }}>
          <textarea aria-label="New custom prompt" rows={3} placeholder="Anything else the agent should always know" value={custom} onChange={(e) => setCustom(e.target.value)} />
          <div className="btn-row end"><button className="btn" type="submit" disabled={!custom.trim()}>Append</button></div>
        </form>
      </Card>
    </>
  );
}

type ToolRow = ToolInfo & { rendered: { json: string; typescript: string; python: string } };

export function ToolsTab() {
  const s = useStore((x) => x.factory!.settings);
  const [tools] = useLoad<ToolRow[]>("tools.list", {}, [s.tools.disabled, s.harness]);
  const [q, setQ] = useState("");
  const view = s.tools.view;
  const fmt = s.tools.paramsFormat;
  if (!tools) return <TabHead title="Tools" />;
  const shown = tools.filter((t) => !t.subagentOnly && (!q || t.name.includes(q.toLowerCase()) || t.description.toLowerCase().includes(q.toLowerCase())));
  const groups = [...new Set(shown.map((t) => t.extension))];
  const toggle = (t: ToolRow, on: boolean) => {
    const disabled = new Set(s.tools.disabled);
    on ? disabled.delete(t.name) : disabled.add(t.name);
    void setSetting("tools.disabled", [...disabled]);
  };
  return (
    <>
      <TabHead title="Tools">Every tool the agent can call, grouped by the extension it comes from. Turn any tool off with one click; it applies from the agent's next request.</TabHead>
      <div className="tools-bar">
        <label className="search"><Icon name="search" /><input aria-label="Search tools" placeholder="Search tools" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <Segmented label="View" options={[{ value: "title", label: "Title Only" }, { value: "description", label: "Description" }, { value: "params", label: "Params" }]} value={view} onChange={(v) => setSetting("tools.view", v)} />
        {view === "params" && <Segmented label="Params format" options={[{ value: "json", label: "Minimal JSON" }, { value: "typescript", label: "TypeScript" }, { value: "python", label: "Python" }]} value={fmt} onChange={(v) => setSetting("tools.paramsFormat", v)} />}
      </div>
      {groups.map((g) => {
        const list = shown.filter((t) => t.extension === g);
        const extOff = s.harness[g]?.enabled === false;
        return (
          <div key={g} className="tool-group">
            <div className="group-label">{list[0].extensionName}{extOff && <span className="muted"> · extension off (Harness)</span>}</div>
            <div className={view === "title" ? "tool-grid" : "tool-list"}>
              {list.map((t) => (
                <div key={t.name} className={`tool ${t.enabled ? "" : "off"}`} data-tool={t.name}>
                  <div className="tool-top">
                    <code className="tool-name" title={t.name}>{t.name}</code>
                    <Toggle on={!s.tools.disabled.includes(t.name) && !extOff} disabled={extOff} label={`Tool ${t.name}`} onChange={(on) => toggle(t, on)} />
                  </div>
                  {view !== "title" && <div className="tool-desc">{t.description}</div>}
                  {view === "params" && <pre>{t.rendered[fmt]}</pre>}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
