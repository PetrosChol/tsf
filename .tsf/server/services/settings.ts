import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defaultSettings, getPath, setPath, EXTENSION_IDS, HOTKEY_ACTIONS, NAVBAR_ITEMS } from "../../shared/defaults.ts";
import { TIERS, THINKING } from "../../shared/types.ts";
import type { Actor, Settings } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

export class SettingsError extends Error {}

function deepMerge(base: any, over: any): any {
  if (over === undefined) return base;
  if (Array.isArray(base) || Array.isArray(over)) return over;
  if (base && typeof base === "object" && over && typeof over === "object") {
    const out: any = { ...base };
    for (const k of Object.keys(over)) out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
    return out;
  }
  return over;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const oneOf = (v: unknown, list: readonly unknown[], what: string) => {
  if (!list.includes(v)) throw new SettingsError(`${what} must be one of: ${list.join(", ")}`);
};

/**
 * Settings live in settings.json. Both the UI (actor "engineer") and the agent's tools (actor
 * "agent") write through `set`, so the ceilings below apply to every path into the factory.
 */
export class SettingsService {
  private f: Factory;
  private file: string;
  private current: Settings;

  constructor(f: Factory) {
    this.f = f;
    this.file = join(f.config.homeDir, "settings.json");
    let stored: unknown = {};
    if (existsSync(this.file)) {
      try {
        stored = JSON.parse(readFileSync(this.file, "utf8"));
      } catch (err) {
        console.error("[settings] settings.json is not valid JSON; starting from defaults", err);
      }
    }
    this.current = deepMerge(defaultSettings(), stored) as Settings;
    this.save();
  }

  all(): Settings {
    return this.current;
  }

  get(path = ""): unknown {
    return getPath(this.current, path);
  }

  /** Set one path. Returns the stored value (which may be clamped for the agent). */
  set(path: string, value: unknown, actor: Actor): unknown {
    if (!path) throw new SettingsError("A settings path is required, e.g. agent.thinking");
    const root = path.split(".")[0];
    if (!(root in this.current)) throw new SettingsError(`Unknown settings section "${root}"`);
    if (actor === "agent" && root === "limits") {
      throw new SettingsError("limits.* can only be changed by the engineer (settings.json or the UI).");
    }
    const before = getPath(this.current, path);
    const draft = structuredClone(this.current) as Settings;
    setPath(draft, path, value);
    const notes = this.validate(draft, actor);
    this.current = draft;
    this.save();
    const after = getPath(this.current, path);
    if (actor === "agent") {
      this.f.traces.add({ kind: "self_change", title: `settings ${path}`, data: { path, before, after, notes } });
    }
    this.f.hub.emit("settings", { path, value: after, actor, settings: this.current });
    this.f.onSettingsChanged(path);
    return notes.length ? { value: after, notes } : after;
  }

  reset(path: string, actor: Actor): unknown {
    const def = getPath(defaultSettings(), path);
    if (def === undefined) throw new SettingsError(`No default for "${path}"`);
    return this.set(path, def, actor);
  }

  /** Validate a full draft; mutate it to clamp agent-supplied values. Returns human-readable notes. */
  private validate(s: Settings, actor: Actor): string[] {
    const notes: string[] = [];
    const L = actor === "agent" ? this.current.limits : s.limits;

    oneOf(s.agent.tier, TIERS, "agent.tier");
    oneOf(s.agent.thinking, THINKING, "agent.thinking");
    oneOf(s.agent.busyMode, ["steer", "queue"], "agent.busyMode");
    if (typeof s.agent.name !== "string") throw new SettingsError("agent.name must be a string");

    for (const t of TIERS) {
      const m = s.models.stack[t];
      if (!m || typeof m.provider !== "string" || typeof m.model !== "string") throw new SettingsError(`models.stack.${t} needs provider and model`);
      if (!isNum(m.context) || m.context < 1000) throw new SettingsError(`models.stack.${t}.context must be a token count`);
      if (!isNum(m.inPrice) || !isNum(m.outPrice) || m.inPrice < 0 || m.outPrice < 0) throw new SettingsError(`models.stack.${t} prices must be numbers`);
    }

    const c = s.context;
    if (!isNum(c.backgroundAt) || !isNum(c.blockingAt)) throw new SettingsError("context thresholds must be numbers");
    if (c.backgroundAt < 1000) throw new SettingsError("context.backgroundAt must be at least 1000 tokens");
    if (c.blockingAt <= c.backgroundAt) throw new SettingsError("context.blockingAt must be above context.backgroundAt");
    if (typeof c.compaction !== "boolean") throw new SettingsError("context.compaction must be true or false");
    oneOf(c.compactionTier, TIERS, "context.compactionTier");

    if (!Array.isArray(s.tools.disabled) || s.tools.disabled.some((x) => typeof x !== "string")) throw new SettingsError("tools.disabled must be a list of tool names");
    s.tools.disabled = [...new Set(s.tools.disabled)];
    oneOf(s.tools.view, ["title", "description", "params"], "tools.view");
    oneOf(s.tools.paramsFormat, ["json", "typescript", "python"], "tools.paramsFormat");

    for (const id of EXTENSION_IDS) if (!s.harness[id]) s.harness[id] = { enabled: true };
    for (const [id, v] of Object.entries(s.harness)) {
      if (!v || typeof v.enabled !== "boolean") throw new SettingsError(`harness.${id}.enabled must be true or false`);
    }
    if (!s.harness.factory.enabled) throw new SettingsError("The factory extension is locked on and cannot be disabled.");

    const ts = s.toolSummary;
    oneOf(ts.every, [1, 2, 3, 5, 10], "toolSummary.every");
    oneOf(ts.lines, [1, 2, 3, 4, 5], "toolSummary.lines");
    oneOf(ts.tier, TIERS, "toolSummary.tier");
    oneOf(ts.thinking, ["off", "low", "medium", "high"], "toolSummary.thinking");
    if (typeof ts.prompt !== "string" || ts.prompt.length > 4000) throw new SettingsError("toolSummary.prompt must be text of at most 4000 characters");

    const d = s.subagents.defaults;
    oneOf(d.tier, TIERS, "subagents.defaults.tier");
    oneOf(d.thinking, ["off", "low", "medium", "high"], "subagents.defaults.thinking");
    if (!isNum(d.budgetUsd) || d.budgetUsd <= 0) throw new SettingsError("subagents.defaults.budgetUsd must be above 0");
    if (!isNum(d.minutes) || d.minutes <= 0) throw new SettingsError("subagents.defaults.minutes must be above 0");
    if (!Number.isInteger(d.maxConcurrent) || d.maxConcurrent < 1) throw new SettingsError("subagents.defaults.maxConcurrent must be a whole number of at least 1");
    if (d.budgetUsd > L.maxSubagentBudgetUsd) {
      if (actor !== "agent") throw new SettingsError(`Subagent budget cannot exceed limits.maxSubagentBudgetUsd ($${L.maxSubagentBudgetUsd}). Raise the limit first.`);
      notes.push(`budget clamped to the engineer's hard max of $${L.maxSubagentBudgetUsd}`);
      d.budgetUsd = L.maxSubagentBudgetUsd;
    }
    if (d.minutes > L.maxSubagentMinutes) {
      if (actor !== "agent") throw new SettingsError(`Subagent minutes cannot exceed limits.maxSubagentMinutes (${L.maxSubagentMinutes}).`);
      notes.push(`minutes clamped to the hard max of ${L.maxSubagentMinutes}`);
      d.minutes = L.maxSubagentMinutes;
    }
    if (d.maxConcurrent > L.maxConcurrentSubagents) {
      if (actor !== "agent") throw new SettingsError(`Concurrency cannot exceed limits.maxConcurrentSubagents (${L.maxConcurrentSubagents}).`);
      notes.push(`concurrency clamped to the hard max of ${L.maxConcurrentSubagents}`);
      d.maxConcurrent = L.maxConcurrentSubagents;
    }

    oneOf(s.classifier.tier, TIERS, "classifier.tier");
    if (typeof s.pulse.enabled !== "boolean") throw new SettingsError("pulse.enabled must be true or false");
    if (!isNum(s.pulse.minutes) || s.pulse.minutes < 1) throw new SettingsError("pulse.minutes must be at least 1");
    if (typeof s.pulse.prompt !== "string" || !s.pulse.prompt.trim()) throw new SettingsError("pulse.prompt cannot be empty");

    if (typeof s.theme.active !== "string" || !this.f.themes.exists(s.theme.active)) throw new SettingsError(`Unknown theme "${s.theme.active}"`);
    if (typeof s.animations.working !== "boolean" || typeof s.animations.crownPulse !== "boolean") throw new SettingsError("animations.* must be true or false");

    const navIds = NAVBAR_ITEMS.map((n) => n.id) as string[];
    for (const key of ["global", "agent"] as const) {
      const n = s.navbars[key];
      oneOf(n.side, ["left", "right"], `navbars.${key}.side`);
      oneOf(n.mode, ["small", "full"], `navbars.${key}.mode`);
      if (!Array.isArray(n.items)) throw new SettingsError(`navbars.${key}.items must be a list`);
      for (const it of n.items) oneOf(it, navIds, `navbars.${key}.items entry`);
      n.items = [...new Set(n.items)];
    }

    const editable = HOTKEY_ACTIONS.filter((a) => !a.fixed).map((a) => a.id);
    const seen = new Map<string, string>();
    for (const [id, combo] of Object.entries(s.hotkeys)) {
      if (!editable.includes(id)) throw new SettingsError(`Unknown hotkey action "${id}"`);
      if (typeof combo !== "string" || !combo) throw new SettingsError(`hotkeys.${id} needs a key combo`);
      const norm = combo.toLowerCase();
      if (/^[1-9]$/.test(norm)) throw new SettingsError("Keys 1-9 are reserved for opening pages.");
      const other = seen.get(norm);
      if (other) throw new SettingsError(`"${combo}" is already used by ${other}`);
      seen.set(norm, id);
      s.hotkeys[id] = norm;
    }

    for (const p of ["list", "page", "agent"] as const) {
      if (typeof s.ui.panels[p] !== "boolean") throw new SettingsError(`ui.panels.${p} must be true or false`);
    }
    if (!s.list.domain.singular || !s.list.domain.plural) throw new SettingsError("list.domain needs singular and plural names");

    for (const sn of s.prompt.snippets) {
      if (!sn.id || typeof sn.text !== "string" || typeof sn.enabled !== "boolean") throw new SettingsError("prompt.snippets entries need id, text and enabled");
    }
    for (const [k, v] of Object.entries(s.limits)) {
      if (!isNum(v) || v < 0) throw new SettingsError(`limits.${k} must be a number of at least 0`);
    }
    return notes;
  }

  private save(): void {
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.current, null, 2) + "\n");
    renameSync(tmp, this.file);
  }
}
