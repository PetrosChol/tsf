import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FACTORY_DIR } from "./profile.js";
import type { Run } from "./types.js";

export function runsDir(repo: string): string {
  return join(repo, FACTORY_DIR, "runs");
}

export function runDir(repo: string, runId: string): string {
  return join(runsDir(repo), runId);
}

/** Atomic checkpoint: a crash never leaves a half-written run.json. */
export function saveRun(run: Run): void {
  const dir = runDir(run.repo, run.id);
  mkdirSync(dir, { recursive: true });
  run.updatedAt = new Date().toISOString();
  const tmp = join(dir, "run.json.tmp");
  writeFileSync(tmp, `${JSON.stringify(run, null, 2)}\n`);
  renameSync(tmp, join(dir, "run.json"));
}

export function loadRun(repo: string, runId: string): Run {
  return JSON.parse(readFileSync(join(runDir(repo, runId), "run.json"), "utf8")) as Run;
}

export function listRuns(repo: string): Run[] {
  let ids: string[] = [];
  try {
    ids = readdirSync(runsDir(repo));
  } catch {
    return [];
  }
  return ids
    .flatMap((id) => {
      try {
        return [loadRun(repo, id)];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function writeRunFile(run: Run, name: string, content: string): string {
  const file = join(runDir(run.repo, run.id), name);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, content);
  return file;
}
