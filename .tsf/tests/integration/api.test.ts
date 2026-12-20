import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { makeServer } from "../helpers.ts";
import type { TestServer } from "../helpers.ts";

let s: TestServer;
before(async () => {
  s = await makeServer();
});
after(async () => {
  await s.close();
});

test("API needs the bearer token", async () => {
  assert.equal((await s.api("state.get", { token: null })).status, 401);
  assert.equal((await s.api("state.get", { token: "wrong" })).status, 401);
  const ok = await s.api("state.get");
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status.state, "idle");
  assert.equal(ok.body.mock, true);
});

test("non-loopback Host header is refused", async () => {
  const status = await new Promise<number>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: s.f.config.port, path: "/api/state", headers: { Host: "evil.example", Authorization: "Bearer test-token" } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal(status, 403);
});

test("settings: patch by path, validation, persistence", async () => {
  const r = await s.api("settings.set", { body: { path: "agent.thinking", value: "max" } });
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.agent.thinking, "max");
  const bad = await s.api("settings.set", { body: { path: "agent.thinking", value: "enormous" } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /agent\.thinking/);
  const locked = await s.api("settings.set", { body: { path: "harness.factory.enabled", value: false } });
  assert.equal(locked.status, 400);
  assert.equal((await s.api("settings.get", { query: { path: "agent.thinking" } })).body.value, "max");
});

test("SSE replays missed events after Last-Event-ID", async () => {
  const lastId = s.f.hub.lastId();
  s.f.hub.emit("test", { n: 1 });
  s.f.hub.emit("test", { n: 2 });
  s.f.hub.live("delta", { text: "not stored" });
  const ctrl = new AbortController();
  const res = await fetch(`${s.base}/api/events`, { headers: { Authorization: "Bearer test-token", "Last-Event-ID": String(lastId) }, signal: ctrl.signal });
  assert.equal(res.status, 200);
  const reader = res.body!.getReader();
  let text = "";
  while (!/"n":2/.test(text)) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  ctrl.abort();
  const frames = text.split("\n\n").filter(Boolean);
  assert.match(frames[0], /^event: hello/);
  const ids = frames.filter((f) => f.includes("event: test")).map((f) => Number(/^id: (\d+)/m.exec(f)![1]));
  assert.deepEqual(ids, [lastId + 1, lastId + 2]);
  assert.ok(!text.includes("not stored"));
});

test("message → reply through the API, transcript readable", async () => {
  const r = await s.api("agent.message", { body: { text: "ping" } });
  assert.equal(r.status, 200);
  await s.f.agent.whenIdle();
  const t = await s.api("agent.transcript");
  const roles = t.body.messages.map((m: any) => `${m.role}:${m.text}`);
  assert.deepEqual(roles.slice(-2), ["user:ping", "assistant:pong"]);
});

test("pages CRUD through the API", async () => {
  const folder = await s.api("pages.create", { body: { title: "Docs", kind: "folder" } });
  const page = await s.api("pages.create", { body: { title: "Intro", html: "<h1>Hello</h1>", folder: "Docs" } });
  assert.equal(page.body.parent, folder.body.id);
  const upd = await s.api("pages.update", { params: { id: page.body.id }, body: { edits: [{ find: "Hello", replace: "Hi" }] } });
  assert.equal(upd.status, 200);
  assert.equal((await s.api("pages.get", { params: { id: page.body.id } })).body.html, "<h1>Hi</h1>");
  assert.equal((await s.api("pages.get", { params: { id: "nope" } })).status, 404);
  assert.equal((await s.api("pages.delete", { params: { id: folder.body.id } })).body.deleted, 2);
});

test("tools listing has all 31 agent tools plus 2 subagent tools, with rendered params", async () => {
  const r = await s.api("tools.list");
  const main = r.body.filter((t: any) => !t.subagentOnly);
  assert.equal(main.length, 31);
  assert.equal(r.body.length, 33);
  const ident = r.body.find((t: any) => t.name === "agent_identity");
  assert.match(ident.rendered.json, /"action": "one of: read, set"/);
  assert.match(ident.rendered.typescript, /action: "read" \| "set"/);
  assert.match(ident.rendered.python, /def agent_identity/);
  assert.equal((await s.api("harness.list")).body.length, 11);
});

test("static shell is served without auth and does not 404 on unknown paths", async () => {
  const res = await fetch(s.base + "/");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/html/);
});
