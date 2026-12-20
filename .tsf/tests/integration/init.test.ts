// /tsf init: copies the template into a target, with new ports and a new token, and never
// changes the template. The initialized copy must boot and pass its own parity check.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const tsfDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const template = join(tsfDir, "..");
const script = join(template, ".claude", "skills", "tsf", "scripts", "init.mjs");
const SKIP = new Set(["node_modules", "data", "dist", "results", ".env"]);
const temps: string[] = [];
after(() => {
  for (const t of temps) {
    unlinkJunction(join(t, ".tsf", "node_modules"));
    rmSync(t, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

function files(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p, base) : [relative(base, p)];
  });
}

/** Hash of every template file init is allowed to read (names and contents). */
function fingerprint(): string {
  const h = createHash("sha256");
  for (const root of [join(template, ".tsf"), join(template, ".claude", "skills", "tsf")]) {
    for (const f of files(root).sort()) h.update(f).update(readFileSync(join(root, f)));
  }
  return h.digest("hex");
}

function unlinkJunction(link: string): void {
  if (!existsSync(link)) return;
  assert.ok(lstatSync(link).isSymbolicLink(), "refusing to remove a real node_modules folder");
  rmdirSync(link); // removes the link only
}

function init(target: string, ...flags: string[]) {
  const r = spawnSync(process.execPath, [script, target, ...flags], { encoding: "utf8" });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

test("init copies the factory, picks ports, makes a token, and leaves the template untouched", async () => {
  const before = fingerprint();
  const target = mkdtempSync(join(tmpdir(), "tsf-init-"));
  temps.push(target);
  writeFileSync(join(target, "README.md"), "# an existing project\n");

  const r = init(target);
  assert.equal(r.status, 0, r.err);
  const summary = JSON.parse(r.out);
  assert.equal(summary.ok, true);
  assert.ok(summary.port >= 4910 && summary.clientPort === summary.port + 1);

  for (const f of [".tsf/server/main.ts", ".tsf/harness_engineering/factory/extension.ts", ".tsf/client/src/App.tsx", ".tsf/SYSTEM_PROMPT.md", ".tsf/package.json", ".claude/skills/tsf/SKILL.md", ".claude/skills/tsf/cookbooks/configure.md"]) {
    assert.ok(existsSync(join(target, f)), `${f} was copied`);
  }
  for (const f of [".tsf/node_modules", ".tsf/data", ".tsf/client/dist"]) assert.ok(!existsSync(join(target, f)), `${f} is not copied`);

  const env = readFileSync(join(target, ".tsf", ".env"), "utf8");
  const token = /^TSF_TOKEN=([0-9a-f]{48})$/m.exec(env)?.[1];
  assert.ok(token, "a 48-hex token was generated");
  assert.match(env, new RegExp(`^TSF_PORT=${summary.port}$`, "m"));
  const templateEnv = join(template, ".tsf", ".env");
  if (existsSync(templateEnv)) assert.ok(!readFileSync(templateEnv, "utf8").includes(token!), "the token is new, not the template's");
  assert.match(readFileSync(join(target, ".env"), "utf8"), /^OPENROUTER_API_KEY=$/m);
  assert.match(readFileSync(join(target, ".gitignore"), "utf8"), /^\.tsf\/data\/$/m);
  assert.equal(readFileSync(join(target, "README.md"), "utf8"), "# an existing project\n", "existing files are left alone");

  assert.equal(fingerprint(), before, "the template is byte-for-byte unchanged");

  // Running init again without --force must refuse; with --force it keeps the token and port.
  assert.notEqual(init(target).status, 0);
  assert.equal(init(target, "--force").status, 0);
  assert.equal(readFileSync(join(target, ".tsf", ".env"), "utf8"), env);

  // The initialized factory boots and passes its own parity check (dependencies are linked
  // from the template instead of installed, to keep the test fast).
  symlinkSync(join(tsfDir, "node_modules"), join(target, ".tsf", "node_modules"), "junction");
  const cleanEnv: Record<string, string | undefined> = { ...process.env, TSF_MOCK: "1" };
  for (const k of ["TSF_HOME", "TSF_WORKSPACE", "TSF_TOKEN", "TSF_PORT"]) delete cleanEnv[k];
  const server = spawn(process.execPath, ["server/main.ts"], { cwd: join(target, ".tsf"), env: cleanEnv, stdio: ["ignore", "pipe", "pipe"] });
  const exited = new Promise((res) => server.once("exit", res));
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  try {
    const deadline = Date.now() + 30_000;
    let state: any = null;
    while (Date.now() < deadline && !state) {
      await new Promise((res) => setTimeout(res, 250));
      state = await fetch(`http://127.0.0.1:${summary.port}/api/state`, { headers: { Authorization: `Bearer ${token}` } }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    }
    assert.ok(state, `the initialized factory answers on its own port\n${log}`);
    assert.equal(state.status.state, "idle");
    assert.equal(state.workspace.toLowerCase(), target.toLowerCase());
    const send = await fetch(`http://127.0.0.1:${summary.port}/api/agent/message`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ text: "ping" }) });
    assert.equal(send.status, 200);
  } finally {
    server.kill();
    await exited;
  }
  try {
    const parity = spawnSync(process.execPath, ["--test", "tests/unit/parity.test.ts"], { cwd: join(target, ".tsf"), encoding: "utf8", env: cleanEnv, timeout: 120_000 });
    assert.equal(parity.status, 0, parity.stdout + parity.stderr);
  } finally {
    // Unlink the junction (not its contents) before cleanup, so the template's node_modules
    // cannot be touched by the recursive delete of the temp folder.
    unlinkJunction(join(target, ".tsf", "node_modules"));
  }
});

test("init refuses to write into the template", () => {
  const before = fingerprint();
  assert.notEqual(init(template).status, 0);
  assert.notEqual(init(join(template, "examples", "inside-template")).status, 0);
  assert.equal(fingerprint(), before);
});
