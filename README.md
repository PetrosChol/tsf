# Tiny Software Factory

A small web app with a durable agent inside it, built to be mounted next to a codebase and
specialized for **one problem**. The agent keeps working when the browser is closed: it answers
messages, runs prompts on a schedule, wakes itself with a pulse, runs background jobs and
delegates to budgeted subagents. You stay near the loop: you check in, review and decide.

This repository is the **empty factory**: the full template with no purpose yet. It is my own
implementation of the idea shown in IndyDevDan's "Tiny Software Factories" lessons, rebuilt from
what the lessons show; no code from the original was available or used.

```
List (left)            Focus (center)                 Agent (right)
pages in folders       the selected page,             the durable agent: messages,
                       agent-written HTML             thinking, tool summaries
```

Core rule, enforced by a test: **every control in the UI has a matching agent tool**, and the
UI, the CLI and the tools all call the same server services.

## Requirements

- Node.js 22.19 or newer (developed on 24)
- Git Bash on Windows (the agent's `bash` tool and shell jobs use it)
- A model provider key for real model calls (optional: without one the factory runs on a built-in mock)

## Quick start (the template itself)

```
cd .tsf
npm install
npm run build
npm start              # http://127.0.0.1:4900
```

Open the URL and send `ping`.

## Mount a factory in your own project

With Claude Code opened in this repository:

```
/tsf init ../my-project                          # copy the factory, pick ports, make a token
cd ../my-project
/tsf configure /absolute/path/to/plan.md         # specialize it from a plan
```

Or without Claude Code: `node .claude/skills/tsf/scripts/init.mjs ../my-project --install`.

A worked example ships with the template: `examples/shades/` is a tiny mock product, and
`prompts/product-analytics-plan.md` is the plan that turns an empty factory into a product
analytics agent for it. A blank outline is in `.claude/skills/tsf/templates/plan-template.md`.

## Keys and environment

| File | Variable | Purpose |
|---|---|---|
| `.env` (project root) | `OPENROUTER_API_KEY` | Default provider for all six model tiers |
| | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | Only if you point tiers at those providers in `models.stack` |
| `.tsf/.env` | `TSF_PORT` | Server port (template 4900; `init` picks a free one from 4910) |
| | `TSF_CLIENT_PORT` | Vite dev server port, only for UI development |
| | `TSF_TOKEN` | Bearer token for the API; generated on first start or by `init` |
| shell | `TSF_MOCK=1` | Force the mocked model even when a key exists |

Copy `.env.example` to `.env` and fill in one key. Neither `.env` file belongs in version control.
The values in `.tsf/.env` win over same-named variables in the shell.

## Commands (run in `.tsf/`)

| Command | What it does |
|---|---|
| `npm start` | Start the server (API, event stream and the built client) |
| `npm run dev` | Start the server and restart it when server code changes |
| `npm run build` | Build the client into `client/dist` |
| `npm run dev:client` | Vite dev server for UI work (open it with `?token=<TSF_TOKEN>` once) |
| `npm run typecheck` | TypeScript check of server, client, CLI and tests |
| `npm test` | Unit and integration tests, including the parity check |
| `npm run parity` | Only the agentic-access-parity check |
| `npm run test:e2e` | Browser smoke test (Playwright, uses the installed Edge or Chrome; build first) |
| `npm run tsf -- <command>` | The CLI, same as `node cli/tsf.ts <command>` |

CLI commands: `status`, `send "<text>" [--queue|--steer] [--wait]`, `stop`, `session new`,
`compact`, `transcript [n]`, `pages [ls|show|rm]`, `cron [ls|add|rm|run|on|off]`,
`jobs [ls|run|read|stop]`, `subagents [ls|read|stop]`, `settings get|set`, `tools`,
`traces [kind]`, `stats`, `tail`.

## Hotkeys

Keys without a modifier work when the message box does not have focus. `/` jumps into it, `Esc`
leaves it. Every combo can be changed in Settings → Hotkeys, by the agent, or with the CLI.

| Group | Action | Key |
|---|---|---|
| Panels | Open or close the list | `[` |
| Panels | Open or close the page | `\` |
| Panels | Unfocus: close the open page | `` ` `` |
| Panels | Open or close the agent | `]` |
| Panels | Open page 1 to 9 in the list | `1`–`9` |
| Agent | Message the agent | `/` |
| Agent | Stop the agent | `Cmd/Ctrl + .` |
| Agent | When busy: queue or steer | `B` |
| Agent | Earlier and later prompts, in the message box | `↑` `↓` |
| Settings | Settings | `,` |
| Settings | Agent settings | `S` |
| Settings | Context | `C` |
| Settings | Model | `M` |
| Settings | Prompt | `P` |
| Settings | Tools | `T` |
| Settings | Cron | `R` |
| Settings | Jobs | `J` |
| Settings | Subagents | `G` |
| Settings | Preferences | `L` |
| Settings | Tool Summary | `U` |
| Settings | Pulse | `W` |
| Settings | Traces | `O` |
| Settings | Harness | `E` |
| Settings | Theme | `H` |
| Settings | Animations | `A` |
| Settings | Nav Bars | `N` |
| Settings | Hotkeys | `?` |

## What is in the box

- **Durable agent**: one long-lived session owned by the server. Messages steer or queue while it
  is busy, Stop works, everything survives a restart.
- **Core Four control**: context (1M window, background compaction at 200k, blocking at 502k),
  model (six tiers, thinking level), prompt (system prompt, snippets, extension prompts, custom
  prompts), tools (per-tool switches, three views, params as JSON, TypeScript or Python).
  Changes apply from the agent's next request.
- **Self-modification with limits**: the agent can change its own settings, prompt, tools,
  theme and schedule. It cannot touch `limits.*`, cannot disable the `factory` extension, and
  every self-change is traced.
- **Pages**: agent-written HTML in nested folders, rendered in a sandboxed frame; a page can
  message the agent with `tsf.send("…")` or `data-send="…"`.
- **Cron prompts, pulse, durable jobs**: scheduled prompts, an optional periodic wake-up, and
  background shell or agent jobs with logs.
- **Subagents**: one-off agents with their own tier, prompt, tools, and a spend and time budget
  that code enforces.
- **Tool summary, classifier, preferences, identity, images.**
- **Observability**: every turn, tool call, subagent, cron firing, job, pulse and summary is a
  trace with tokens, cost and duration; a daily spend cap stops proactive work.
- **Look and controls**: themes, animations, configurable nav bars, editable hotkeys.
- **11 harness extensions** in `.tsf/harness_engineering/`, 31 agent tools, 17 settings tabs.

## Layout

```
.claude/skills/tsf/     the /tsf skill: SKILL.md, 22 cookbooks, references, templates, sandbox files, init script
.tsf/                   the factory: server/, client/, cli/, shared/, harness_engineering/, tests/
prompts/                plans for /tsf configure
examples/shades/        mock product used by the sample plan
docs/                   SPEC.md, DECISIONS.md, PLAN.md
tsf-build-kit/          the source material this was rebuilt from
```

More detail: `.claude/skills/tsf/references/architecture.md` (file map, data flow, durability),
`references/settings.md` (every setting), `references/api.md` (routes and events).

## Security in short

The server listens on `127.0.0.1` only, rejects requests whose Host header is not loopback, and
requires the bearer token on every API route. Pages run sandboxed with no network access. The
agent has a shell in the workspace: for a codebase or inputs you do not fully trust, run the
factory in the container from `.claude/skills/tsf/agent-sandboxes/`.

## Model tiers

Tiers map to models in `.tsf/settings.json` under `models.stack`. The defaults use OpenRouter:

| Tier | Model | Context | $ per 1M in / out |
|---|---|---|---|
| SOTA S+ | `anthropic/claude-opus-5.5` | 1M | 4 / 20 |
| SOTA S | `anthropic/claude-sonnet-5.5` | 1M | 2 / 10 |
| Workhorse A (default) | `minimax/minimax-m3.1-flash` | 1M | 0.15 / 0.60 |
| Workhorse B | `deepseek/deepseek-v4-flash` | 1M | 0.091 / 0.182 |
| Lightweight C | `qwen/qwen3.5-35b-a3b` | 262k | 0.14 / 1 |
| Lightweight D | `mistralai/mistral-nemo` | 131k | 0.029 / 0.03 |

Costs and budgets are computed from the prices in that file, so update them when you change a model.

## Status

Built and tested against the mocked model only: no provider key was available during the build,
so real model calls, image generation and provider-specific thinking levels have not been
exercised. See `docs/DECISIONS.md` for every choice made where the lessons were silent.
