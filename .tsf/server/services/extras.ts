// Images, classifier and pulse.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Tier } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

export interface ImageInfo {
  id: string;
  name: string;
  prompt: string;
  mime: string;
  cost: number;
  createdAt: number;
  ref: string;
}

/** Generated images, stored as files. Pages reference them as tsf-image://<id>. */
export class ImageService {
  private f: Factory;
  constructor(f: Factory) {
    this.f = f;
  }

  list(): ImageInfo[] {
    return this.f.db.all("SELECT * FROM images ORDER BY created_at DESC LIMIT 200").map(toImage);
  }

  info(id: string): ImageInfo | undefined {
    const r = this.f.db.get("SELECT * FROM images WHERE id = ?", id);
    return r ? toImage(r) : undefined;
  }

  file(id: string): { data: Buffer; mime: string } {
    const r = this.f.db.get<{ file: string; mime: string }>("SELECT file, mime FROM images WHERE id = ?", id);
    if (!r) throw new Error(`No image with id "${id}"`);
    return { data: readFileSync(join(this.f.config.dataDir, "images", r.file)), mime: r.mime };
  }

  async create(prompt: string, name?: string, signal?: AbortSignal): Promise<ImageInfo> {
    return this.generate((prompt ?? "").trim(), name, undefined, signal);
  }

  async edit(id: string, prompt: string, name?: string, signal?: AbortSignal): Promise<ImageInfo> {
    const ref = (id ?? "").replace(/^tsf-image:\/\//, "");
    return this.generate((prompt ?? "").trim(), name, this.file(ref), signal);
  }

  private async generate(prompt: string, name: string | undefined, source: { data: Buffer; mime: string } | undefined, signal?: AbortSignal): Promise<ImageInfo> {
    if (!prompt) throw new Error("prompt is required");
    if (this.f.traces.overDailyCap()) throw new Error("Daily spend cap reached; no images until the cap resets or is raised.");
    const startedAt = Date.now();
    const out = await this.f.runtime.generateImage({ prompt, image: source, signal });
    const n = this.f.db.kvGet("images.counter", 0) + 1;
    this.f.db.kvSet("images.counter", n);
    const id = `img-${n}`;
    const ext = out.mime.includes("jpeg") ? "jpg" : out.mime.includes("webp") ? "webp" : "png";
    writeFileSync(join(this.f.config.dataDir, "images", `${id}.${ext}`), out.data);
    this.f.db.run("INSERT INTO images(id, name, prompt, file, mime, cost, created_at) VALUES(?,?,?,?,?,?,?)", id, (name ?? "").trim() || id, prompt, `${id}.${ext}`, out.mime, out.cost, Date.now());
    this.f.traces.add({ kind: "image", title: `${source ? "edited" : "created"} ${id}: ${prompt.slice(0, 80)}`, data: { id, prompt, model: this.f.settings.all().models.image }, cost: out.cost, durationMs: Date.now() - startedAt });
    this.f.hub.emit("images", { images: this.list() });
    return this.info(id)!;
  }
}

function toImage(r: any): ImageInfo {
  return { id: r.id, name: r.name, prompt: r.prompt, mime: r.mime, cost: r.cost, createdAt: r.created_at, ref: `tsf-image://${r.id}` };
}

const CLASSIFIER_SYSTEM = `You are a classifier. Read the question and the input, then choose exactly one of the allowed labels.
Reply with JSON only: {"label": "<one allowed label>", "confidence": <number 0 to 1>}. No other text.`;

/** Cheap, fast labelling and yes/no checks on the lowest tiers. */
export class ClassifierService {
  private f: Factory;
  constructor(f: Factory) {
    this.f = f;
  }

  async ask(input: { question?: string; input?: string; labels?: string[]; tier?: Tier }, signal?: AbortSignal): Promise<{ label: string; confidence: number; tier: Tier; cost: number }> {
    const question = (input.question ?? "").trim();
    if (!question) throw new Error("question is required");
    const labels = (input.labels?.length ? input.labels : ["yes", "no"]).map((l) => String(l).trim()).filter(Boolean);
    if (labels.length < 2) throw new Error("Give at least two labels");
    const tier = input.tier ?? this.f.settings.all().classifier.tier;
    if (tier !== "C" && tier !== "D") throw new Error('The classifier runs on the lightweight tiers only: tier must be "C" or "D"');
    const startedAt = Date.now();
    const r = await this.f.runtime.complete({
      purpose: "classifier", tier, thinking: "off", system: CLASSIFIER_SYSTEM, maxTokens: 60, signal,
      prompt: `Question: ${question}\nLabels: ${labels.join(", ")}\nInput:\n${String(input.input ?? "").slice(0, 20_000)}`,
    });
    let label = "";
    let confidence = 0.5;
    try {
      const parsed = JSON.parse(/\{[\s\S]*\}/.exec(r.text)?.[0] ?? "");
      label = String(parsed.label ?? "");
      if (typeof parsed.confidence === "number") confidence = Math.max(0, Math.min(1, parsed.confidence));
    } catch {
      label = r.text;
    }
    const match = labels.find((l) => l.toLowerCase() === label.trim().toLowerCase()) ?? labels.find((l) => label.toLowerCase().includes(l.toLowerCase()));
    if (!match) throw new Error(`The classifier answered "${r.text.slice(0, 80)}", which is none of: ${labels.join(", ")}`);
    this.f.traces.add({ kind: "classifier", title: `${question.slice(0, 80)} → ${match}`, data: { question, labels, label: match, confidence }, tokensIn: r.usage.tokensIn, tokensOut: r.usage.tokensOut, cost: r.usage.cost, durationMs: Date.now() - startedAt });
    return { label: match, confidence, tier, cost: r.usage.cost };
  }
}

/**
 * Pulse: an optional periodic wake-up. When the agent is idle and nothing is queued, it gets a
 * review prompt. This is the trigger that makes the durable agent proactive.
 */
export class PulseService {
  private f: Factory;
  private timer: NodeJS.Timeout | null = null;
  private nextAt: number | null = null;

  constructor(f: Factory) {
    this.f = f;
  }

  start(): void {
    const saved = this.f.db.kvGet<number | null>("pulse.nextAt", null);
    this.reschedule(saved && saved > Date.now() ? saved : undefined);
    if (!this.f.config.noTimers) this.timer = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  next(): number | null {
    return this.nextAt;
  }

  /** Recompute the next pulse; called on boot and whenever pulse settings change. */
  reschedule(at?: number): void {
    const p = this.f.settings.all().pulse;
    this.nextAt = p.enabled ? (at ?? Date.now() + p.minutes * 60_000) : null;
    this.f.db.kvSet("pulse.nextAt", this.nextAt);
    this.f.hub.emit("pulse", { nextAt: this.nextAt });
  }

  tick(now = Date.now()): boolean {
    if (this.nextAt === null || now < this.nextAt) return false;
    const idle = !this.f.agent.isBusy() && this.f.agent.pending().length === 0;
    this.nextAt = now + this.f.settings.all().pulse.minutes * 60_000;
    this.f.db.kvSet("pulse.nextAt", this.nextAt);
    if (!idle || this.f.traces.overDailyCap()) {
      this.f.traces.add({ kind: "pulse", title: idle ? "skipped: daily spend cap reached" : "skipped: agent busy", data: { skipped: true } });
      this.f.hub.emit("pulse", { nextAt: this.nextAt });
      return false;
    }
    this.deliver(now);
    return true;
  }

  /** Pulse now, regardless of the countdown. */
  fire(): { fired: true; nextAt: number | null } {
    this.deliver(Date.now());
    return { fired: true, nextAt: this.nextAt };
  }

  private deliver(now: number): void {
    this.f.traces.add({ kind: "pulse", title: "pulse fired" });
    this.f.hub.emit("pulse", { nextAt: this.nextAt, firedAt: now });
    this.f.agent.enqueue({ source: "pulse", label: "pulse", text: this.f.settings.all().pulse.prompt, mode: "queue" });
  }
}
