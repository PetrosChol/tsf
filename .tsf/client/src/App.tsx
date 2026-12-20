import { useEffect, useRef } from "react";
import { SETTINGS_TABS } from "../../shared/defaults.ts";
import { api } from "./api.ts";
import { NavItems } from "./navbar.tsx";
import { AgentPanel, FocusPanel, ListPanel } from "./panels.tsx";
import { SettingsModal } from "./settings/SettingsModal.tsx";
import { act, closeSettings, connect, flatPages, getState, openSettings, setSetting, uiAct, useStore } from "./store.ts";
import { Icon } from "./ui.tsx";

/** "mod+." style combo for a key event. `mod` is Cmd on macOS and Ctrl elsewhere. */
export function comboOf(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push("mod");
  if (e.altKey) parts.push("alt");
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  if (e.shiftKey && key.length > 1) parts.push("shift");
  parts.push(key === " " ? "space" : key);
  return parts.join("+");
}

/** Set while the Hotkeys tab is capturing a new combo, so the key is not also acted on. */
export const hotkeyCapture = { active: false };

function useHotkeys(inputRef: React.RefObject<HTMLTextAreaElement | null>): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hotkeyCapture.active) return;
      const s = getState();
      if (!s.factory) return;
      const el = e.target as HTMLElement;
      const typing = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
      const combo = comboOf(e);
      if (e.key === "Escape") {
        if (typing) (el as HTMLElement).blur();
        else if (s.settingsOpen) closeSettings();
        return;
      }
      // Keys without a modifier only work when no text field has focus.
      if (typing && !combo.startsWith("mod+")) return;
      const hk = s.factory.settings.hotkeys;
      const action = Object.keys(hk).find((id) => hk[id] === combo);
      if (!action) {
        if (!typing && /^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const page = flatPages(s.tree)[Number(e.key) - 1];
          if (page) {
            e.preventDefault();
            void uiAct({ action: "focus", id: page.id });
          }
        }
        return;
      }
      e.preventDefault();
      if (action === "panel-list" || action === "panel-page" || action === "panel-agent") void uiAct({ action: "panel", panel: action.slice(6) });
      else if (action === "page-unfocus") void uiAct({ action: "unfocus" });
      else if (action === "agent-focus") {
        if (!s.factory.settings.ui.panels.agent) void uiAct({ action: "panel", panel: "agent", open: true });
        closeSettings();
        setTimeout(() => inputRef.current?.focus(), 0);
      } else if (action === "agent-stop") void act(() => api("agent.stop"));
      else if (action === "agent-busyMode") void setSetting("agent.busyMode", s.factory.settings.agent.busyMode === "steer" ? "queue" : "steer");
      else if (action === "settings-open") s.settingsOpen ? closeSettings() : openSettings();
      else if (action.startsWith("settings-")) {
        const tab = action.slice(9);
        if (SETTINGS_TABS.some((t) => t.id === tab)) s.settingsOpen && s.settingsTab === tab ? closeSettings() : openSettings(tab);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [inputRef]);
}

function ThemeStyle() {
  const themes = useStore((s) => s.themes);
  const active = useStore((s) => s.factory?.settings.theme.active);
  const theme = themes.find((t) => t.id === active) ?? themes[0];
  if (!theme) return null;
  return <style>{`:root{${Object.entries(theme.vars).map(([k, v]) => `--${k}:${v}`).join(";")}}`}</style>;
}

function TopBar() {
  const s = useStore((x) => x.factory!.settings);
  const name = useStore((x) => x.factory!.identity.name);
  const pulseFiredAt = useStore((x) => x.pulseFiredAt);
  const busy = useStore((x) => x.factory!.status.state !== "idle");
  const connected = useStore((x) => x.connected);
  const nav = s.navbars.global;
  const items = <div className={`nav-items ${nav.mode}`}><NavItems config={nav} /></div>;
  const panel = (id: "list" | "page" | "agent", label: string) => (
    <button className={`icon-btn ${s.ui.panels[id] ? "on" : ""}`} aria-pressed={s.ui.panels[id]} aria-label={`${s.ui.panels[id] ? "Close" : "Open"} the ${label}`} title={`${label} (${s.hotkeys[`panel-${id}`]})`} onClick={() => uiAct({ action: "panel", panel: id })}>
      <Icon name={id} size={16} />
    </button>
  );
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span key={pulseFiredAt} className={`logo ${s.animations.crownPulse && pulseFiredAt ? "pulse" : ""} ${s.animations.working && busy ? "working" : ""}`}><Icon name="factory" size={16} /></span>
          <span className="brand-name">Tiny Software Factory</span>
          {name && <span className="brand-agent" data-testid="topbar-agent">{name}</span>}
        </div>
        {nav.mode === "small" && nav.side === "left" && items}
        <span className="spacer" />
        {!connected && <span className="chip bad">Reconnecting…</span>}
        {nav.mode === "small" && nav.side === "right" && items}
        <div className="top-actions">
          {panel("list", "list")}
          {panel("page", "page")}
          {panel("agent", "agent")}
          <button className="icon-btn" aria-label="Settings" title={`Settings (${s.hotkeys["settings-open"]})`} onClick={() => openSettings()}><Icon name="gear" size={16} /></button>
        </div>
      </header>
      {nav.mode === "full" && nav.items.length > 0 && <div className={`navrow ${nav.side}`}>{items}</div>}
    </>
  );
}

export function App() {
  const ready = useStore((s) => s.ready && !!s.factory);
  const panels = useStore((s) => s.factory?.settings.ui.panels);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const error = useStore((s) => s.error);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => connect(), []);
  useHotkeys(inputRef);

  if (!ready || !panels) return <div className="boot">Connecting to the factory…</div>;
  const cols = [panels.list ? "minmax(220px, 320px)" : "", panels.page ? "minmax(0, 1fr)" : "", panels.agent ? (panels.page ? "minmax(320px, 460px)" : "minmax(0, 1fr)") : ""].filter(Boolean).join(" ");
  return (
    <div className="app">
      <ThemeStyle />
      <TopBar />
      <div className="panes" style={{ gridTemplateColumns: cols || "1fr" }}>
        {panels.list && <ListPanel />}
        {panels.page && <FocusPanel />}
        {panels.agent && <AgentPanel inputRef={inputRef} />}
        {!panels.list && !panels.page && !panels.agent && <div className="boot">All panels are closed. Press <kbd>]</kbd> for the agent.</div>}
      </div>
      {settingsOpen && <SettingsModal />}
      {error && <div className="toast" role="alert">{error}</div>}
    </div>
  );
}
