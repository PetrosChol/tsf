# observability: what happened and what it cost

If it is not measured it cannot be improved. Everything that costs tokens or time writes a
**trace** row (SQLite table `traces`): kind, title, details, tokens in/out, cost, duration, time.

## Kinds

| Kind | One row per |
|---|---|
| `turn` | model response of the factory agent (text, thinking, tool calls, tier) |
| `tool` | tool call (arguments, result, error flag, duration) |
| `summary` | tool-summary line |
| `subagent` | finished subagent run (task, answer, calls, budget) |
| `cron` | cron firing or skip |
| `job` | job start by the agent, finish, interruption |
| `pulse` | pulse fired or skipped |
| `compaction` | context compaction (before → after, summary) |
| `self_change` | change the agent made to its own settings, prompt, themes, cron or session |
| `image`, `classifier` | image generation, classifier call |
| `error` | failed run, failed summary, interrupted run |

## Read them

| Who | How |
|---|---|
| Engineer | Settings → Traces (`O`): totals, filter by kind, search, click for full JSON |
| CLI | `node cli/tsf.ts traces [kind]`, `node cli/tsf.ts stats` |
| Factory agent | `tsf_traces` (list, read, stats) |
| Directly | `sqlite3 .tsf/data/tsf.db "select kind, count(*), sum(cost) from traces group by kind"` |

## Live numbers

Nav bar items (Settings → Nav Bars): tool calls, input, output and total tokens, session cost,
context bar. They count the current session and reset on "New session".

## Cost

Cost = tokens × `models.stack` price of the tier that answered. Input counts fresh input plus
cache reads and writes at the input price, so the figure is an upper estimate when a provider
discounts cached tokens. Today's total is checked against `limits.maxDailySpendUsd`; when it is
reached, cron firings, pulses, new subagents and images stop until midnight (server local time).
The engineer's own messages are never blocked.

## Tool summaries

A lightweight model turns every N tool calls into one line in the agent panel (Settings → Tool
Summary, `U`): every 1/2/3/5/10 calls, 1–5 visible lines, its own tier and thinking, an editable
prompt (4000 characters at most, "Default prompt" restores it). Clicking a line shows the raw
calls. Each line records its own cost; the tab shows the total.

## Questions this answers

- "What did it do overnight?" → traces of kind `cron`, `turn`, `job` since yesterday.
- "What changed its behaviour?" → kind `self_change`.
- "Where does the money go?" → `stats` by kind, then `subagent` and `turn` rows sorted by cost.
- "Why did that run stop?" → kind `error`, and the last `turn` row's `stopReason`.
