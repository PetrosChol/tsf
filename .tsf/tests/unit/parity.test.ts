// Agentic access parity: a UI control without an agent tool is a bug, and this test is how
// that bug gets caught. It fails when
//   1. a route has neither a tool nor an allowed exemption,
//   2. a route names a tool that does not exist,
//   3. a route has no handler, or a handler has no route,
//   4. the client or CLI calls a route id that is not in the table, or reaches /api another way.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { EXEMPT_REASONS, ROUTES } from "../../shared/routes.ts";
import { HANDLERS } from "../../server/api.ts";
import { makeFactory } from "../helpers.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function sources(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "dist" || name === "node_modules" ? [] : sources(p);
    return /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

test("every route is covered by an agent tool or an allowed exemption", async () => {
  const t = await makeFactory();
  const tools = new Set(t.f.extensions.toolNames());
  const problems: string[] = [];
  for (const r of ROUTES) {
    if (r.tool && r.exempt) problems.push(`${r.id}: has both a tool and an exemption`);
    else if (r.tool) {
      if (!tools.has(r.tool)) problems.push(`${r.id}: names tool "${r.tool}", which no extension provides`);
    } else if (!r.exempt || !(r.exempt in EXEMPT_REASONS)) problems.push(`${r.id}: no agent tool. Add the tool in the same change, or an exemption with a reason.`);
  }
  await t.close();
  assert.deepEqual(problems, []);
});

test("routes and handlers match one to one", () => {
  const special = new Set(["events.stream", "images.get"]); // served directly by http.ts
  const ids = ROUTES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "route ids are unique");
  assert.deepEqual(ids.filter((id) => !special.has(id) && !HANDLERS[id]), [], "routes without a handler");
  assert.deepEqual(Object.keys(HANDLERS).filter((id) => !ids.includes(id)), [], "handlers without a route");
});

test("exemptions stay limited to transport and the conversation channel", () => {
  const exempt = ROUTES.filter((r) => r.exempt).map((r) => r.id).sort();
  assert.deepEqual(exempt, ["agent.message", "agent.queue.drop", "agent.stop", "events.stream"]);
});

test("client and CLI reach the server only through declared route ids", () => {
  const ids = new Set(ROUTES.map((r) => r.id));
  const files = [...sources(join(root, "client", "src")), ...sources(join(root, "cli"))];
  assert.ok(files.length > 0, "client and CLI sources exist");
  const problems: string[] = [];
  let calls = 0;
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/\bapi(?:<[^>]*>)?\(\s*["'`]([^"'`]+)["'`]/g)) {
      calls++;
      if (!ids.has(m[1])) problems.push(`${file}: api("${m[1]}") is not in shared/routes.ts`);
    }
    // Raw fetches to /api are only allowed in the two transport modules.
    if (/fetch\([^)]*\/api\//.test(src) && !/[\\/](api|client)\.ts$/.test(file)) problems.push(`${file}: calls /api directly; go through api("<route id>")`);
  }
  assert.ok(calls > 20, `expected the client to use many routes, found ${calls}`);
  assert.deepEqual(problems, []);
});

test("every agent tool (except the pi coding tools) can be reached by the engineer too", async () => {
  // The reverse direction: a tool the UI/API cannot match would be an agent-only power.
  const t = await makeFactory();
  const covered = new Set(ROUTES.map((r) => r.tool).filter(Boolean));
  const agentOnly = t.f.extensions.tools().filter((x) => !x.subagentOnly && x.extension !== "coding-tools" && !covered.has(x.name)).map((x) => x.name);
  await t.close();
  assert.deepEqual(agentOnly, []);
});
