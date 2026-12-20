---
name: tsf
description: Install, configure, operate and grow a Tiny Software Factory, a small web app with a durable agent that lives in .tsf/ next to a codebase. Use for "/tsf init <path>", "/tsf configure <plan>", and any work on the factory's pages, cron, jobs, subagents, models, extensions, tools, themes or deployment.
---

# /tsf: Tiny Software Factory

A Tiny Software Factory (TSF) is a small app built to work on **one problem** around the clock.
A durable agent lives inside its server and keeps working when the browser is closed; the engineer
stays near the loop (reviews, decides) instead of in it. The factory is liquid software: every
prompt, tool, hotkey, extension and theme is meant to be reshaped, by you now and by the factory
agent later.

You are the **in-loop agent**. The **factory agent** is the one inside `.tsf/`. Do not confuse them.

## Routing

Read the cookbook for the request before acting. Arguments follow the command word.

| Request | Cookbook |
|---|---|
| `/tsf init <path>`: mount a new factory in a project | `cookbooks/init.md` |
| `/tsf configure <absolute-plan-path>`: specialize a factory from a plan | `cookbooks/configure.md` |
| `/tsf install`: dependencies, build, first start of an initialized factory | `cookbooks/install.md` |
| `/tsf prime`: read-only tour of the whole system | `cookbooks/prime.md` |
| start, stop, status, send a message, watch the agent | `cookbooks/operate.md` |
| mission, system prompt, snippets | `cookbooks/mission.md` |
| scheduled prompts, pulse | `cookbooks/cron.md` |
| long-running background work | `cookbooks/jobs.md` |
| delegation, budgets | `cookbooks/subagents.md` |
| pages, the list domain, components | `cookbooks/pages.md` |
| model tiers, providers, keys, thinking | `cookbooks/models.md` |
| traces, costs, what happened | `cookbooks/observability.md` |
| add or change a harness extension | `cookbooks/extensions.md` |
| add or change an agent tool or UI control | `cookbooks/tools.md` |
| the parity check and how to fix a failure | `cookbooks/parity.md` |
| themes, nav bars, animations | `cookbooks/themes.md` |
| hotkeys | `cookbooks/hotkeys.md` |
| run inside a container or sandbox | `cookbooks/sandbox.md` |
| run on a server, keep it alive | `cookbooks/deploy.md` |
| pull template improvements into a running factory | `cookbooks/upgrade.md` |
| something is broken | `cookbooks/troubleshoot.md` |
| what a word means | `cookbooks/terminology.md` |

References (read when a cookbook points to them): `references/architecture.md` (file map, data
flow, durability), `references/settings.md` (settings schema), `references/api.md` (routes, SSE
events). Plan starting points are in `templates/`. Container files are in `agent-sandboxes/`.

## Hard rules

1. **Never modify the template.** `init` copies out of the template repository; nothing writes back into it. Changes for one project happen in that project's `.tsf/`.
2. **Every UI control ships with an agent tool in the same change.** A control without a tool is a bug. Declare the route in `shared/routes.ts` with its tool and run the parity check.
3. **One API for all.** UI, CLI and agent tools call the same server service. Never put logic in a route handler or a tool that the other cannot reach.
4. **Bind to localhost and keep the token.** The server listens on `127.0.0.1` only and every `/api` route needs the bearer token. Do not add an unauthenticated route, do not bind `0.0.0.0`, do not print or commit the token.
5. **Secrets stay in `.env` files.** Never write an API key or the token into `settings.json`, a page, a prompt, a trace or a commit.
6. **Limits are the engineer's.** Do not raise `limits.*`, remove a ceiling check, or unlock the `factory` extension unless the engineer asks for exactly that.
7. **Pages stay sandboxed.** Agent-written HTML renders in the sandboxed iframe with no network access. Do not add `allow-same-origin`, loosen its CSP, or render page HTML in the app document.
8. **Verify, then report.** After any change: typecheck, run `npm test`, start the server and confirm it answers. Report what you ran and what it printed; if something failed, say so.
9. **Check before you rely.** Library APIs and model ids change. Read the installed package or current docs before using one, especially the agent runtime (pi) and `models.stack` entries.
10. **Ask only when blocked or hard to undo.** Deleting data, spending real money on models, exposing the server, or rewriting the mission need a yes. Everything else: decide, note it in `docs/DECISIONS.md`, continue.
