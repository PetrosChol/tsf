// M1 demo: drives the real state machine, real git worktree, real checks (pytest + ruff via uv)
// and real guards on a fresh copy of sample/expense-cli — with a SCRIPTED fake agent, so it
// costs no usage. Approvals are given by this script and recorded as "demo-script".
//
//   npm run demo -- repair         failing check → repair → pass → commit
//   npm run demo -- three-strikes  repair never works → stops after 3 attempts
//   npm run demo -- tamper         builder edits .factory/ → integrity stop
//   npm run demo -- needs-you      builder asks to add a dependency (no approver here → denied)
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { c, printEvent } from "../cli/console.js";
import { makeSampleRepo } from "../cli/sample.js";
import { Runner } from "../core/runner.js";
import { runDir } from "../core/store.js";
import { DEMO_TASK, fakeAgent, SCENARIO_NAMES } from "./scenarios.js";

const scenario = process.argv[2] ?? "repair";
const by = { actor: "demo-script", via: "fake-run.ts (stands in for you)" };
if (!SCENARIO_NAMES.includes(scenario)) {
  console.error(`unknown scenario "${scenario}" — use: ${SCENARIO_NAMES.join(", ")}`);
  process.exit(2);
}
const agent = fakeAgent(scenario);

// ---------------------------------------------------------------- main

const root = mkdtempSync(join(tmpdir(), "tsf-demo-"));
const repo = makeSampleRepo(join(root, "expense-cli"), { name: "tsf demo", email: "demo@localhost" });

console.log(c(1, `\ntsf M1 demo — scenario "${scenario}" (scripted fake agent, zero usage)`));
console.log(`target repo: ${repo}\n`);

const runner = await Runner.open({ repo, agent, tsfHome: join(root, "tsf-home"), onEvent: printEvent });
const run = await runner.create(DEMO_TASK);
let r = await runner.advance(run.id);
if (r.state === "awaiting_answers")
  r = await runner.answer(run.id, "Yes: exit 2 with a message. Yes: combine them.", by);
if (r.state === "plan_proposed") r = await runner.approvePlan(run.id, by);
if (r.state === "awaiting_land" && r.diffHash)
  r = await runner.approveLand(run.id, { ...by, diffHash: r.diffHash });

const dir = runDir(repo, run.id);
console.log(`\nfinal state: ${c(1, r.state)}${r.stopReason ? ` — ${r.stopReason}` : ""}`);
console.log(`report:      ${join(dir, "report.md")}`);
console.log(`trace:       ${join(dir, "events.jsonl")}`);
if (r.commitSha) console.log(`commit:      git -C ${repo} log -1 --stat ${r.branch}`);
