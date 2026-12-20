import { useEffect, useState } from "react";
import type { DependencyList, ReactNode } from "react";
import { SETTINGS_TABS } from "../../../shared/defaults.ts";
import { api } from "../api.ts";
import { closeSettings, setState, showError, useStore } from "../store.ts";
import { Icon } from "../ui.tsx";
import { AnimationsTab, CronTab, HarnessTab, HotkeysTab, JobsTab, NavBarsTab, PreferencesTab, PulseTab, SubagentsTab, ThemeTab, ToolSummaryTab, TracesTab } from "./tabsAdvanced.tsx";
import { AgentTab, ContextTab, ModelTab, PromptTab, ToolsTab } from "./tabsCore.tsx";

const ICONS: Record<string, string> = {
  agent: "bot", context: "brain", model: "bot", prompt: "edit", tools: "wand", cron: "clock", jobs: "briefcase", subagents: "fork", preferences: "heart",
  toolSummary: "lines", pulse: "pulse", traces: "spark", harness: "grid", theme: "palette", animations: "wand", navbars: "bars", hotkeys: "keyboard",
};

const TABS: Record<string, () => ReactNode> = {
  agent: AgentTab, context: ContextTab, model: ModelTab, prompt: PromptTab, tools: ToolsTab, cron: CronTab, jobs: JobsTab, subagents: SubagentsTab,
  preferences: PreferencesTab, toolSummary: ToolSummaryTab, pulse: PulseTab, traces: TracesTab, harness: HarnessTab, theme: ThemeTab,
  animations: AnimationsTab, navbars: NavBarsTab, hotkeys: HotkeysTab,
};

/** Fetch a route when the tab mounts and whenever `deps` change. */
export function useLoad<T>(routeId: string, opts: Parameters<typeof api>[1], deps: DependencyList): [T | null, () => void] {
  const [data, setData] = useState<T | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    api<T>(routeId, opts).then((d) => live && setData(d)).catch(showError);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return [data, () => setN((x) => x + 1)];
}

export function TabHead({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="tab-head">
      <div>
        <h2>{title}</h2>
        {children && <p className="muted tab-lead">{children}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ title, hint, right, children, className }: { title?: ReactNode; hint?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ""}`}>
      {(title || right) && (
        <div className="card-head">
          <span><b>{title}</b>{hint && <span className="muted small"> {hint}</span>}</span>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function SettingsModal() {
  const tab = useStore((s) => s.settingsTab);
  const hotkeys = useStore((s) => s.factory!.settings.hotkeys);
  const Tab = TABS[tab] ?? AgentTab;
  const sections = [...new Set(SETTINGS_TABS.map((t) => t.section))];
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeSettings()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Settings">
        <nav className="modal-nav" aria-label="Settings sections">
          <div className="modal-title">Settings</div>
          {sections.map((section) => (
            <div key={section}>
              <div className="nav-section">{section}</div>
              {SETTINGS_TABS.filter((t) => t.section === section).map((t) => (
                <button key={t.id} className={`nav-item ${t.id === tab ? "active" : ""}`} aria-current={t.id === tab ? "page" : undefined} onClick={() => setState({ settingsTab: t.id })}>
                  <Icon name={ICONS[t.id]} />
                  <span>{t.label}</span>
                  <kbd>{(hotkeys[`settings-${t.id}`] ?? "").toUpperCase()}</kbd>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="modal-body" data-tab={tab}>
          <button className="icon-btn modal-close" aria-label="Close settings" onClick={closeSettings}><Icon name="x" /></button>
          <Tab />
        </div>
      </div>
    </div>
  );
}
