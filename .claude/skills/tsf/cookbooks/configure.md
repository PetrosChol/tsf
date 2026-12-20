# configure: specialize a factory from a plan

`/tsf configure <absolute-plan-path>` turns an initialized, empty factory into a running factory
for one problem. Run it from the target project (the folder that contains `.tsf/`), not from the
template. This is the long build: expect many edits and several test runs.

## Before you start

1. Confirm `.tsf/` exists here and this is not the template (the template has `tsf-build-kit/` or
   `examples/`; a mounted factory sits next to someone's codebase). If it is the template, stop.
2. Read the plan fully. Read `references/architecture.md`. Skim the target codebase: what it does,
   where its data lives, how to run it.
3. Make sure the factory works before changing it: `cd .tsf && npm install && npm test`.
4. List what the plan asks for under the headings below and what it leaves open. Ask only about
   gaps that block you or are hard to undo.

## What a plan can change, and where

| Plan item | Where | How |
|---|---|---|
| Mission, identity, working rules | `.tsf/SYSTEM_PROMPT.md`, `prompt.snippets` | `cookbooks/mission.md` |
| Agent name | `settings.json` → `agent.name` | 1–3 words |
| The list's domain (e.g. "Reports" instead of "Pages") | `settings.json` → `list.domain` | `cookbooks/pages.md` |
| New capabilities for the agent | new folder in `.tsf/harness_engineering/` | `cookbooks/extensions.md` |
| New UI controls | client + route + tool, same change | `cookbooks/tools.md` |
| Recurring work | cron entries (through the API, after start) | `cookbooks/cron.md` |
| Proactive check-ins | `settings.json` → `pulse` | `cookbooks/cron.md` |
| Model choices | `settings.json` → `agent.tier`, `models.stack` | `cookbooks/models.md` |
| Look | a theme file in `.tsf/themes/`, `theme.active` | `cookbooks/themes.md` |
| Starter content | pages created through the API or CLI | `cookbooks/pages.md` |
| Budgets | `settings.json` → `subagents.defaults`, `limits` (engineer-approved) | `cookbooks/subagents.md` |

## Order of work

1. **Mission first.** Rewrite `SYSTEM_PROMPT.md`: who the agent is, the one problem, what "good"
   looks like, where the codebase and its data are, what needs the engineer's decision.
2. **Domain.** Set `list.domain` and the agent name.
3. **Extensions and tools.** One extension folder per capability. Tools call a service; if the
   engineer should have the same control, add the route and the UI in the same change.
4. **Settings.** Tier, thinking, tool summary, subagent defaults, pulse, theme.
5. **Verify** (below). Fix until green.
6. **Seed through the running factory.** Start it, then add cron entries, starter pages and
   preferences with the CLI or API, so they pass the same validation the UI uses.
7. **Hand over.** Send the factory agent a first message that states the mission and asks for a
   status page. Report to the engineer.

## Verify

```
cd .tsf
npm run typecheck
npm test            # includes the parity check
npm run build
npm start           # then, in another shell:
node cli/tsf.ts status
node cli/tsf.ts tools
```

The configure is done when: tests pass, the server starts, `status` answers, every new tool shows
in `tools`, the list shows the new domain name, and the agent's first reply reflects the mission.

## Report

State: mission in one line, extensions and tools added, cron entries, settings changed, the URL,
commands run with their results, anything the plan asked for that you did not do and why, and
every choice you made where the plan was silent (also append those to `docs/DECISIONS.md` if the
project has one).
