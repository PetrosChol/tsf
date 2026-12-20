import assert from "node:assert/strict";
import { test } from "node:test";
import { minGapMinutes, nextRun, parseSchedule } from "../../server/services/cron.ts";
import { makeFactory, waitFor } from "../helpers.ts";

// ---------- pages ----------

test("pages: nested folders, move, reorder, edits, cascade delete", async () => {
  const t = await makeFactory();
  const p = t.f.pages;
  const a = p.create({ title: "A", kind: "folder" });
  const b = p.create({ title: "B", kind: "folder", folder: a.id });
  const one = p.create({ title: "One", html: "<p>one two</p>", folder: "B" });
  const two = p.create({ title: "Two", html: "<p>2</p>", folder: b.id });
  assert.equal(t.f.ui.focused(), two.id, "a new page opens");
  assert.deepEqual(p.flat().map((n) => n.title), ["A", "B", "One", "Two"]);
  p.update(two.id, { position: 0 });
  assert.deepEqual(p.tree()[0].children![0].children!.map((n) => n.title), ["Two", "One"]);
  p.update(one.id, { folder: "" });
  assert.equal(p.get(one.id)!.parent, "");
  p.update(one.id, { edits: [{ find: "two", replace: "2" }] });
  assert.equal(p.html(one.id), "<p>one 2</p>");
  assert.throws(() => p.update(one.id, { edits: [{ find: "missing", replace: "x" }] }), /not found/);
  assert.throws(() => p.update(a.id, { folder: b.id }), /into itself/);
  assert.equal(p.remove(a.id).deleted, 3);
  assert.equal(t.f.ui.focused(), null, "deleting the focused page unfocuses");
  await t.close();
});

test("pages: components expand at render time", async () => {
  const t = await makeFactory();
  await t.f.extensions.call("components_stash", { action: "save", name: "stat", html: "<b>STAT</b>" });
  const page = t.f.pages.create({ title: "P", html: "<div>{{component:stat}} {{component:none}}</div>" });
  assert.equal(t.f.pages.rendered(page.id), "<div><b>STAT</b> <!-- missing component: none --></div>");
  await t.close();
});

test("lesson demo: Python/TypeScript/Rust basics in nested folders", async () => {
  const t = await makeFactory();
  const reply = await t.say("explain the basics of python, typescript and rust. nested folders in our pages");
  assert.match(reply, /Language Basics/);
  const outline = t.f.pages.outline();
  for (const lang of ["Python", "TypeScript", "Rust"]) {
    assert.match(outline, new RegExp(`  - \\[folder\\] ${lang} `));
    assert.match(outline, new RegExp(`    - \\[page\\] ${lang} Basics `));
  }
  assert.equal(t.f.pages.get(t.f.ui.focused()!)!.title, "Start Here");
  assert.equal(t.f.agent.getCounters().toolCalls, 8);
  await t.close();
});

// ---------- cron ----------

test("cron schedule parsing", () => {
  assert.equal(parseSchedule("every 5m").minutes, 5);
  assert.equal(parseSchedule("Every 2 hours").minutes, 120);
  assert.equal(parseSchedule("every minute").minutes, 1);
  assert.throws(() => parseSchedule("sometimes"), /Cannot read schedule/);
  assert.throws(() => parseSchedule("61 * * * *"), /out of range/);
  const weekdays9 = parseSchedule("0 9 * * 1-5");
  const sat = new Date(2026, 10, 14, 12, 0, 0).getTime(); // a Saturday
  const next = new Date(nextRun(weekdays9, sat));
  assert.deepEqual([next.getDay(), next.getHours(), next.getMinutes()], [1, 9, 0]);
  assert.equal(minGapMinutes(parseSchedule("*/15 * * * *")), 15);
});

test("cron: agent is pushed back on tight schedules, firing queues into the session, history in traces", async () => {
  const t = await makeFactory();
  await t.say("explain the basics of python, typescript and rust. nested folders in our pages");
  const first = await t.say("add cron every minute, add a new file to each of our programming languages. break down one new concept each");
  assert.match(first, /fires about 1440 times a day/);
  assert.equal(t.f.cron.list().length, 0);
  const second = await t.say("confirm");
  assert.match(second, /Cron added/);
  const [c] = t.f.cron.list();
  assert.equal(c.schedule, "every 1m");

  // No browser is attached anywhere in this test: the firing is purely server-side.
  assert.equal(t.f.hub.clientCount(), 0);
  assert.equal(t.f.cron.tick(c.nextRun! + 1), 1);
  await t.f.agent.whenIdle();
  assert.match(t.f.pages.outline(), /\[page\] Python: Context managers/);
  assert.match(t.f.pages.outline(), /\[page\] Rust: Lifetimes/);
  assert.equal(t.f.cron.tick(t.f.cron.get(c.id)!.nextRun! + 1), 1);
  await t.f.agent.whenIdle();
  assert.match(t.f.pages.outline(), /\[page\] Python: Generators/);
  const fired = t.f.traces.list({ kind: "cron" });
  assert.equal(fired.length, 2);
  const last = t.f.agent.transcript().messages.filter((m) => m.role === "user").pop()!;
  assert.equal(last.source, "cron");
  await t.close();
});

test("cron survives a restart and is not double-fired after downtime", async () => {
  let t = await makeFactory();
  t.f.cron.create({ name: "tick", schedule: "every 10m", prompt: "ping" }, "engineer");
  t.f.db.run("UPDATE cron SET next_run = ?", Date.now() - 3 * 3600_000);
  t = await t.reopen();
  const [c] = t.f.cron.list();
  assert.ok(c.nextRun! > Date.now(), "re-planned into the future on boot");
  assert.throws(() => t.f.cron.create({ name: "x", schedule: "every 0m", prompt: "p" }, "engineer"));
  await t.close();
});

// ---------- subagents ----------

test("subagents: defaults, per-call overrides, traces", async () => {
  const t = await makeFactory();
  const r = t.f.subagents.run({ name: "Reader", task: "## Purpose\nRead things." }, "engineer");
  assert.deepEqual([r.tier, r.thinking, r.budgetUsd, r.timeLimitSeconds], ["A", "medium", 0.25, 600]);
  assert.deepEqual(r.tools, ["check_spend", "check_time", "read", "bash"]);
  const done = await t.f.subagents.wait(r.id);
  assert.equal(done.status, "done");
  assert.match(done.answer, /Purpose: Read things/);
  assert.ok(done.cost > 0 && done.cost < done.budgetUsd);
  assert.deepEqual(done.calls.map((c) => c.name), ["check_spend"]);
  const o = t.f.subagents.run({ name: "O", task: "t", tier: "D", thinking: "off", budget_usd: 0.15, time_limit_seconds: 60, tools: ["pages_read", "subagent_run"], specialization: "Be brief." }, "agent");
  assert.deepEqual([o.tier, o.budgetUsd, o.timeLimitSeconds, o.specialization], ["D", 0.15, 60, "Be brief."]);
  assert.deepEqual(o.tools, ["check_spend", "check_time", "pages_read"], "subagents cannot start subagents");
  await t.f.subagents.wait(o.id);
  assert.equal(t.f.traces.list({ kind: "subagent" }).length, 2);
  await t.close();
});

test("subagents: spend limit is enforced in code", async () => {
  const t = await makeFactory();
  const r = t.f.subagents.run({ name: "Spender", task: "[mock:spend] keep going", tier: "S+", budget_usd: 0.002 }, "agent");
  const done = await t.f.subagents.wait(r.id);
  assert.equal(done.status, "over_budget");
  assert.ok(done.cost >= 0.002, `stopped at the first response past the limit ($${done.cost})`);
  assert.ok(done.cost < 0.004, "and not long after");
  assert.match(done.answer, /spend limit of \$0.002 reached/);
  await t.close();
});

test("subagents: time limit is enforced in code", async () => {
  const t = await makeFactory({ mockDelayMs: 30 });
  const r = t.f.subagents.run({ name: "Slow", task: "[mock:slow] keep going", time_limit_seconds: 0.3 }, "agent");
  const started = Date.now();
  const done = await t.f.subagents.wait(r.id);
  assert.equal(done.status, "timed_out");
  assert.ok(Date.now() - started < 2000);
  await t.close();
});

test("subagents: ceilings clamp agent requests; semaphore caps concurrency", async () => {
  const t = await makeFactory({ mockDelayMs: 40 });
  const big = t.f.subagents.run({ name: "Big", task: "t", budget_usd: 99, time_limit_seconds: 99999 }, "agent");
  assert.equal(big.budgetUsd, 2);
  assert.equal(big.timeLimitSeconds, 1800);
  assert.equal(big.notes!.length, 2);
  await t.f.subagents.wait(big.id);

  t.f.settings.set("subagents.defaults.maxConcurrent", 2, "engineer");
  let peak = 0;
  t.f.hub.on((e) => e.type === "subagent" && (peak = Math.max(peak, e.data.running)));
  const runs = [1, 2, 3, 4, 5].map((i) => t.f.subagents.run({ name: `R${i}`, task: "t" }, "agent"));
  assert.equal(t.f.subagents.get(runs[4].id)!.status, "queued");
  await Promise.all(runs.map((r) => t.f.subagents.wait(r.id)));
  assert.equal(peak, 2);
  const q = t.f.subagents.run({ name: "Q", task: "[mock:slow]", time_limit_seconds: 5 }, "agent");
  await waitFor(() => t.f.subagents.get(q.id)!.status === "running");
  t.f.subagents.stop(q.id);
  assert.equal((await t.f.subagents.wait(q.id)).status, "stopped");
  await t.close();
});

test("lesson demo: three lightweight subagents ($0.15, 1 min) and a summary page", async () => {
  const t = await makeFactory();
  const reply = await t.say("start three subagents to summarize the tsf server, client and skill respectively. use a lightweight model, limit to 1 minute execution time with 0.15 budget. create a page with their results.");
  assert.match(reply, /ran 3 subagents/);
  const runs = t.f.subagents.list();
  assert.equal(runs.length, 3);
  for (const r of runs) assert.deepEqual([r.tier, r.budgetUsd, r.timeLimitSeconds, r.status], ["C", 0.15, 60, "done"]);
  assert.deepEqual(runs.map((r) => r.name).sort(), ["Client summarizer", "Server summarizer", "Skill summarizer"]);
  const page = t.f.pages.flat().find((p) => p.title === "TSF Architecture")!;
  assert.equal(page.tag, "summary");
  assert.match(t.f.pages.html(page.id), /Purpose: Summarize \.tsf\/server/);
  await t.close();
});

// ---------- tool summary ----------

test("tool summary: batches every N calls, costs tracked, prompt capped at 4000", async () => {
  const t = await makeFactory();
  const call = 'tool:tsf_context {"action":"status"}';
  await t.say(`${call}\nsay:ok`);
  assert.equal(t.f.summaries.recent().lines.length, 1, "default: every call");
  t.f.settings.set("toolSummary.every", 3, "engineer");
  await t.say(`${[call, call, call, call].join("\n")}\nsay:ok`);
  const lines = t.f.summaries.recent().lines;
  assert.deepEqual(lines.map((l) => l.callIds.length), [1, 3, 1], "a batch of 3, then the remainder at the end of the run");
  assert.ok(t.f.summaries.recent().total > 0);
  assert.ok(lines.every((l) => l.cost > 0));
  assert.throws(() => t.f.settings.set("toolSummary.prompt", "x".repeat(4001), "engineer"), /4000/);
  assert.throws(() => t.f.settings.set("toolSummary.every", 4, "engineer"), /one of: 1, 2, 3, 5, 10/);
  t.f.settings.set("toolSummary.enabled", false, "engineer");
  await t.say(`${call}\nsay:ok`);
  assert.equal(t.f.summaries.recent().lines.length, 3, "off means no new lines");
  assert.match(await t.say("set tool summary to every three tool calls and set visible lines to two"), /Done/);
  await t.close();
});

// ---------- jobs ----------

test("jobs: shell job runs, logs, reports exit code; stop works; notify reaches the agent", async () => {
  const t = await makeFactory();
  const ok = t.f.jobs.run({ name: "echo", kind: "shell", command: "echo hello-job", notify: true }, "agent");
  await waitFor(() => t.f.jobs.get(ok.id)!.status !== "running", 15000);
  const read = t.f.jobs.read(ok.id);
  assert.equal(read.status, "done");
  assert.equal(read.exitCode, 0);
  assert.match(read.log, /hello-job/);
  await t.f.agent.whenIdle();
  const last = t.f.agent.transcript().messages.filter((m) => m.role === "user").pop()!;
  assert.equal(last.source, "job");

  const bad = t.f.jobs.run({ name: "fail", kind: "shell", command: "exit 3" }, "engineer");
  await waitFor(() => t.f.jobs.get(bad.id)!.status !== "running", 15000);
  assert.deepEqual([t.f.jobs.get(bad.id)!.status, t.f.jobs.get(bad.id)!.exitCode], ["failed", 3]);

  const long = t.f.jobs.run({ name: "sleep", kind: "shell", command: "sleep 30" }, "engineer");
  await new Promise((r) => setTimeout(r, 300));
  t.f.jobs.stop(long.id);
  await waitFor(() => t.f.jobs.get(long.id)!.status === "stopped", 15000);
  assert.ok(t.f.traces.list({ kind: "job" }).length >= 3);
  await t.close();
});

test("jobs: agent job runs under a budget; interrupted jobs are flagged and restarted on boot", async () => {
  let t = await makeFactory();
  const a = t.f.jobs.run({ name: "research", kind: "agent", task: "## Purpose\nLook into it.", budget_usd: 0.5 }, "engineer");
  await waitFor(() => t.f.jobs.get(a.id)!.status === "done");
  assert.match(t.f.jobs.get(a.id)!.result!, /Look into it/);
  // Simulate a crash: two jobs left "running" in the database.
  t.f.db.run("INSERT INTO jobs(id, name, kind, spec_json, status, restart_on_boot, notify, created_at) VALUES('job-90','lost','shell',?, 'running', 0, 0, ?)", JSON.stringify({ command: "echo lost" }), Date.now());
  t.f.db.run("INSERT INTO jobs(id, name, kind, spec_json, status, restart_on_boot, notify, created_at) VALUES('job-91','again','shell',?, 'running', 1, 0, ?)", JSON.stringify({ command: "echo again" }), Date.now());
  t = await t.reopen();
  assert.equal(t.f.jobs.get("job-90")!.status, "interrupted");
  await waitFor(() => t.f.jobs.get("job-91")!.status === "done", 15000);
  assert.match(t.f.jobs.read("job-91").log, /server restarted[\s\S]*again/);
  await t.close();
});

// ---------- pulse ----------

test("pulse: off by default, fires only when idle, countdown persists", async () => {
  const t = await makeFactory();
  assert.equal(t.f.pulse.next(), null);
  t.f.settings.set("pulse.enabled", true, "engineer");
  const at = t.f.pulse.next()!;
  assert.ok(Math.abs(at - (Date.now() + 30 * 60_000)) < 2000);
  assert.equal(t.f.pulse.tick(at - 1000), false);
  assert.equal(t.f.pulse.tick(at + 1), true);
  await t.f.agent.whenIdle();
  assert.match(t.lastReply(), /Pulse check/);
  assert.ok(t.f.pulse.next()! > at);
  t.f.settings.set("pulse.minutes", 5, "engineer");
  assert.ok(Math.abs(t.f.pulse.next()! - (Date.now() + 5 * 60_000)) < 2000, "changing the interval reschedules");
  assert.equal(t.f.traces.list({ kind: "pulse" }).length, 1);
  await t.close();
});

// ---------- look and controls ----------

test("lesson demo: create and set a theme, add navbar items, switch back", async () => {
  const t = await makeFactory();
  const reply = await t.say("create a new orange on black theme but go easy on the eyes. set the theme. add agent status, model picker, tool calls, input, output, total tokens to the global navbar in small mode on the left side");
  assert.match(reply, /Done/);
  const s = t.f.settings.all();
  assert.equal(s.theme.active, "kiln");
  assert.equal(t.f.themes.get("kiln")!.vars.accent, "#d9823b");
  assert.deepEqual(s.navbars.global, { side: "left", mode: "small", items: ["status", "model", "toolCalls", "tokensIn", "tokensOut", "tokensTotal"] });
  await t.say("switch back to default tsf theme");
  assert.equal(t.f.settings.all().theme.active, "default");
  await t.say("switch to the midnight theme");
  assert.equal(t.f.settings.all().theme.active, "midnight");
  assert.throws(() => t.f.themes.create("Bad", { bg: "javascript:alert(1)" }, "agent"), /must be a colour/);
  assert.throws(() => t.f.themes.remove("default", "agent"), /Built-in/);
  await t.close();
});

test("hotkeys: rebinding validates conflicts and reserved keys", async () => {
  const t = await makeFactory();
  t.f.settings.set("hotkeys.settings-open", ";", "engineer");
  assert.equal(t.f.settings.all().hotkeys["settings-open"], ";");
  assert.throws(() => t.f.settings.set("hotkeys.settings-cron", "c", "engineer"), /already used by settings-context/);
  assert.throws(() => t.f.settings.set("hotkeys.panel-list", "3", "engineer"), /reserved/);
  assert.throws(() => t.f.settings.set("hotkeys.nope", "x", "engineer"), /Unknown hotkey action/);
  await t.close();
});

// ---------- level 2 odds and ends ----------

test("identity, preferences, classifier, images", async () => {
  const t = await makeFactory();
  const ex = t.f.extensions;
  assert.match((await ex.call("agent_identity", { action: "set", name: "Sprocket" })).text, /Name set to Sprocket/);
  assert.equal(t.f.state().identity.name, "Sprocket");
  assert.equal((await ex.call("agent_identity", { action: "set", name: "one two three four" })).isError, true);
  assert.equal((await ex.call("agent_identity", { action: "set", name: "x".repeat(41) })).isError, true);

  const made = JSON.parse((await ex.call("create_user_preference", { text: "Tables over prose", category: "style" })).text);
  assert.match(t.f.prompt.assemble(), /Tables over prose/);
  await ex.call("update_user_preference", { id: made.id, enabled: false });
  assert.doesNotMatch(t.f.prompt.assemble(), /Tables over prose/);
  await ex.call("delete_user_preference", { id: made.id });
  assert.equal(JSON.parse((await ex.call("read_user_preferences", {})).text).length, 0);

  const c = JSON.parse((await ex.call("ask_classifier_model", { question: "Is this an error?", input: "it says no problems", labels: ["yes", "no"] })).text);
  assert.deepEqual([c.label, c.tier], ["no", "D"]);
  assert.equal((await ex.call("ask_classifier_model", { question: "q", input: "i", tier: "S" })).isError, true);

  const img = JSON.parse((await ex.call("image_create", { prompt: "a gear", name: "Gear" })).text);
  assert.equal(img.ref, "tsf-image://img-1");
  assert.equal(t.f.images.file("img-1").data.subarray(1, 4).toString(), "PNG");
  const edited = JSON.parse((await ex.call("image_edit", { image: img.ref, prompt: "make it blue" })).text);
  assert.equal(edited.id, "img-2");
  await t.close();
});

test("daily spend cap stops proactive work", async () => {
  const t = await makeFactory();
  t.f.settings.set("limits.maxDailySpendUsd", 0.000001, "engineer");
  await t.say("ping");
  assert.equal(t.f.traces.overDailyCap(), true);
  assert.throws(() => t.f.subagents.run({ name: "x", task: "t" }, "agent"), /Daily spend cap/);
  const c = t.f.cron.create({ name: "c", schedule: "every 10m", prompt: "ping" }, "engineer");
  t.f.cron.tick(c.nextRun! + 1);
  assert.equal(t.f.agent.pending().length, 0);
  assert.match(t.f.traces.list({ kind: "cron" })[0].title, /daily spend cap/);
  await t.close();
});
