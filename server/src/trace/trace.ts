// events.jsonl is the single source of truth for a run. run.json, report.md and the UI
// timeline are all projections of it.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { TraceEvent } from "../core/types.js";

export type EventListener = (runId: string, e: TraceEvent) => void;

export class Trace {
  readonly file: string;

  constructor(
    readonly runId: string,
    runDir: string,
    private readonly listener?: EventListener,
  ) {
    this.file = join(runDir, "events.jsonl");
  }

  event(kind: string, data: Record<string, unknown> = {}): TraceEvent {
    const e: TraceEvent = { ts: new Date().toISOString(), kind, ...data };
    appendFileSync(this.file, `${JSON.stringify(e)}\n`);
    this.listener?.(this.runId, e);
    return e;
  }
}

export function readEvents(runDir: string): TraceEvent[] {
  let raw = "";
  try {
    raw = readFileSync(join(runDir, "events.jsonl"), "utf8");
  } catch {
    return [];
  }
  return raw
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as TraceEvent);
}
