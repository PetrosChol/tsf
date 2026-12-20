# cron: prompts on a schedule, and the pulse

A cron entry is three things: a **name**, a **schedule** and a **prompt**. When it is due, the
prompt is delivered into the agent's session as `<event source="cron" name="...">`. This happens
on the server, so it works with every browser closed.

## Schedules

| Form | Meaning |
|---|---|
| `every 15m`, `every 2h`, `every 1d` | interval, counted from the last firing |
| `hourly`, `daily` | on the hour; 09:00 every day |
| `0 9 * * 1-5` | five cron fields: minute hour day-of-month month day-of-week (server local time) |

## Manage

| Who | How |
|---|---|
| Engineer | Settings → Cron (`R`): add, edit, enable, "Run now", delete |
| CLI | `node cli/tsf.ts cron add "<name>" "<schedule>" "<prompt>"`, `cron ls`, `cron run <id>`, `cron off <id>`, `cron rm <id>` |
| Factory agent | `tsf_cron` (list, create, update, delete, enable, disable, run) |

## Behaviour to know

- A firing is **queued** when the agent is busy and runs after the current work.
- If the previous firing of the same cron is still waiting in the queue, the new one is skipped
  (and traced), so a slow agent is not buried.
- After downtime each cron fires at most once; missed runs are not replayed.
- The agent must get the engineer's go-ahead for anything more frequent than every 5 minutes
  (`confirm: true`). `limits.minCronMinutes` is the hard floor.
- When today's spend reaches `limits.maxDailySpendUsd`, scheduled firings are skipped until midnight.
- Every firing and every skip is a `cron` trace: Settings → Traces, kind `cron`.

## Writing a cron prompt

The agent that receives it has no memory of why it was created beyond its session context.
Write the prompt so it stands alone: what to check, where, what to produce (which page, which
tag), and when to stay silent. Example:

> Read yesterday's events from data/events.jsonl. Update the "Daily numbers" report with signups,
> exports and the top three palettes. If signups fell more than 30% against the 7-day average,
> add a line at the top and say so in one sentence. Otherwise reply "updated".

## Pulse

The pulse is one built-in schedule: every `pulse.minutes` (default 30) an idle agent gets
`pulse.prompt` and reviews its mission, jobs and unfinished work. It is off by default
(Settings → Pulse, `W`, or `tsf_settings`). A pulse is skipped while the agent is busy or has
queued messages. Use cron for specific recurring tasks and the pulse for "is there anything I
should move forward?".
