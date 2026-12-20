import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BUILTIN_THEMES, THEME_VARS } from "../../shared/defaults.ts";
import type { Actor, Theme } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

const COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/;

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/** Themes are sets of CSS variables. Built-ins are in code; custom ones are JSON files in themes/. */
export class ThemeService {
  private f: Factory;
  private dir: string;
  constructor(f: Factory) {
    this.f = f;
    this.dir = join(f.config.homeDir, "themes");
  }

  list(): Theme[] {
    const custom: Theme[] = [];
    for (const file of readdirSync(this.dir)) {
      if (!file.endsWith(".json")) continue;
      try {
        const t = JSON.parse(readFileSync(join(this.dir, file), "utf8"));
        custom.push({ id: file.slice(0, -5), name: t.name ?? file.slice(0, -5), builtin: false, vars: t.vars ?? {} });
      } catch {
        /* skip unreadable theme */
      }
    }
    return [...BUILTIN_THEMES, ...custom.sort((a, b) => a.name.localeCompare(b.name))];
  }

  get(id: string): Theme | undefined {
    return this.list().find((t) => t.id === id);
  }

  exists(id: string): boolean {
    return BUILTIN_THEMES.some((t) => t.id === id) || existsSync(join(this.dir, `${id}.json`));
  }

  /** Resolve by id or by display name ("Midnight", "default TSF"). */
  resolve(idOrName: string): Theme | undefined {
    const needle = idOrName.trim().toLowerCase();
    return this.list().find((t) => t.id === needle || t.name.toLowerCase() === needle || slugify(t.name) === slugify(needle));
  }

  create(name: string, vars: Record<string, string>, actor: Actor): Theme {
    if (!name?.trim()) throw new Error("A theme needs a name");
    const id = slugify(name);
    if (!id) throw new Error("Theme name must contain letters or digits");
    if (this.exists(id)) throw new Error(`A theme named "${name}" already exists (id ${id}). Use update.`);
    const full = this.checkVars({ ...BUILTIN_THEMES[0].vars, ...vars });
    writeFileSync(join(this.dir, `${id}.json`), JSON.stringify({ name: name.trim(), vars: full }, null, 2));
    this.changed(actor, `created theme ${id}`);
    return this.get(id)!;
  }

  update(id: string, patch: { name?: string; vars?: Record<string, string> }, actor: Actor): Theme {
    const cur = this.get(id);
    if (!cur) throw new Error(`No theme "${id}"`);
    if (cur.builtin) throw new Error("Built-in themes cannot be edited. Create a new theme instead.");
    const vars = this.checkVars({ ...cur.vars, ...(patch.vars ?? {}) });
    writeFileSync(join(this.dir, `${id}.json`), JSON.stringify({ name: patch.name?.trim() || cur.name, vars }, null, 2));
    this.changed(actor, `updated theme ${id}`);
    return this.get(id)!;
  }

  remove(id: string, actor: Actor): void {
    const cur = this.get(id);
    if (!cur) throw new Error(`No theme "${id}"`);
    if (cur.builtin) throw new Error("Built-in themes cannot be deleted.");
    if (this.f.settings.all().theme.active === id) this.f.settings.set("theme.active", "default", actor);
    unlinkSync(join(this.dir, `${id}.json`));
    this.changed(actor, `deleted theme ${id}`);
  }

  setActive(idOrName: string, actor: Actor): Theme {
    const t = this.resolve(idOrName);
    if (!t) throw new Error(`No theme "${idOrName}". Available: ${this.list().map((x) => x.name).join(", ")}`);
    this.f.settings.set("theme.active", t.id, actor);
    return t;
  }

  private checkVars(vars: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const key of THEME_VARS) {
      const v = String(vars[key] ?? "").trim();
      if (!COLOR.test(v)) throw new Error(`Theme variable "${key}" must be a colour like #1a2b3c (got "${v}")`);
      out[key] = v;
    }
    const unknown = Object.keys(vars).filter((k) => !(THEME_VARS as readonly string[]).includes(k));
    if (unknown.length) throw new Error(`Unknown theme variables: ${unknown.join(", ")}. Allowed: ${THEME_VARS.join(", ")}`);
    return out;
  }

  private changed(actor: Actor, what: string): void {
    if (actor === "agent") this.f.traces.add({ kind: "self_change", title: what });
    this.f.hub.emit("themes", { themes: this.list() });
  }
}
