import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Config {
  /** Folder holding the factory code (.tsf). */
  codeDir: string;
  /** Folder holding mutable factory state: settings.json, SYSTEM_PROMPT.md, themes/, data/. */
  homeDir: string;
  dataDir: string;
  /** The codebase the factory sits next to; cwd of the agent's coding tools. */
  workspace: string;
  port: number;
  host: string;
  token: string;
  /** Force the mocked runtime even when a provider key exists. */
  mock: boolean;
  /** Skip timers (cron, pulse) – used by tests that drive time themselves. */
  noTimers: boolean;
}

const PROVIDER_KEYS = ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "HF_TOKEN"];

/** Minimal .env reader. Existing process.env values win. */
export function loadEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
    if (process.env[key] === undefined && value !== "") process.env[key] = value;
  }
  return out;
}

export function hasProviderKey(): boolean {
  return PROVIDER_KEYS.some((k) => !!process.env[k]);
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const codeDir = overrides.codeDir ?? resolve(dirname(fileURLToPath(import.meta.url)), "..");
  // Empty environment values count as unset.
  const homeDir = overrides.homeDir ?? (process.env.TSF_HOME || codeDir);
  const workspace = overrides.workspace ?? (process.env.TSF_WORKSPACE || resolve(codeDir, ".."));
  mkdirSync(homeDir, { recursive: true });

  loadEnvFile(join(workspace, ".env"));
  const envFile = join(homeDir, ".env");
  const fileEnv = loadEnvFile(envFile);

  let token = overrides.token ?? process.env.TSF_TOKEN ?? "";
  // A token inherited from a parent process must not override this factory's own .env.
  if (overrides.token === undefined && fileEnv.TSF_TOKEN) token = fileEnv.TSF_TOKEN;
  if (!token) {
    token = randomBytes(24).toString("hex");
    appendFileSync(envFile, `${existsSync(envFile) && !readFileSync(envFile, "utf8").endsWith("\n") ? "\n" : ""}TSF_TOKEN=${token}\n`);
    process.env.TSF_TOKEN = token;
  }
  const dataDir = overrides.dataDir ?? join(homeDir, "data");
  for (const d of [dataDir, join(dataDir, "pages"), join(dataDir, "images"), join(dataDir, "jobs"), join(homeDir, "themes")]) {
    mkdirSync(d, { recursive: true });
  }
  const sys = join(homeDir, "SYSTEM_PROMPT.md");
  if (!existsSync(sys)) {
    const template = join(codeDir, "SYSTEM_PROMPT.md");
    writeFileSync(sys, existsSync(template) && template !== sys ? readFileSync(template, "utf8") : "You are the agent inside a Tiny Software Factory.\n");
  }
  return {
    codeDir,
    homeDir,
    dataDir,
    workspace,
    port: overrides.port ?? Number(fileEnv.TSF_PORT || process.env.TSF_PORT || 4900),
    // Loopback always, except inside a container (TSF_SANDBOX=1), where the port is published
    // to the host's loopback by the container runtime. See the skill's sandbox cookbook.
    host: process.env.TSF_SANDBOX === "1" && process.env.TSF_BIND ? process.env.TSF_BIND : "127.0.0.1",
    token,
    mock: overrides.mock ?? (process.env.TSF_MOCK === "1" || !hasProviderKey()),
    noTimers: overrides.noTimers ?? false,
  };
}
