// Role prompt = the repo's versioned template (.factory/prompts/<role>.md, the liquid part)
// + a deterministic context block built by code. M1 ships one-line defaults; M2 adds the
// real templates to the profile.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FACTORY_DIR } from "./profile.js";
import type { Plan, Profile } from "./schemas.js";
import type { Failure, Role, Run } from "./types.js";

const DEFAULTS: Record<Role, string> = {
  foreman:
    "You are the foreman. Understand the task, read the code, then either ask up to 3 sharp questions or write a plan with testable acceptance criteria.",
  builder: "You are the builder. Implement the approved plan inside this worktree, with tests.",
  repairer: "You are the repairer. Make the failing checks pass without weakening or skipping tests.",
  reviewer:
    "You are the reviewer. Judge the diff strictly against the acceptance criteria. Block only with a finding that cites a criterion.",
  summarizer: "Summarize this run for the human in 3-5 plain sentences. Do not invent facts.",
};

export function template(repo: string, role: Role): string {
  try {
    return readFileSync(join(repo, FACTORY_DIR, "prompts", `${role}.md`), "utf8").trim();
  } catch {
    return DEFAULTS[role];
  }
}

export function lessons(repo: string): string {
  try {
    return readFileSync(join(repo, FACTORY_DIR, "lessons.md"), "utf8")
      .replace(/<!--[\s\S]*?-->/g, "")
      .trim();
  } catch {
    return "";
  }
}

const section = (title: string, body: string) => (body.trim() ? `\n\n## ${title}\n${body.trim()}` : "");

export function planText(plan: Plan): string {
  const crit = plan.acceptanceCriteria.map((c, i) => `${i}. ${c}`).join("\n");
  return `# ${plan.title}\n${plan.summary}\n\nAcceptance criteria:\n${crit}${
    plan.outOfScope.length ? `\n\nOut of scope:\n- ${plan.outOfScope.join("\n- ")}` : ""
  }`;
}

/** P-006: the exact commands the guard lets builder/repairer run, so no turns go to guessing.
 *  (The first real run spent 6 calls on refused variants.) Lists commands, never the checks. */
export function commandsText(tools: Profile["tools"]): string {
  const list = (xs: string[]) => xs.map((c) => `- \`${c}\``).join("\n");
  return [
    "Bash runs one plain command at a time from the worktree root: no `;`, `&&`, `|`, redirects (`>`, `2>&1`) or `$VARS`. A command must start with one of these, or it is refused.",
    tools.bash.allow.length ? `Run without asking:\n${list(tools.bash.allow)}` : "",
    tools.bash.ask.length
      ? `Comes to the human for a decision (use only when the plan needs it):\n${list(tools.bash.ask)}`
      : "",
    "Read files with the Read, Grep and Glob tools, not with `cat` or `ls` chains.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** P-007: the reviewer learns what the factory already checked, so a change made to satisfy a
 *  project check is not judged as scope creep (it flagged the required CHANGELOG.md in M5). */
export function checksText(checks: Profile["checks"], attempt: number): string {
  const rows = checks.map((c) => `- ${c.name}: \`${c.cmd}\` → passed`).join("\n");
  return `The factory ran the project's own checks on this exact diff (check run #${attempt}); all passed:\n${rows}\n\nThese checks are project rules. A change that is needed only to satisfy one of them is in scope: do not flag it. Judge everything else against the acceptance criteria.`;
}

export interface RolePrompt {
  instructions: string; // the role template → appended to Claude Code's system prompt
  prompt: string; // run-specific context → the user message
}

export function foremanPrompt(run: Run, roundsLeft: number): RolePrompt {
  const convo = run.conversation
    .map((m) => `${m.from === "you" ? "Human" : "Foreman"}: ${m.text}`)
    .join("\n\n");
  const rule =
    roundsLeft > 0
      ? `You may ask questions (kind "questions") — ${roundsLeft} round(s) left — or answer with kind "plan".`
      : `No question rounds left: you must answer with kind "plan" now.`;
  return {
    instructions: template(run.repo, "foreman"),
    prompt: (
      section("Lessons from earlier runs", lessons(run.repo)) +
      section("Task", run.task) +
      section("Conversation so far", convo) +
      section("Output rule", rule)
    ).trim(),
  };
}

export function builderPrompt(run: Run, plan: Plan, tools: Profile["tools"]): RolePrompt {
  return {
    instructions: template(run.repo, "builder"),
    prompt: (
      section("Lessons from earlier runs", lessons(run.repo)) +
      section("Approved plan", planText(plan)) +
      section("Commands you can run", commandsText(tools))
    ).trim(),
  };
}

export function repairerPrompt(
  run: Run,
  plan: Plan,
  failure: Failure,
  diffStat: string,
  attempt: number,
  max: number,
  tools: Profile["tools"],
): RolePrompt {
  return {
    instructions: template(run.repo, "repairer"),
    prompt: (
      section("Lessons from earlier runs", lessons(run.repo)) +
      section("Approved plan", planText(plan)) +
      section(`Failure to fix (attempt ${attempt} of ${max})`, `${failure.summary}\n\n${failure.detail}`) +
      section("Current change (stat)", diffStat) +
      section("Commands you can run", commandsText(tools))
    ).trim(),
  };
}

export function reviewerPrompt(
  run: Run,
  plan: Plan,
  patch: string,
  checks: Profile["checks"],
  attempt: number,
): RolePrompt {
  const max = 60_000;
  const shown = patch.length > max ? `${patch.slice(0, max)}\n[tsf] diff truncated at ${max} chars` : patch;
  return {
    instructions: template(run.repo, "reviewer"),
    prompt: (
      section("Approved plan", planText(plan)) +
      section("Checks already passed", checksText(checks, attempt)) +
      section("Diff to review", `\`\`\`diff\n${shown}\n\`\`\``)
    ).trim(),
  };
}

export function summarizerPrompt(run: Run, facts: string): RolePrompt {
  return {
    instructions: template(run.repo, "summarizer"),
    prompt: section("Facts (the only source you may use)", facts).trim(),
  };
}
