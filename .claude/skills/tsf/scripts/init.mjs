#!/usr/bin/env node
// /tsf init: copy the factory template into a target project.
//
//   node .claude/skills/tsf/scripts/init.mjs <target-path> [--force] [--install]
//
// Copies .claude/skills/tsf/ and .tsf/ (without node_modules, data, .env or test output),
// picks two free ports, generates a bearer token, writes .tsf/.env and .env placeholders.
// It only ever reads from the template; the template is never modified.
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, realpathSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const template = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const targetArg = args.find((a) => !a.startsWith("--"));

function fail(message) {
  console.error(`init: ${message}`);
  process.exit(1);
}

if (!targetArg) fail("usage: init.mjs <target-path> [--force] [--install]");
if (!existsSync(join(template, ".tsf", "server", "main.ts"))) fail(`template not found at ${template}`);

const target = resolve(process.cwd(), targetArg);
mkdirSync(target, { recursive: true });
const realTarget = realpathSync(target);
const realTemplate = realpathSync(template);
if (realTarget === realTemplate) fail("the target is the template itself. Choose another directory; the template is never modified.");
if ((realTarget + sep).startsWith(realTemplate + sep)) fail("the target is inside the template. Choose a directory outside it.");
if (existsSync(join(target, ".tsf")) && !flags.has("--force")) fail(`${join(target, ".tsf")} already exists. Use --force to overwrite the factory code (data, settings and .env are kept).`);

const SKIP = new Set(["node_modules", "data", ".env", "results", "dist"]);
const keepExisting = new Set(["settings.json", "SYSTEM_PROMPT.md"]);

function copyTree(from, to) {
  cpSync(from, to, {
    recursive: true,
    force: true,
    filter: (src) => {
      const rel = relative(from, src);
      if (!rel) return true;
      const parts = rel.split(sep);
      if (parts.some((p) => SKIP.has(p))) return false;
      // On --force, leave the target's own settings and prompt alone.
      if (flags.has("--force") && parts.length === 1 && keepExisting.has(parts[0]) && existsSync(join(to, rel))) return false;
      if (parts[0] === "themes" && parts.length > 1 && existsSync(join(to, rel))) return false;
      return true;
    },
  });
}

function portFree(port) {
  return new Promise((done) => {
    const s = createServer();
    s.once("error", () => done(false));
    s.listen(port, "127.0.0.1", () => s.close(() => done(true)));
  });
}

async function pickPorts() {
  // The template keeps 4900/4901. Each mounted factory gets its own pair, ten apart.
  for (let port = 4910; port < 5900; port += 10) {
    if ((await portFree(port)) && (await portFree(port + 1))) return [port, port + 1];
  }
  fail("no free port pair found between 4910 and 5900");
}

copyTree(join(template, ".claude", "skills", "tsf"), join(target, ".claude", "skills", "tsf"));
copyTree(join(template, ".tsf"), join(target, ".tsf"));

const envFile = join(target, ".tsf", ".env");
let port;
let clientPort;
let tokenWritten = false;
if (existsSync(envFile)) {
  const env = readFileSync(envFile, "utf8");
  port = Number(/^TSF_PORT=(\d+)/m.exec(env)?.[1]);
  clientPort = Number(/^TSF_CLIENT_PORT=(\d+)/m.exec(env)?.[1]);
}
if (!port) {
  [port, clientPort] = await pickPorts();
  writeFileSync(envFile, `# Written by /tsf init. Keep this file out of version control.\nTSF_PORT=${port}\nTSF_CLIENT_PORT=${clientPort}\nTSF_TOKEN=${randomBytes(24).toString("hex")}\n`);
  tokenWritten = true;
}

const rootEnv = join(target, ".env");
if (!existsSync(rootEnv)) {
  writeFileSync(rootEnv, `# Provider keys for the factory agent. One key is enough.\n# OpenRouter lets each model tier point at a different vendor.\nOPENROUTER_API_KEY=\n# ANTHROPIC_API_KEY=\n# OPENAI_API_KEY=\n`);
} else if (!/^OPENROUTER_API_KEY=/m.test(readFileSync(rootEnv, "utf8")) && !/^(ANTHROPIC|OPENAI)_API_KEY=/m.test(readFileSync(rootEnv, "utf8"))) {
  appendFileSync(rootEnv, `\n# Provider key for the Tiny Software Factory agent\nOPENROUTER_API_KEY=\n`);
}

const ignore = join(target, ".gitignore");
const wanted = [".env", ".tsf/.env", ".tsf/data/", ".tsf/node_modules/", ".tsf/client/dist/", ".tsf/tests/e2e/results/"];
const current = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
const missing = wanted.filter((line) => !current.split(/\r?\n/).includes(line));
if (missing.length) appendFileSync(ignore, `${current && !current.endsWith("\n") ? "\n" : ""}\n# Tiny Software Factory\n${missing.join("\n")}\n`);

let installed = false;
if (flags.has("--install")) {
  // Fixed command strings run through the shell (npm is a .cmd shim on Windows).
  const opts = { cwd: join(target, ".tsf"), stdio: "inherit", shell: true };
  installed = spawnSync("npm install --no-audit --no-fund", opts).status === 0 && spawnSync("npm run build", opts).status === 0;
  if (!installed) console.error("init: npm install or build failed; run them by hand in .tsf/");
}

console.log(JSON.stringify({
  ok: true,
  template,
  target,
  port,
  clientPort,
  url: `http://127.0.0.1:${port}`,
  tokenGenerated: tokenWritten,
  installed,
  next: installed ? ["cd " + join(target, ".tsf"), "npm start"] : ["cd " + join(target, ".tsf"), "npm install", "npm run build", "npm start"],
}, null, 2));
