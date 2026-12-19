// tsf terminal driver (M2). The UI replaces this in M3/M4; the state machine is the same.
//
//   npm run tsf -- preflight [--repo DIR]          check this machine before spending usage
//   npm run tsf -- init-sample DIR                 make a fresh git repo from sample/expense-cli
//   npm run tsf -- run --repo DIR "task"           start a real run (asks before spending)
//   npm run tsf -- resume --repo DIR RUN_ID        continue a waiting or paused run
//   npm run tsf -- status --repo DIR               list runs
//   npm run tsf -- serve --repo DIR [--port 7317]  the API + console on 127.0.0.1 (M3)
//   npm run tsf -- serve --repo DIR --fake repair  same, with a scripted agent: zero usage
//
// Options: --sandbox off   explicit opt-out of the Bash sandbox (recorded in the trace)
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import { type Approver, SdkAgent } from "./agent/sdk.js";
import { createApp } from "./api/app.js";
import { Hub } from "./api/hub.js";
import { c, printEvent } from "./cli/console.js";
import { makeSampleRepo } from "./cli/sample.js";
import { loadProfile } from "./core/profile.js";
import { planText } from "./core/prompts.js";
import { Runner } from "./core/runner.js";
import { listRuns, runDir } from "./core/store.js";
import { type Run, TERMINAL } from "./core/types.js";
import { fakeAgent, SCENARIO_NAMES } from "./demo/scenarios.js";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    repo: { type: "string" },
    sandbox: { type: "string", default: "required" },
    yes: { type: "boolean" },
    port: { type: "string", default: "7317" },
    fake: { type: "string" },
  },
});
const [cmd, ...args] = positionals;
let rl: ReturnType<typeof createInterface> | undefined;
const ask = async (q: string) => {
  rl ??= createInterface({ input: stdin, output: stdout });
  return (await rl.question(c(33, q))).trim();
};
const you = { actor: "you", via: "tsf cli" };
const WEB_DIST = fileURLToPath(new URL("../../web/dist", import.meta.url));
// npm -w runs us inside server/; resolve paths against where you typed the command.
const abs = (p: string) => resolve(process.env.INIT_CWD ?? process.cwd(), p);
if (opt.repo) opt.repo = abs(opt.repo);

function have(bin: string): boolean {
  try {
    execFileSync("bash", ["-c", `command -v ${bin}`], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

async function preflight(repo?: string): Promise<boolean> {
  let ok = true;
  const row = (good: boolean, label: string, hint = "") => {
    console.log(`${good ? c(32, "✓") : c(31, "✗")} ${label}${!good && hint ? c(90, `  → ${hint}`) : ""}`);
    if (!good) ok = false;
  };
  const warn = (label: string) => console.log(`${c(33, "!")} ${label}`);
  row(Number(process.versions.node.split(".")[0]) >= 22, `node ${process.versions.node}`, "install Node 22+");
  row(have("git"), "git");
  row(have("uv"), "uv (for the Python sample's checks)", "curl -LsSf https://astral.sh/uv/install.sh | sh");
  if (process.platform === "linux") {
    const sb = have("bwrap") && have("socat");
    if (opt.sandbox === "off") warn("Bash sandbox: OFF by your --sandbox off (recorded in the run trace)");
    else
      row(
        sb,
        "bubblewrap + socat (Bash sandbox)",
        "sudo apt-get install bubblewrap socat   (or run with --sandbox off)",
      );
  }
  const cfg = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  row(
    existsSync(join(cfg, ".credentials.json")),
    `Claude Code login found in ${cfg}`,
    "run `claude` once and sign in with your Pro account",
  );
  if (process.env.ANTHROPIC_API_KEY)
    warn(
      "ANTHROPIC_API_KEY is set in your shell — tsf removes it, so runs use your subscription login, never API billing",
    );
  if (repo) {
    try {
      const p = await loadProfile(resolve(repo));
      row(true, `profile ${p.name} v${p.version} in ${repo}`);
      const m = p.models;
      console.log(
        c(
          90,
          `  models: foreman ${m.foreman} (fallback ${m.foremanFallback ?? "none"}), builder ${m.builder}, repairer ${m.repairer}, reviewer ${m.reviewer}, summarizer ${m.summarizer}`,
        ),
      );
      console.log(
        c(
          90,
          `  caps:   run $${p.limits.runBudgetUsd.toFixed(2)} est. · repairs ${p.limits.repairAttempts} · question rounds ${p.limits.questionRounds}`,
        ),
      );
    } catch (e) {
      row(false, (e as Error).message);
    }
  }
  return ok;
}

const approver: Approver = async (a) => {
  console.log(`\n${c(35, "┌ NEEDS YOU")} — ${a.role} wants to use ${c(1, a.tool)}`);
  console.log(`│ ${JSON.stringify(a.input)}`);
  console.log(`│ ${c(90, a.reason)}`);
  const ans = await ask("└ allow once? [y/N, or N <reason>] ");
  const [first = "", ...rest] = ans.split(" ");
  return { allow: /^y(es)?$/i.test(first), note: rest.join(" ") || undefined };
};

function showPlan(run: Run) {
  if (!run.plan) return;
  console.log(`\n${c(1, "PLAN")} ${c(90, `(${join(runDir(run.repo, run.id), "plan.json")})`)}`);
  console.log(planText(run.plan).replace(/^/gm, "  "));
  if (run.plan.filesLikelyTouched.length)
    console.log(c(90, `  files likely touched: ${run.plan.filesLikelyTouched.join(", ")}`));
}

async function drive(runner: Runner, agent: SdkAgent, id: string): Promise<Run> {
  let interrupts = 0;
  process.on("SIGINT", () => {
    interrupts += 1;
    if (interrupts > 1) process.exit(130);
    console.log(
      c(31, "\n■ interrupt — stopping the current agent call; the run will pause (Ctrl-C again to quit)"),
    );
    agent.interrupt();
  });
  let r = runner.get(id);
  if (!["awaiting_answers", "plan_proposed", "awaiting_land", "paused", ...TERMINAL].includes(r.state))
    r = await runner.advance(id);
  for (;;) {
    interrupts = 0;
    switch (r.state) {
      case "awaiting_answers": {
        const q = r.conversation.filter((m) => m.from === "foreman").at(-1)?.text ?? "";
        console.log(`\n${c(1, "FOREMAN ASKS")}\n${q.replace(/^/gm, "  ")}`);
        const a = await ask("your answer (or 'stop'): ");
        r =
          a === "stop"
            ? await runner.cancel(id, "stopped at questions", you)
            : await runner.answer(id, a || "Use your suggested defaults.", you);
        break;
      }
      case "plan_proposed": {
        showPlan(r);
        const a = await ask("\n[a]pprove · [c]hange <feedback> · [s]top · [l]ater: ");
        if (a === "a") r = await runner.approvePlan(id, you);
        else if (a.startsWith("c"))
          r = await runner.requestPlanChanges(id, a.replace(/^c(hange)?\s*/, "") || "Please revise.", you);
        else if (a === "s") r = await runner.cancel(id, "plan rejected", you);
        else return r;
        break;
      }
      case "awaiting_land": {
        const dir = runDir(r.repo, r.id);
        console.log(
          `\n${c(1, "DONE — review before anything lands")}\n  report: ${join(dir, "report.md")}\n  diff:   ${join(dir, "final.diff")}`,
        );
        console.log(
          c(
            90,
            `  ${
              readFileSync(join(dir, "final.diff"), "utf8")
                .split("\n")
                .filter((l) => l.startsWith("diff --git")).length
            } file(s) changed · diff ${r.diffHash?.slice(0, 12)}`,
          ),
        );
        const a = await ask(`[a]pprove commit to ${r.branch} · [r]eject <why> · [l]ater: `);
        if (a === "a" && r.diffHash) r = await runner.approveLand(id, { ...you, diffHash: r.diffHash });
        else if (a.startsWith("r"))
          r = await runner.rejectLand(id, a.replace(/^r(eject)?\s*/, "") || "rejected", you);
        else return r;
        break;
      }
      case "paused": {
        console.log(`\n${c(33, "PAUSED")}: ${r.stopReason}`);
        const a = await ask("resume now? [y/N] ");
        if (/^y/i.test(a)) r = await runner.resume(id);
        else return r;
        break;
      }
      default:
        return r;
    }
  }
}

function done(r: Run) {
  const dir = runDir(r.repo, r.id);
  console.log(`\nstate: ${c(1, r.state)}${r.stopReason ? ` — ${r.stopReason}` : ""}`);
  console.log(`report: ${join(dir, "report.md")}\ntrace:  ${join(dir, "events.jsonl")}`);
  if (!TERMINAL.includes(r.state)) console.log(`resume: npm run tsf -- resume --repo ${r.repo} ${r.id}`);
  if (r.commitSha)
    console.log(
      `commit: ${r.commitSha.slice(0, 12)} on ${r.branch} — push/merge is yours: git -C ${r.repo} log -1 --stat ${r.branch}`,
    );
}

async function main() {
  const sandbox = opt.sandbox === "off" ? "off" : "required";
  switch (cmd) {
    case "preflight":
      process.exitCode = (await preflight(opt.repo)) ? 0 : 1;
      return;
    case "init-sample": {
      const dest = abs(args[0] ?? join(homedir(), "code", "expense-cli"));
      makeSampleRepo(dest);
      console.log(`sample repo ready: ${dest}\nnext: npm run tsf -- preflight --repo ${dest}`);
      return;
    }
    case "status": {
      for (const r of listRuns(opt.repo ?? abs("."))) {
        console.log(
          `${r.id}  ${r.state.padEnd(16)} $${r.usage.totalUsd.toFixed(2)}  ${r.plan?.title ?? r.task}`,
        );
      }
      return;
    }
    case "run":
    case "resume": {
      if (!opt.repo) throw new Error("--repo DIR is required");
      if (!(await preflight(opt.repo))) throw new Error("preflight failed — fix the ✗ items above first");
      const agent = new SdkAgent({ approver, sandbox });
      const runner = await Runner.open({ repo: opt.repo, agent, onEvent: printEvent });
      let id = args[0] ?? "";
      if (cmd === "run") {
        const task = args.join(" ").trim();
        if (!task) throw new Error('give the task in quotes: npm run tsf -- run --repo DIR "what you want"');
        const p = await loadProfile(resolve(opt.repo));
        console.log(
          c(
            33,
            `\nThis run uses your Claude subscription (shared with claude.ai). Estimated cap: $${p.limits.runBudgetUsd.toFixed(2)}; it stops there.`,
          ),
        );
        if (!opt.yes && !/^y/i.test(await ask("start? [y/N] "))) return;
        const run = await runner.create(task);
        if (sandbox === "off") console.log(c(33, "! Bash sandbox is OFF for this run"));
        id = run.id;
      }
      done(await drive(runner, agent, id));
      return;
    }
    case "serve": {
      if (!opt.repo) throw new Error("--repo DIR is required");
      const fake = opt.fake;
      if (fake !== undefined && !SCENARIO_NAMES.includes(fake))
        throw new Error(`--fake takes a scenario: ${SCENARIO_NAMES.join(", ")}`);
      if (fake === undefined && !(await preflight(opt.repo)))
        throw new Error("preflight failed — fix the ✗ items above first (or try --fake repair)");
      const port = Number(opt.port);
      const hub = await Hub.open({
        repo: opt.repo,
        mode: fake ? "fake" : "real",
        sandbox,
        makeAgent: (approver) =>
          fake ? fakeAgent(fake, { approver, delayMs: 900 }) : new SdkAgent({ approver, sandbox }),
      });
      hub.subscribe((m) => {
        if (m.type === "event") printEvent(m.runId, m.event);
      });
      const token = randomBytes(24).toString("base64url");
      const server = serve(
        { fetch: createApp({ hub, token, webDir: WEB_DIST }).fetch, hostname: "127.0.0.1", port },
        () => {
          console.log(
            c(1, `\ntsf ${fake ? `(FAKE agent: ${fake} — zero usage)` : "(real agents: your subscription)"}`),
          );
          console.log(`repo:    ${hub.repo}`);
          console.log(`console: ${c(36, `http://127.0.0.1:${port}/#token=${token}`)}`);
          console.log(
            c(90, `api:     curl -s -H "Authorization: Bearer ${token}" http://127.0.0.1:${port}/api/state`),
          );
          console.log(c(90, "the token is new each launch and is never written to disk · Ctrl-C to stop"));
        },
      );
      let stopping = false;
      process.on("SIGINT", async () => {
        if (stopping) process.exit(130);
        stopping = true;
        const working = (await hub.snapshot()).working;
        if (working) {
          console.log(c(33, `\npausing ${working} before shutting down… (Ctrl-C again to quit now)`));
          hub.pause(working);
          await hub.idle();
        }
        server.close();
        process.exit(0);
      });
      return;
    }
    default:
      console.log(
        readFileSync(new URL(import.meta.url), "utf8")
          .split("\n")
          .slice(0, 12)
          .join("\n"),
      );
  }
}

main()
  .catch((e) => {
    console.error(c(31, `error: ${(e as Error).message}`));
    process.exitCode = 1;
  })
  .finally(() => {
    if (cmd !== "serve") rl?.close();
  });
