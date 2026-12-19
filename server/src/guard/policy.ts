// The tool guard. Runs as an SDK PreToolUse hook callback inside the tsf process, so no
// agent can read or edit it. Pure and deterministic: (role, tool, input) → allow | deny | ask.
//   allow → the call runs without a prompt (native deny rules and the sandbox still apply)
//   deny  → refused; the agent is told why so it can adapt
//   ask   → goes to you (terminal in M2, the UI's "Needs you" card in M3)
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import picomatch from "picomatch";
import type { Profile } from "../core/schemas.js";
import type { Role } from "../core/types.js";
import { ALWAYS_LOCKED } from "./diffguard.js";

export type Decision =
  { decision: "allow" } | { decision: "deny"; reason: string } | { decision: "ask"; reason: string };

export const ROLE_TOOLS: Record<Role, string[]> = {
  foreman: ["Read", "Grep", "Glob"],
  reviewer: ["Read", "Grep", "Glob"],
  builder: ["Read", "Grep", "Glob", "Edit", "Write", "Bash"],
  repairer: ["Read", "Grep", "Glob", "Edit", "Write", "Bash"],
  summarizer: [],
};

/** Never readable, never writable, by any role, anywhere. */
export const SECRET_PATTERNS = [
  "**/.env",
  "**/.env.*",
  "**/*.pem",
  "**/*.key",
  "**/id_rsa*",
  "**/id_ed25519*",
  "**/.netrc",
  "**/.npmrc",
  "**/.pypirc",
  "**/credentials*.json",
  "**/.credentials.json",
];

export interface PolicyContext {
  role: Role;
  worktree: string;
  profile: Pick<Profile, "diffGuard" | "tools">;
}

const isSecret = picomatch(SECRET_PATTERNS, { dot: true });
// Shell features that could chain, redirect, substitute or background a command.
const SHELL_META = /[;&|<>`\n\r]|\$\(|\$\{|\$[A-Za-z_]/;

/** Resolve a path the way the OS will, following symlinks of the deepest existing ancestor. */
function realish(p: string): string {
  let cur = resolve(p);
  const tail: string[] = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    tail.unshift(cur.slice(parent.length + 1));
    cur = parent;
  }
  const base = existsSync(cur) ? realpathSync(cur) : cur;
  return tail.length ? resolve(base, ...tail) : base;
}

/** Path relative to the worktree, or null if it escapes it. */
export function inside(worktree: string, p: string): string | null {
  const root = realish(worktree);
  const target = realish(isAbsolute(p) ? p : resolve(worktree, p));
  const rel = relative(root, target);
  if (rel === "") return ".";
  if (rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel)) return null;
  return rel.split(sep).join("/");
}

const deny = (reason: string): Decision => ({ decision: "deny", reason });

function checkPath(ctx: PolicyContext, p: unknown, write: boolean): Decision {
  if (typeof p !== "string" || !p) return deny("missing path");
  const rel = inside(ctx.worktree, p);
  if (rel === null) return deny(`path is outside the run worktree: ${p}`);
  if (rel !== "." && isSecret(rel)) return deny(`secret-like file is off limits: ${rel}`);
  if (write) {
    const locked = picomatch([...ALWAYS_LOCKED, ...ctx.profile.diffGuard.lockedPaths], { dot: true });
    if (locked(rel))
      return deny(`protected path (factory config, git, secrets or locked by profile): ${rel}`);
  }
  return { decision: "allow" };
}

function matchesPrefix(cmd: string, prefixes: string[]): boolean {
  return prefixes.some((p) => cmd === p || cmd.startsWith(`${p} `));
}

export function checkBash(ctx: PolicyContext, command: unknown): Decision {
  if (typeof command !== "string" || !command.trim()) return deny("empty command");
  // Check the raw string first: normalising whitespace would turn a newline into a space.
  if (SHELL_META.test(command)) {
    return deny(
      "shell chaining, redirection, substitution and variables are not allowed; run one plain command",
    );
  }
  const cmd = command.trim().replace(/[ \t]+/g, " ");
  // Arguments must not point outside the worktree or at secrets.
  for (const arg of cmd.split(" ").map((a) => a.replace(/^['"]|['"]$/g, ""))) {
    if (arg.startsWith("-")) continue;
    if (
      arg.startsWith("~") ||
      arg.includes("..") ||
      (isAbsolute(arg) && inside(ctx.worktree, arg) === null)
    ) {
      return deny(`argument points outside the run worktree: ${arg}`);
    }
    if (isSecret(arg.replace(/^\.\//, ""))) return deny(`secret-like file is off limits: ${arg}`);
  }
  const { allow, ask } = ctx.profile.tools.bash;
  if (matchesPrefix(cmd, ask)) return { decision: "ask", reason: `needs your approval: ${cmd}` };
  if (matchesPrefix(cmd, allow)) return { decision: "allow" };
  return deny(`command not on this role's allowlist. Allowed: ${allow.join(" | ")}`);
}

/** Tools the harness itself adds. StructuredOutput carries the schema-checked answer
 *  (found in the bundled CLI, v2.1.353); it has no side effects. */
export const HARNESS_TOOLS = ["StructuredOutput"];

export function decide(ctx: PolicyContext, tool: string, input: Record<string, unknown>): Decision {
  if (HARNESS_TOOLS.includes(tool)) return { decision: "allow" };
  if (!ROLE_TOOLS[ctx.role].includes(tool)) return deny(`${tool} is not available to the ${ctx.role}`);
  switch (tool) {
    case "Read":
      return checkPath(ctx, input.file_path, false);
    case "Grep":
    case "Glob":
      return checkPath(ctx, (input.path as string | undefined) ?? ctx.worktree, false);
    case "Edit":
    case "Write":
      return checkPath(ctx, input.file_path, true);
    case "Bash":
      if (input.run_in_background) return deny("background commands are not allowed");
      return checkBash(ctx, input.command);
    default:
      return deny(`unknown tool ${tool}`);
  }
}
