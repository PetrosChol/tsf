# operate: run and talk to a factory

All commands run in `<project>/.tsf`. The CLI is `node cli/tsf.ts <command>` (or `npm run tsf -- <command>`).
It reads the port and token from `.tsf/.env` and calls the same API as the UI.

## Start and stop

| Goal | Command |
|---|---|
| Start | `npm start` |
| Start and restart on code changes | `npm run dev` |
| Stop | Ctrl+C in that terminal (the server shuts down cleanly) |
| Is it up? | `node cli/tsf.ts status` |

Stopping the server pauses the agent. On the next start it reloads its session, delivers messages
that were queued, re-plans cron, and restarts jobs flagged `restart_on_boot`. A run that was in
flight is not resumed; its unfinished tool calls are closed with an "interrupted" result.

## Talk to the agent

| Goal | Command |
|---|---|
| Send and return | `node cli/tsf.ts send "summarize today's signups"` |
| Send and stream the reply | `node cli/tsf.ts send "..." --wait` |
| Queue behind the current run | `... --queue` |
| Redirect the current run | `... --steer` |
| Stop the current run | `node cli/tsf.ts stop` |
| Recent conversation | `node cli/tsf.ts transcript 20` |
| Live event stream | `node cli/tsf.ts tail` |
| Fresh context | `node cli/tsf.ts session new` |

While the agent is busy, a message either **steers** (joins the run after the current tool batch)
or **queues** (waits for the run to end). The default is `agent.busyMode`; in the UI, `B` toggles it.

## Inspect

`pages`, `cron`, `jobs`, `subagents`, `tools`, `traces [kind]`, `stats`, `settings get [path]`.
Run `node cli/tsf.ts help` for the full list.

## Change settings

`node cli/tsf.ts settings set agent.thinking high`. Values are JSON when they parse as JSON.
Changes apply from the agent's next model request. See `references/settings.md`.

## When you are the in-loop agent

Prefer the CLI or API over editing `settings.json` or the database while the server runs: they
validate, notify the UI and write traces. Edit files directly only when the server is stopped.
