#!/usr/bin/env node
// tsf: a thin command-line wrapper over the same API the UI uses.
import { formatCost, formatDuration, formatTokens, relativeTime } from "../shared/defaults.ts";
import { api, base, follow } from "./client.ts";

const HELP = `tsf: Tiny Software Factory CLI (${base})

  tsf status                              agent state, context, counters, queue
  tsf send "<text>" [--queue|--steer] [--wait]   message the agent
  tsf stop                                stop the current run
  tsf session new                         start a fresh session
  tsf compact                             compact the context now
  tsf transcript [n]                      last n messages (default 10)
  tsf pages [ls] | show <id> | rm <id>
  tsf cron [ls] | add "<name>" "<schedule>" "<prompt>" | rm <id> | run <id> | on <id> | off <id>
  tsf jobs [ls] | run "<name>" "<command>" | read <id> | stop <id>
  tsf subagents [ls] | read <id> | stop <id>
  tsf settings get [path] | set <path> <json-value>
  tsf tools                               tools and whether each is enabled
  tsf traces [kind]                       recent traces
  tsf stats                               totals per trace kind and today's spend
  tsf tail                                follow the live event stream
`;

function table(rows: (string | number | null | undefined)[][]): void {
  if (!rows.length) return console.log("(none)");
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? "").length)));
  for (const r of rows) console.log(r.map((c, i) => String(c ?? "").padEnd(widths[i])).join("  ").trimEnd());
}

function tree(nodes: any[], depth = 0): void {
  for (const n of nodes) {
    console.log(`${"  ".repeat(depth)}${n.kind === "folder" ? "▸" : "·"} ${n.title}  (${n.id})${n.tag ? "  #" + n.tag : ""}`);
    if (n.children) tree(n.children, depth + 1);
  }
}

async function main(argv: string[]): Promise<void> {
  const [cmd, sub, ...rest] = argv;
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const args = argv.filter((a) => !a.startsWith("--"));

  switch (cmd) {
    case undefined:
    case "help":
    case "--help":
      console.log(HELP);
      return;

    case "status": {
      const s = await api("state.get");
      console.log(`${s.identity.name || "Agent"}: ${s.status.label}${s.mock ? "  [mocked model: no provider key]" : ""}`);
      console.log(`  tier ${s.settings.agent.tier} (${s.settings.models.stack[s.settings.agent.tier].model}), thinking ${s.settings.agent.thinking}, busy mode ${s.settings.agent.busyMode}`);
      console.log(`  context ${formatTokens(s.context.used)} / ${formatTokens(s.context.window)}   session #${s.session.id} started ${relativeTime(s.session.startedAt)}`);
      console.log(`  ${s.counters.toolCalls} tool calls, ${formatTokens(s.counters.tokensIn)} in, ${formatTokens(s.counters.tokensOut)} out, ${formatCost(s.counters.cost)} this session, ${formatCost(s.spendToday)} today`);
      console.log(`  queue ${s.queue.length}${s.pulse.nextAt ? `   pulse in ${Math.max(0, Math.round((s.pulse.nextAt - Date.now()) / 60000))}m` : ""}`);
      return;
    }

    case "send": {
      const text = args.slice(1).join(" ");
      if (!text) throw new Error('Usage: tsf send "<text>"');
      const body = { text, source: "cli", mode: flags.has("--queue") ? "queue" : flags.has("--steer") ? "steer" : undefined };
      if (!flags.has("--wait")) {
        const item = await api("agent.message", { body });
        return console.log(`sent (#${item.id}, ${item.mode})`);
      }
      // Listen first, then send: a fast reply would otherwise finish before the stream is open.
      let seenRun = false;
      let failed: Error | null = null;
      await follow((type, data) => {
        if (failed) return true;
        if (type === "hello") {
          api("agent.message", { body }).catch((err) => (failed = err));
          return;
        }
        if (type === "delta" && data.kind === "text") process.stdout.write(data.text);
        if (type === "tool_start") process.stdout.write(`\n[${data.name}] `);
        if (type === "notice" && data.level === "error") process.stdout.write(`\n${data.text}`);
        if (type === "status") {
          if (data.status.state !== "idle") seenRun = true;
          else if (seenRun) return true;
        }
      });
      console.log();
      if (failed) throw failed;
      return;
    }

    case "stop":
      return console.log((await api("agent.stop")).stopped ? "stopped" : "nothing was running");

    case "session":
      if (sub !== "new") throw new Error("Usage: tsf session new");
      return console.log(`new session #${(await api("agent.session.new")).sessionId}`);

    case "compact": {
      const c = await api("agent.compact");
      return console.log(`context now ${formatTokens(c.used)} / ${formatTokens(c.window)}`);
    }

    case "transcript": {
      const t = await api("agent.transcript");
      for (const m of t.messages.filter((x: any) => x.role !== "toolResult").slice(-(Number(sub) || 10))) {
        const who = m.role === "user" ? (m.source === "engineer" || m.source === "cli" ? "you" : m.source) : "agent";
        const calls = m.toolCalls?.length ? ` [${m.toolCalls.map((c: any) => c.name).join(", ")}]` : "";
        console.log(`${who}> ${m.text ?? ""}${calls}`);
      }
      return;
    }

    case "pages": {
      if (!sub || sub === "ls") return tree((await api("pages.list")).tree);
      if (sub === "show") return console.log((await api("pages.get", { params: { id: rest[0] } })).html ?? "(folder)");
      if (sub === "rm") return console.log(`deleted ${(await api("pages.delete", { params: { id: rest[0] } })).deleted} item(s)`);
      throw new Error("Usage: tsf pages [ls] | show <id> | rm <id>");
    }

    case "cron": {
      if (!sub || sub === "ls") {
        const list = await api("cron.list");
        return table(list.map((c: any) => [c.id, c.enabled ? "on" : "off", c.name, c.schedule, c.nextRun ? `next ${new Date(c.nextRun).toLocaleTimeString()}` : "", c.prompt.slice(0, 60)]));
      }
      if (sub === "add") return console.log(`created cron #${(await api("cron.create", { body: { name: rest[0], schedule: rest[1], prompt: rest[2] } })).id}`);
      if (sub === "rm") return console.log(`deleted #${(await api("cron.delete", { params: { id: rest[0] } })).deleted}`);
      if (sub === "run") return console.log(`fired "${(await api("cron.run", { params: { id: rest[0] } })).fired}"`);
      if (sub === "on" || sub === "off") return console.log(`#${(await api("cron.update", { params: { id: rest[0] }, body: { enabled: sub === "on" } })).id} ${sub}`);
      throw new Error("Usage: tsf cron [ls] | add | rm | run | on | off");
    }

    case "jobs": {
      if (!sub || sub === "ls") {
        const list = await api("jobs.list");
        return table(list.map((j: any) => [j.id, j.status, j.kind, j.name, j.startedAt ? relativeTime(j.startedAt) : "", j.exitCode ?? ""]));
      }
      if (sub === "run") return console.log(`started ${(await api("jobs.run", { body: { name: rest[0], kind: "shell", command: rest[1] } })).id}`);
      if (sub === "read") {
        const j = await api("jobs.get", { params: { id: rest[0] }, query: { tail: rest[1] } });
        console.log(`${j.id} ${j.name}: ${j.status}${j.exitCode !== null ? ` (exit ${j.exitCode})` : ""}\n${j.log}`);
        return;
      }
      if (sub === "stop") return console.log(`${rest[0]}: ${(await api("jobs.stop", { params: { id: rest[0] } })).status}`);
      throw new Error("Usage: tsf jobs [ls] | run | read | stop");
    }

    case "subagents": {
      if (!sub || sub === "ls") {
        const { runs, running } = await api("subagents.list");
        console.log(`${running} running`);
        return table(runs.map((r: any) => [r.id, r.status, r.tier, r.name, `${formatCost(r.cost)} of ${formatCost(r.budgetUsd)}`, relativeTime(r.createdAt)]));
      }
      if (sub === "read") {
        const r = await api("subagents.get", { params: { id: rest[0] } });
        console.log(`${r.name} (${r.id}) ${r.status}: ${formatCost(r.cost)} of ${formatCost(r.budgetUsd)}, ${r.startedAt && r.endedAt ? formatDuration(r.endedAt - r.startedAt) : "-"} of ${r.timeLimitSeconds}s\n\n${r.answer}`);
        return;
      }
      if (sub === "stop") return console.log(`${rest[0]}: ${(await api("subagents.stop", { params: { id: rest[0] } })).status}`);
      throw new Error("Usage: tsf subagents [ls] | read <id> | stop <id>");
    }

    case "settings": {
      if (sub === "get" || !sub) {
        const r = await api("settings.get", { query: { path: rest[0] } });
        return console.log(JSON.stringify(rest[0] ? r.value : r, null, 2));
      }
      if (sub === "set") {
        if (rest.length < 2) throw new Error("Usage: tsf settings set <path> <json-value>");
        let value: unknown = rest.slice(1).join(" ");
        try {
          value = JSON.parse(value as string);
        } catch {
          /* keep as plain string */
        }
        const r = await api("settings.set", { body: { path: rest[0], value } });
        return console.log(`${rest[0]} = ${JSON.stringify(r.results[0].result)}`);
      }
      throw new Error("Usage: tsf settings get [path] | set <path> <value>");
    }

    case "tools": {
      const tools = await api("tools.list");
      return table(tools.filter((t: any) => !t.subagentOnly).map((t: any) => [t.enabled ? "on " : "off", t.extension, t.name]));
    }

    case "traces": {
      const list = await api("traces.list", { query: { kind: sub, limit: "30" } });
      return table(list.map((t: any) => [t.id, relativeTime(t.createdAt), t.kind, t.title.slice(0, 70), t.durationMs ? formatDuration(t.durationMs) : "", t.cost ? formatCost(t.cost) : ""]));
    }

    case "stats": {
      const s = await api("traces.stats");
      table([["kind", "count", "in", "out", "cost"], ...s.byKind.map((k: any) => [k.kind, k.count, formatTokens(k.tokensIn), formatTokens(k.tokensOut), formatCost(k.cost)])]);
      console.log(`\ntotal ${formatCost(s.total.cost)}, today ${formatCost(s.today)}`);
      return;
    }

    case "tail":
      await follow((type, data) => {
        if (type === "delta") return void process.stdout.write(data.text);
        if (type === "hello") return void console.log(`connected: ${data.state.status.label}`);
        const brief = type === "message" ? `${data.message.role}: ${(data.message.text ?? "").slice(0, 100)}` : type === "tool_start" || type === "tool_end" ? data.name : type === "status" ? data.status.label : type === "trace" ? `${data.kind}: ${data.title}` : "";
        console.log(`\n[${type}] ${brief}`);
      });
      return;

    default:
      throw new Error(`Unknown command "${cmd}".\n\n${HELP}`);
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err.message);
  process.exit(1);
});
