// Fingerprints of the protected machinery/config directories, taken before and after every
// agent phase. Any change (even one the diff-guard would not see, e.g. in the main repo
// rather than the worktree) stops the run.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SKIP = new Set(["runs", "node_modules", ".venv", "__pycache__"]);

function walk(root: string, dir: string, out: Map<string, string>) {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries.sort()) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) walk(root, p, out);
    else out.set(relative(root, p), createHash("sha256").update(readFileSync(p)).digest("hex"));
  }
}

export type Snapshot = Map<string, string>;

/** `roots` are base directories (main repo, worktree); `dirs` are protected dirs inside each. */
export function snapshot(roots: string[], dirs = [".factory", ".claude"]): Snapshot {
  const out: Snapshot = new Map();
  for (const root of roots) {
    for (const d of dirs) {
      const files = new Map<string, string>();
      walk(join(root, d), join(root, d), files);
      for (const [k, v] of files) out.set(`${root}::${d}/${k}`, v);
    }
  }
  return out;
}

export function compare(before: Snapshot, after: Snapshot): string[] {
  const changes: string[] = [];
  for (const [k, v] of before) {
    if (!after.has(k)) changes.push(`removed ${k}`);
    else if (after.get(k) !== v) changes.push(`modified ${k}`);
  }
  for (const k of after.keys()) if (!before.has(k)) changes.push(`added ${k}`);
  return changes;
}
