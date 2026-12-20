import assert from "node:assert/strict";
import { test } from "node:test";
import { makeFactory, waitFor } from "../helpers.ts";

test("ping → pong, and the transcript survives a restart", async () => {
  let t = await makeFactory();
  assert.equal(await t.say("ping"), "pong");
  const before = t.f.agent.transcript().messages.length;
  const session = t.f.agent.sessionId;
  t = await t.reopen();
  assert.equal(t.f.agent.sessionId, session);
  assert.equal(t.f.agent.transcript().messages.length, before);
  assert.equal(t.f.agent.getCounters().tokensOut > 0, true);
  await t.close();
});

test("a queued message accepted before a restart is delivered after it", async () => {
  let t = await makeFactory();
  // Insert a pending item without starting a run, as if the server died right after accepting it.
  t.f.db.run("INSERT INTO inbox(source, label, text, mode, status, created_at) VALUES('engineer', '', 'ping', 'queue', 'pending', ?)", Date.now());
  t = await t.reopen();
  await t.f.agent.whenIdle();
  assert.equal(t.lastReply(), "pong");
  await t.close();
});

test("busy: queue mode waits for the run, steer mode joins it", async () => {
  const t = await makeFactory({ mockDelayMs: 40 });
  t.f.settings.set("agent.busyMode", "queue", "engineer");
  t.f.agent.enqueue({ source: "engineer", text: 'tool:tsf_context {"action":"status"}\nsay:first done' });
  await waitFor(() => t.f.agent.isBusy());
  const queued = t.f.agent.enqueue({ source: "engineer", text: "ping" });
  assert.equal(queued.mode, "queue");
  assert.equal(t.f.agent.pending().length, 1);
  await t.f.agent.whenIdle();
  let texts = t.f.agent.transcript().messages.filter((m) => m.role !== "toolResult").map((m) => `${m.role}:${m.text}`);
  assert.deepEqual(texts.slice(-3), ["assistant:first done", "user:ping", "assistant:pong"]);

  t.f.settings.set("agent.busyMode", "steer", "engineer");
  t.f.agent.enqueue({ source: "engineer", text: 'tool:tsf_context {"action":"status"}\ntool:tsf_context {"action":"status"}\nsay:never said' });
  await waitFor(() => t.f.agent.isBusy());
  t.f.agent.enqueue({ source: "engineer", text: "ping" });
  assert.equal(t.f.agent.pending().length, 0, "steered messages do not wait in the queue");
  await t.f.agent.whenIdle();
  texts = t.f.agent.transcript().messages.map((m) => `${m.role}:${m.text}`);
  assert.equal(texts[texts.length - 1], "assistant:pong", "the steering message redirected the run");
  await t.close();
});

test("stop aborts the run and the agent goes back to idle", async () => {
  const t = await makeFactory({ mockDelayMs: 200 });
  t.f.agent.enqueue({ source: "engineer", text: 'tool:tsf_context {"action":"status"}\nsay:should not finish' });
  await waitFor(() => t.f.agent.isBusy());
  assert.deepEqual(t.f.agent.stop(), { stopped: true });
  await t.f.agent.whenIdle();
  assert.equal(t.f.agent.getStatus().state, "idle");
  assert.notEqual(t.lastReply(), "should not finish");
  assert.equal(await t.say("ping"), "pong", "the next message still works");
  await t.close();
});

test("self-modification applies from the next request: disabled tool is gone mid-run", async () => {
  const t = await makeFactory();
  // Step 1 disables coding tools; step 2 tries bash in the same run and must find it unavailable.
  const reply = await t.say('tool:tsf_settings {"action":"set","path":"harness.coding-tools.enabled","value":false}\ntool:bash {"command":"echo hi"}\nsay:end');
  assert.match(reply, /bash is not enabled/);
  const tools = t.f.extensions.tools();
  for (const name of ["read", "write", "edit", "bash"]) assert.equal(tools.find((x) => x.name === name)!.enabled, false);
  await t.close();
});

test("lesson demo: disable all coding tools, set thinking to max", async () => {
  const t = await makeFactory();
  const reply = await t.say("disable all coding tools. update thinking level to max");
  assert.match(reply, /Done/);
  assert.equal(t.f.settings.all().agent.thinking, "max");
  assert.equal(t.f.settings.all().harness["coding-tools"].enabled, false);
  const changes = t.f.traces.list({ kind: "self_change" });
  assert.equal(changes.length, 2, "every self-change is traced");
  await t.close();
});

test("agent cannot raise limits, disable the factory extension, or exceed ceilings", async () => {
  const t = await makeFactory();
  let r = await t.f.extensions.call("tsf_settings", { action: "set", path: "limits.maxSubagentBudgetUsd", value: 100 });
  assert.equal(r.isError, true);
  assert.match(r.text, /only be changed by the engineer/);
  r = await t.f.extensions.call("tsf_settings", { action: "set", path: "harness.factory.enabled", value: false });
  assert.equal(r.isError, true);
  r = await t.f.extensions.call("tsf_settings", { action: "set", path: "subagents.defaults.budgetUsd", value: 50 });
  assert.equal(r.isError, undefined);
  assert.equal(t.f.settings.all().subagents.defaults.budgetUsd, t.f.settings.all().limits.maxSubagentBudgetUsd, "clamped to the hard max");
  assert.throws(() => t.f.settings.set("subagents.defaults.budgetUsd", 50, "engineer"), /Raise the limit first/);
  await t.close();
});

test("compaction: background at the first threshold, blocking at the second", async () => {
  const t = await makeFactory();
  t.f.settings.set("context.keepRecentTokens", 40, "engineer");
  // Thresholds are validated against sane minimums, so shrink the model window instead.
  t.f.settings.set("models.stack.A.context", 3000, "engineer");
  const th = t.f.agent.thresholds();
  assert.ok(th.background < th.blocking && th.blocking <= 2700);

  const filler = "x".repeat(2000);
  const events: string[] = [];
  t.f.hub.on((e) => e.type === "compaction" && events.push(`${e.data.state}:${e.data.reason}`));
  for (let i = 0; i < 8 && !events.length; i++) await t.say(`say:${filler} ${i}`.replace("say:", "tool:tsf_context {\"action\":\"status\"}\nsay:"));
  await waitFor(() => events.includes("done:background") || events.includes("done:blocking"));
  assert.ok(events[0].startsWith("started:"), `compaction ran (${events.join(", ")})`);
  const tr = t.f.agent.transcript();
  assert.ok(tr.compactedBeforeSeq > 0);
  assert.match(JSON.stringify(t.f.agent.loadContext()[0]), /context-summary/);
  assert.ok(t.f.traces.list({ kind: "compaction" }).length >= 1);
  assert.equal(await t.say("ping"), "pong", "the conversation continues on the compacted context");

  // Blocking: force usage above the hard threshold and check the next request waits for a summary.
  events.length = 0;
  (t.f.agent as any).contextUsed = th.blocking + 1;
  await t.say("ping");
  assert.ok(events.includes("started:blocking") && events.includes("done:blocking"), events.join(", "));
  await t.close();
});

test("new session archives the transcript and resets counters", async () => {
  const t = await makeFactory();
  await t.say("ping");
  const old = t.f.agent.sessionId;
  await t.f.agent.newSession("engineer");
  assert.notEqual(t.f.agent.sessionId, old);
  assert.equal(t.f.agent.transcript().messages.length, 0);
  assert.equal(t.f.agent.getCounters().tokensIn, 0);
  assert.equal(await t.say("ping"), "pong");
  await t.close();
});

test("prompt assembly: system file, snippets, extension prompts, preferences, custom prompts", async () => {
  const t = await makeFactory();
  t.f.identity.set("Test Bot", "engineer");
  t.f.preferences.create("Use metric units", "style");
  t.f.prompt.createSnippet({ kind: "custom", text: "CUSTOM-MARKER" }, "engineer");
  const p = t.f.prompt.assemble();
  assert.match(p, /You are Test Bot/);
  assert.match(p, /Keep replies short/);
  assert.match(p, /Use metric units/);
  assert.match(p, /## Factory control/);
  assert.ok(p.indexOf("CUSTOM-MARKER") > p.indexOf("## Factory control"), "custom prompts come last");
  t.f.settings.set("harness.tsf.enabled", false, "engineer");
  assert.doesNotMatch(t.f.prompt.assemble(), /## Factory control/);
  await t.close();
});
