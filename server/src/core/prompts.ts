// Role prompt = the repo's versioned template (.factory/prompts/<role>.md, the liquid part)
// + a deterministic context block built by code. M1 ships one-line defaults; M2 adds the
// real templates to the profile.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FACTORY_DIR } from "./profile.js";
import type { Plan } from "./schemas.js";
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

export function builderPrompt(run: Run, plan: Plan): RolePrompt {
  return {
    instructions: template(run.repo, "builder"),
    prompt: (
      section("Lessons from earlier runs", lessons(run.repo)) + section("Approved plan", planText(plan))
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
): RolePrompt {
  return {
    instructions: template(run.repo, "repairer"),
    prompt: (
      section("Lessons from earlier runs", lessons(run.repo)) +
      section("Approved plan", planText(plan)) +
      section(`Failure to fix (attempt ${attempt} of ${max})`, `${failure.summary}\n\n${failure.detail}`) +
      section("Current change (stat)", diffStat)
    ).trim(),
  };
}

export function reviewerPrompt(run: Run, plan: Plan, patch: string): RolePrompt {
  const max = 60_000;
  const shown = patch.length > max ? `${patch.slice(0, max)}\n[tsf] diff truncated at ${max} chars` : patch;
  return {
    instructions: template(run.repo, "reviewer"),
    prompt: (
      section("Approved plan", planText(plan)) + section("Diff to review", `\`\`\`diff\n${shown}\n\`\`\``)
    ).trim(),
  };
}

export function summarizerPrompt(run: Run, facts: string): RolePrompt {
  return {
    instructions: template(run.repo, "summarizer"),
    prompt: section("Facts (the only source you may use)", facts).trim(),
  };
}
