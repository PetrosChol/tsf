// All git operations are plain deterministic code. Agents never run commit/push;
// this module has no push or merge function on purpose (v1).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}

export async function repoRoot(path: string): Promise<string> {
  return (await git(path, ["rev-parse", "--show-toplevel"])).trim();
}

export async function headSha(repo: string): Promise<string> {
  return (await git(repo, ["rev-parse", "HEAD"])).trim();
}

export async function isDirty(repo: string): Promise<boolean> {
  return (await git(repo, ["status", "--porcelain"])).trim().length > 0;
}

export async function createWorktree(repo: string, path: string, branch: string, base: string) {
  mkdirSync(dirname(path), { recursive: true });
  await git(repo, ["worktree", "add", "-b", branch, path, base]);
}

export async function removeWorktree(repo: string, path: string) {
  await git(repo, ["worktree", "remove", "--force", path]);
}

export interface ChangedFile {
  status: string; // A, M, D, T …
  path: string;
}

export interface Diff {
  patch: string;
  hash: string;
  files: ChangedFile[];
  added: { path: string; line: string }[];
  stat: string;
}

/** Stage everything in the run worktree and describe the change against the run's base. */
export async function diffAgainstBase(worktree: string, base: string): Promise<Diff> {
  await git(worktree, ["add", "-A"]);
  const patch = await git(worktree, ["diff", "--cached", "--binary", "--no-color", base]);
  const nameStatus = await git(worktree, ["diff", "--cached", "--name-status", "--no-renames", base]);
  const zero = await git(worktree, ["diff", "--cached", "-U0", "--no-color", "--no-renames", base]);
  const stat = await git(worktree, ["diff", "--cached", "--stat", base]);
  const files = nameStatus
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [status = "", ...rest] = l.split("\t");
      return { status, path: rest.join("\t") };
    });
  const added: Diff["added"] = [];
  let current = "";
  for (const line of zero.split("\n")) {
    if (line.startsWith("+++ ")) current = line.replace(/^\+\+\+ (b\/)?/, "");
    else if (line.startsWith("+") && !line.startsWith("+++"))
      added.push({ path: current, line: line.slice(1) });
  }
  return { patch, hash: sha256(patch), files, added, stat: stat.trim() };
}

/** Commits only if the staged diff is byte-for-byte the one you approved. */
export async function commitApproved(
  worktree: string,
  base: string,
  approvedHash: string,
  message: string,
): Promise<string> {
  const now = await diffAgainstBase(worktree, base);
  if (now.hash !== approvedHash) {
    throw new Error(
      `Refusing to commit: worktree diff ${now.hash.slice(0, 12)} ≠ approved ${approvedHash.slice(0, 12)}`,
    );
  }
  await git(worktree, ["commit", "--no-verify", "-m", message]);
  return (await git(worktree, ["rev-parse", "HEAD"])).trim();
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}
