// Small services: UI state, component stash, user preferences, agent identity.
import { SETTINGS_TABS } from "../../shared/defaults.ts";
import type { Actor, Preference } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

/** What the engineer's screen shows. Kept on the server so the agent can drive it. */
export class UiService {
  private f: Factory;
  constructor(f: Factory) {
    this.f = f;
  }

  focused(): string | null {
    return this.f.db.kvGet<string | null>("ui.focus", null);
  }

  focus(id: string): { focus: string } {
    if (!this.f.pages.get(id)) throw new Error(`No page or folder with id "${id}"`);
    this.f.db.kvSet("ui.focus", id);
    if (!this.f.settings.all().ui.panels.page) this.f.settings.set("ui.panels.page", true, "engineer");
    this.f.hub.emit("ui", { action: "focus", id });
    return { focus: id };
  }

  unfocus(): { focus: null } {
    this.f.db.kvSet("ui.focus", null);
    this.f.hub.emit("ui", { action: "unfocus" });
    return { focus: null };
  }

  openSettings(tab?: string): { settings: string } {
    const t = tab ? SETTINGS_TABS.find((x) => x.id.toLowerCase() === tab.toLowerCase() || x.label.toLowerCase() === tab.toLowerCase()) : SETTINGS_TABS[0];
    if (!t) throw new Error(`No settings tab "${tab}". Tabs: ${SETTINGS_TABS.map((x) => x.id).join(", ")}`);
    this.f.hub.emit("ui", { action: "open_settings", tab: t.id });
    return { settings: t.id };
  }

  closeSettings(): { settings: null } {
    this.f.hub.emit("ui", { action: "close_settings" });
    return { settings: null };
  }

  panel(panel: string, open: boolean | undefined, actor: Actor): { panel: string; open: boolean } {
    if (!["list", "page", "agent"].includes(panel)) throw new Error('panel must be "list", "page" or "agent"');
    const cur = this.f.settings.all().ui.panels[panel as "list"];
    const next = open ?? !cur;
    this.f.settings.set(`ui.panels.${panel}`, next, actor);
    return { panel, open: next };
  }

  /** One entry point for both the HTTP route and the tsf_ui tool. */
  act(input: { action: string; id?: string; tab?: string; panel?: string; open?: boolean; view?: string; params_format?: string }, actor: Actor): unknown {
    switch (input.action) {
      case "focus":
        if (!input.id) throw new Error("focus needs an id");
        return this.focus(input.id);
      case "unfocus":
        return this.unfocus();
      case "open_settings":
        return this.openSettings(input.tab);
      case "close_settings":
        return this.closeSettings();
      case "panel":
        return this.panel(input.panel ?? "", input.open, actor);
      case "tools_view": {
        if (input.view) this.f.settings.set("tools.view", input.view, actor);
        if (input.params_format) this.f.settings.set("tools.paramsFormat", input.params_format, actor);
        return { view: this.f.settings.all().tools.view, params_format: this.f.settings.all().tools.paramsFormat };
      }
      default:
        throw new Error("action must be one of: focus, unfocus, open_settings, close_settings, panel, tools_view");
    }
  }
}

export interface Component {
  name: string;
  description: string;
  html: string;
  updatedAt: number;
}

/** Reusable HTML fragments. A page includes one with {{component:name}}. */
export class ComponentService {
  private f: Factory;
  constructor(f: Factory) {
    this.f = f;
  }
  list(): Omit<Component, "html">[] {
    return this.f.db.all("SELECT name, description, updated_at FROM components ORDER BY name").map((r: any) => ({ name: r.name, description: r.description, updatedAt: r.updated_at }));
  }
  get(name: string): Component | undefined {
    const r = this.f.db.get("SELECT * FROM components WHERE name = ?", name);
    return r ? { name: r.name, description: r.description, html: r.html, updatedAt: r.updated_at } : undefined;
  }
  save(name: string, html: string, description = ""): Component {
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(name ?? "")) throw new Error("Component name: 1-40 letters, digits, - or _");
    if (typeof html !== "string" || !html.trim()) throw new Error("html is required");
    this.f.db.run(
      "INSERT INTO components(name, description, html, updated_at) VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET description = excluded.description, html = excluded.html, updated_at = excluded.updated_at",
      name, description, html, Date.now(),
    );
    this.f.hub.emit("components", { components: this.list() });
    return this.get(name)!;
  }
  remove(name: string): { deleted: string } {
    if (!this.f.db.run("DELETE FROM components WHERE name = ?", name).changes) throw new Error(`No component "${name}"`);
    this.f.hub.emit("components", { components: this.list() });
    return { deleted: name };
  }
}

/** Things the engineer wants remembered. Enabled ones are injected into the prompt. */
export class PreferenceService {
  private f: Factory;
  constructor(f: Factory) {
    this.f = f;
  }
  list(): Preference[] {
    return this.f.db.all("SELECT * FROM preferences ORDER BY id").map(toPref);
  }
  get(id: number): Preference | undefined {
    const r = this.f.db.get("SELECT * FROM preferences WHERE id = ?", id);
    return r ? toPref(r) : undefined;
  }
  create(text: string, category = "general"): Preference {
    if (!text?.trim()) throw new Error("text is required");
    if (text.length > 500) throw new Error("A preference is at most 500 characters");
    const now = Date.now();
    const { lastInsertRowid } = this.f.db.run("INSERT INTO preferences(text, category, enabled, created_at, updated_at) VALUES(?,?,1,?,?)", text.trim(), (category || "general").trim(), now, now);
    this.changed();
    return this.get(lastInsertRowid)!;
  }
  update(id: number, patch: { text?: string; category?: string; enabled?: boolean }): Preference {
    const cur = this.get(id);
    if (!cur) throw new Error(`No preference with id ${id}`);
    if (patch.text !== undefined && !patch.text.trim()) throw new Error("text cannot be empty");
    if (patch.text && patch.text.length > 500) throw new Error("A preference is at most 500 characters");
    this.f.db.run(
      "UPDATE preferences SET text = ?, category = ?, enabled = ?, updated_at = ? WHERE id = ?",
      patch.text?.trim() ?? cur.text, patch.category?.trim() || cur.category, (patch.enabled ?? cur.enabled) ? 1 : 0, Date.now(), id,
    );
    this.changed();
    return this.get(id)!;
  }
  remove(id: number): { deleted: number } {
    if (!this.f.db.run("DELETE FROM preferences WHERE id = ?", id).changes) throw new Error(`No preference with id ${id}`);
    this.changed();
    return { deleted: id };
  }
  private changed(): void {
    this.f.hub.emit("preferences", { preferences: this.list() });
  }
}

function toPref(r: any): Preference {
  return { id: r.id, text: r.text, category: r.category, enabled: !!r.enabled, createdAt: r.created_at, updatedAt: r.updated_at };
}

/** The agent's name. Shown in the agent header, the message box placeholder and the top bar. */
export class IdentityService {
  private f: Factory;
  constructor(f: Factory) {
    this.f = f;
  }
  read(): string {
    return this.f.settings.all().agent.name;
  }
  set(name: string, actor: Actor): string {
    const clean = (name ?? "").trim().replace(/\s+/g, " ");
    if (clean) {
      if (clean.length > 40) throw new Error("A name is at most 40 characters");
      if (clean.split(" ").length > 3) throw new Error("A name is one to three words");
      if (/[<>{}\n]/.test(clean)) throw new Error("A name cannot contain <, >, { or }");
    }
    this.f.settings.set("agent.name", clean, actor);
    this.f.hub.emit("identity", { name: clean });
    return clean;
  }
}
