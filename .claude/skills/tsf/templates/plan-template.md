# Plan: turn this factory into <what> for <which codebase>

One line: turn this initialized Tiny Software Factory into <the one job>.

Run with: `/tsf configure <absolute path to this file>` from the project that contains `.tsf/`.
Aim for about 150 lines. Be specific where you care, say "you decide" where you do not.

## 1. Context
- What the codebase next to the factory is, and which file to read first.
- Where its data, logs or outputs live, and how to run or query them (paths and commands).
- How often you will check in.

## 2. Mission (goes into SYSTEM_PROMPT.md)
- Identity and name of the agent.
- The one problem, in two sentences. Who reads the output.
- What good output looks like.
- What it must never do.
- When it must stop and ask you.
- How to treat cron, pulse and job events.

## 3. The list
- What the items are called (`list.domain` singular and plural).
- Starting folders and pages. Naming, tag and description conventions.
- Any page that should carry buttons (`data-send`) for one-click instructions.

## 4. Definitions
- The terms, metrics or categories the agent must use consistently, each with a precise definition.

## 5. New capabilities
For each new harness extension:
- Name, what it reads or writes, and whether it is read-only.
- Each tool: name, parameters, what it returns.
- The prompt fragment in one or two sentences.
- The engineer's side of the same capability (route + UI control), or "agent-only is fine" with a reason.

## 6. Schedules
| Name | Schedule | Prompt |
|---|---|---|
| | `every 30m` / `0 9 * * 1-5` | written to stand alone |

Pulse: on or off, interval, what a pulse should check.

## 7. Settings
- Tier and thinking for the agent. Tool summary. Subagent defaults.
- Limits you approve (`limits.*`), especially `maxDailySpendUsd`.
- Nav bar items. Snippets to add. Tools or extensions to switch off.

## 8. Look
- Theme name and a description of the colours, or "keep the default".

## 9. Verification
Numbered checks the in-loop agent must run and report: typecheck, tests, build, start, status,
the new tools listed, the list renamed, schedules present, the agent's answer to "What is your
mission?", one end-to-end trigger.

## 10. Out of scope
What not to build or touch.

## 11. Decisions left to the in-loop agent
What it may choose freely. Everything else it decides must be reported.
