import { execFileSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SAMPLE = resolve(dirname(fileURLToPath(import.meta.url)), "../../../sample/expense-cli");

const SKIP = /\/(\.venv|__pycache__|\.pytest_cache|\.ruff_cache|runs)(\/|$)/;

/** Copy the sample project to `dest` as a fresh git repo (the proof target). */
export function makeSampleRepo(dest: string, identity?: { name: string; email: string }): string {
  if (existsSync(dest)) throw new Error(`${dest} already exists`);
  cpSync(SAMPLE, dest, { recursive: true, filter: (s) => !SKIP.test(s) });
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dest, stdio: "pipe" });
  g("init", "-q", "-b", "main");
  if (identity) {
    g("config", "user.name", identity.name);
    g("config", "user.email", identity.email);
  }
  g("add", "-A");
  g("commit", "-q", "-m", "expense-cli: initial");
  return dest;
}
