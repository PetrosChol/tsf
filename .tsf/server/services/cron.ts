import type { Actor, CronEntry } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

// ---------- schedule parsing ----------

export interface Schedule {
  /** "interval": every N minutes from the last run. "cron": classic 5 fields. */
  kind: "interval" | "cron";
  minutes?: number;
  fields?: number[][]; // minute, hour, day-of-month, month, day-of-week
  text: string;
}

const RANGES: [number, number][] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];

function parseField(src: string, [lo, hi]: [number, number], name: string): number[] {
  const out = new Set<number>();
  for (const part of src.split(",")) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw new Error(`Bad ${name} field "${src}"`);
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) throw new Error(`Bad step in ${name} field "${src}"`);
    let a = lo;
    let b = hi;
    if (m[1] !== "*") {
      const [x, y] = m[1].split("-").map(Number);
      a = x;
      b = y ?? (m[2] ? hi : x);
    }
    if (name === "day-of-week") {
      if (a === 7) a = 0;
      if (b === 7) b = m[1].includes("-") ? 6 : 0;
    }
    if (a < lo || b > hi || a > b) throw new Error(`${name} field "${src}" is out of range ${lo}-${hi}`);
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
}

/** Accepts "every 5m", "every 2 hours", "every minute", "hourly", "daily" or a 5-field cron expression. */
export function parseSchedule(input: string): Schedule {
  const text = (input ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) throw new Error("A schedule is required, e.g. \"every 5m\" or \"0 9 * * 1-5\"");
  if (text === "hourly") return parseSchedule("0 * * * *");
  if (text === "daily") return parseSchedule("0 9 * * *");
  const every = /^every (?:(\d+(?:\.\d+)?) ?)?(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/.exec(text);
  if (every) {
    const n = every[1] ? Number(every[1]) : 1;
    const unit = every[2][0];
    const minutes = unit === "m" ? n : unit === "h" ? n * 60 : n * 1440;
    if (!(minutes >= 1) || !Number.isInteger(minutes)) throw new Error("Intervals are whole minutes, at least 1");
    return { kind: "interval", minutes, text: `every ${minutes >= 1440 && minutes % 1440 === 0 ? minutes / 1440 + "d" : minutes >= 60 && minutes % 60 === 0 ? minutes / 60 + "h" : minutes + "m"}` };
  }
  const parts = text.split(" ");
  if (parts.length !== 5) throw new Error(`Cannot read schedule "${input}". Use "every 5m", "every 2h" or five cron fields (minute hour day month weekday).`);
  const names = ["minute", "hour", "day-of-month", "month", "day-of-week"];
  return { kind: "cron", fields: parts.map((p, i) => parseField(p, RANGES[i], names[i])), text };
}

/** Next firing strictly after `after`. */
export function nextRun(s: Schedule, after: number): number {
  if (s.kind === "interval") return after + s.minutes! * 60_000;
  const [mins, hours, doms, months, dows] = s.fields!;
  const d = new Date(after);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    if (months.includes(d.getMonth() + 1) && doms.includes(d.getDate()) && dows.includes(d.getDay()) && hours.includes(d.getHours()) && mins.includes(d.getMinutes())) return d.getTime();
    d.setMinutes(d.getMinutes() + 1);
  }
  throw new Error("Schedule never fires");
}

/** Smallest gap between firings, in minutes (approximate for cron expressions). */
export function minGapMinutes(s: Schedule): number {
  if (s.kind === "interval") return s.minutes!;
  let t = Date.now();
  let min = Infinity;
  for (let i = 0; i < 12; i++) {
    const n = nextRun(s, t);
    if (i > 0) min = Math.min(min, (n - t) / 60_000);
    t = n;
  }
  return min;
}

// ---------- service ----------

export interface CronInput {
  name?: string;
  schedule?: string;
  prompt?: string;
  enabled?: boolean;
  confirm?: boolean;
}

/** Cron prompts: a name, a schedule and a prompt, delivered into the agent's inbox when due. */
export class CronService {
  private f: Factory;
  private timer: NodeJS.Timeout | null = null;

  constructor(f: Factory) {
    this.f = f;
  }

  start(): void {
    // Re-plan everything on boot so a long downtime fires at most once per entry.
    const now = Date.now();
    for (const c of this.list()) {
      if (c.enabled && (!c.nextRun || c.nextRun < now - 60_000)) this.f.db.run("UPDATE cron SET next_run = ? WHERE id = ?", nextRun(parseSchedule(c.schedule), now), c.id);
    }
    if (!this.f.config.noTimers) this.timer = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  list(): CronEntry[] {
    return this.f.db.all("SELECT * FROM cron ORDER BY id").map(toCron);
  }

  get(id: number): CronEntry | undefined {
    const r = this.f.db.get("SELECT * FROM cron WHERE id = ?", id);
    return r ? toCron(r) : undefined;
  }

  create(input: CronInput, actor: Actor): CronEntry {
    const name = (input.name ?? "").trim();
    const prompt = (input.prompt ?? "").trim();
    if (!name) throw new Error("name is required");
    if (!prompt) throw new Error("prompt is required");
    const schedule = this.checkSchedule(input.schedule ?? "", actor, input.confirm);
    const now = Date.now();
    const { lastInsertRowid } = this.f.db.run("INSERT INTO cron(name, schedule, prompt, enabled, next_run, created_at) VALUES(?,?,?,?,?,?)", name, schedule.text, prompt, input.enabled === false ? 0 : 1, nextRun(schedule, now), now);
    this.changed(actor, `created cron "${name}" (${schedule.text})`);
    return this.get(lastInsertRowid)!;
  }

  update(id: number, patch: CronInput, actor: Actor): CronEntry {
    const cur = this.need(id);
    let scheduleText = cur.schedule;
    let next = cur.nextRun;
    if (patch.schedule !== undefined && patch.schedule.trim().toLowerCase() !== cur.schedule) {
      const s = this.checkSchedule(patch.schedule, actor, patch.confirm);
      scheduleText = s.text;
      next = nextRun(s, Date.now());
    }
    const enabled = patch.enabled ?? cur.enabled;
    if (enabled && !cur.enabled) next = nextRun(parseSchedule(scheduleText), Date.now());
    if (patch.name !== undefined && !patch.name.trim()) throw new Error("name cannot be empty");
    if (patch.prompt !== undefined && !patch.prompt.trim()) throw new Error("prompt cannot be empty");
    this.f.db.run("UPDATE cron SET name = ?, schedule = ?, prompt = ?, enabled = ?, next_run = ? WHERE id = ?", patch.name?.trim() ?? cur.name, scheduleText, patch.prompt?.trim() ?? cur.prompt, enabled ? 1 : 0, next, id);
    this.changed(actor, `updated cron "${cur.name}"`);
    return this.get(id)!;
  }

  remove(id: number, actor: Actor): { deleted: number } {
    const cur = this.need(id);
    this.f.db.run("DELETE FROM cron WHERE id = ?", id);
    this.changed(actor, `deleted cron "${cur.name}"`);
    return { deleted: id };
  }

  /** Fire now, regardless of schedule. */
  run(id: number): { fired: string } {
    const c = this.need(id);
    this.fire(c, Date.now(), true);
    return { fired: c.name };
  }

  /** Called every second; also callable from tests with a fake clock. */
  tick(now = Date.now()): number {
    let fired = 0;
    for (const c of this.list()) {
      if (!c.enabled || !c.nextRun || c.nextRun > now) continue;
      this.fire(c, now, false);
      fired++;
    }
    return fired;
  }

  private fire(c: CronEntry, now: number, manual: boolean): void {
    const next = nextRun(parseSchedule(c.schedule), now);
    this.f.db.run("UPDATE cron SET last_run = ?, next_run = ? WHERE id = ?", now, c.enabled ? next : c.nextRun, c.id);
    if (!manual && this.f.traces.overDailyCap()) {
      this.f.traces.add({ kind: "cron", title: `${c.name}: skipped, daily spend cap reached`, data: { cron: c.id, skipped: true } });
    } else {
      // A firing still waiting in the inbox means the agent has not caught up; do not pile on.
      const waiting = this.f.agent.pending().some((i) => i.source === "cron" && i.label === c.name);
      if (waiting) {
        this.f.traces.add({ kind: "cron", title: `${c.name}: skipped, previous firing still queued`, data: { cron: c.id, skipped: true } });
      } else {
        this.f.traces.add({ kind: "cron", title: `${c.name} fired`, data: { cron: c.id, schedule: c.schedule, prompt: c.prompt, manual } });
        this.f.agent.enqueue({ source: "cron", label: c.name, text: c.prompt, mode: "queue" });
      }
    }
    this.f.hub.emit("cron", { cron: this.list(), fired: c.id });
  }

  private checkSchedule(text: string, actor: Actor, confirm?: boolean): Schedule {
    const s = parseSchedule(text);
    const gap = minGapMinutes(s);
    const floor = this.f.settings.all().limits.minCronMinutes;
    if (gap < floor) throw new Error(`Schedules must be at least ${floor} minute(s) apart (limits.minCronMinutes).`);
    if (actor === "agent" && gap < 5 && !confirm) {
      const perDay = Math.round(1440 / gap);
      throw new Error(`"${s.text}" fires about ${perDay} times a day. Tell the engineer that number and what each run does; if they confirm, call again with confirm: true.`);
    }
    return s;
  }

  private need(id: number): CronEntry {
    const c = this.get(id);
    if (!c) throw new Error(`No cron with id ${id}`);
    return c;
  }

  private changed(actor: Actor, what: string): void {
    if (actor === "agent") this.f.traces.add({ kind: "self_change", title: what });
    this.f.hub.emit("cron", { cron: this.list() });
  }
}

function toCron(r: any): CronEntry {
  return { id: r.id, name: r.name, schedule: r.schedule, prompt: r.prompt, enabled: !!r.enabled, lastRun: r.last_run, nextRun: r.next_run, createdAt: r.created_at };
}
