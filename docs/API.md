# tsf API (M3)

Local only: `npm run tsf -- serve --repo DIR` binds `127.0.0.1:7317` and prints
`http://127.0.0.1:7317/#token=…`. The token is new each launch, held only in server memory and
your browser tab, and never written to disk or given to an agent.

Every `/api/*` call except `/api/health` needs `Authorization: Bearer <token>`. A request whose
Host is not `localhost`/`127.0.0.1` gets 403. Errors are `{ "error": "…" }` with
400 (bad input), 401 (token), 403 (host), 404 (no such run or file), 409 (wrong state or busy).

`--fake <scenario>` (`repair`, `three-strikes`, `tamper`, `needs-you`) swaps in the scripted agent:
zero usage, real state machine, checks, guards and git. The repo must be a copy of the sample
(`npm run tsf -- init-sample DIR`).

## Reads

| | |
|---|---|
| `GET /api/state` | repo, mode (real/fake), sandbox, profile (models, caps, checks), run summaries, open asks, working run, latest rate-limit info |
| `GET /api/runs` | run summaries, newest first |
| `GET /api/runs/:id` | the full `run.json` |
| `GET /api/runs/:id/events` | the trace (`events.jsonl`) as an array |
| `GET /api/runs/:id/report` | `report.md` (text) |
| `GET /api/runs/:id/diff` | `final.diff` (text): what the land gate commits |
| `GET /api/runs/:id/checks/:n` | check results of attempt n, with output tails |
| `GET /api/profile` | the full profile, role prompts (repo or built-in default) and lessons; read-only |
| `GET /api/guardrails` | protected paths, secret patterns, tools per role, Bash allow/ask, sandbox, native settings |

## Commands

Commands that start agent work return **202** right away; follow progress on the stream.
Only one run works at a time (shared usage limits): starting a second gets 409.

| | body | |
|---|---|---|
| `POST /api/runs` | `{task, ackBudgetUsd}` | `ackBudgetUsd` must equal the profile's run cap, so a run can't start before you've seen the cap |
| `POST /api/runs/:id/answer` | `{text}` | answers the foreman's questions |
| `POST /api/runs/:id/plan/approve` | — | **gate 1** |
| `POST /api/runs/:id/plan/changes` | `{feedback}` | back to the foreman |
| `POST /api/runs/:id/land/approve` | `{diffHash}` | **gate 2**: commits on the run branch only if the hash is the reported diff's; never pushes |
| `POST /api/runs/:id/land/reject` | `{feedback}` | closes the run; nothing is committed |
| `POST /api/runs/:id/pause` | — | interrupts the agent call, denies the run's open asks, pauses before the next phase |
| `POST /api/runs/:id/resume` | — | continues a paused run from where it stopped |
| `POST /api/runs/:id/cancel` | `{reason?}` | stops for good (pauses first if working); the worktree is kept |
| `POST /api/asks/:askId` | `{allow, note?}` | answers a "needs you" tool approval |

## Stream: `GET /api/stream` (SSE)

The first message is `hello` with the same payload as `/api/state`; after a reconnect a client
starts over from it. After that:

| event | data |
|---|---|
| `event` | `{runId, event}`: one trace event (state change, tool call, guard decision, checks, usage…) |
| `run` | `{run}`: the full run after every checkpoint |
| `ask` / `ask_resolved` | a tool approval opened / answered |
| `working` | `{runId}`: the run now working, or `null` |
| `error` | `{runId, message}` |
| `ping` | keep-alive every 15 s |

`GET /` serves the built console (`web/dist`) with `X-Frame-Options: DENY` and a strict CSP.

A full run driven with nothing but curl: [`docs/evidence/m3/drive.sh`](evidence/m3/drive.sh).
