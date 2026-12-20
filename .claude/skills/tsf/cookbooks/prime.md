# prime: a read-only tour of the whole system

Use at the start of a session, before touching anything, to load an accurate picture of this
factory. **Read only.** Do not edit files, change settings, send the agent messages or start jobs.

## Read, in this order

1. `SKILL.md` (this skill): the routing table and the hard rules.
2. `references/architecture.md`: file map, data flow, durability.
3. `.tsf/SYSTEM_PROMPT.md`: what this factory is for.
4. `.tsf/settings.json`: tier, thinking, enabled extensions, limits, pulse, list domain.
5. `.tsf/harness_engineering/`: list the folders; open any `extension.ts` not in the shipped set.
6. `.tsf/shared/routes.ts`: every route and the tool that covers it.
7. `references/settings.md` and `references/api.md` when a detail is needed.

## Ask the running factory (if it is up)

```
cd .tsf
node cli/tsf.ts status
node cli/tsf.ts tools
node cli/tsf.ts pages
node cli/tsf.ts cron
node cli/tsf.ts jobs
node cli/tsf.ts stats
node cli/tsf.ts transcript 10
```

All of these are reads. If the CLI cannot reach the server, say so and continue from the files.

## Then report, briefly

- **Mission** in one sentence, or "empty factory" if none.
- **State**: running or not, URL, runtime (real model or mock), tier and thinking.
- **Shape**: list domain, number of pages, extensions beyond the shipped eleven, custom tools.
- **Automation**: cron entries, pulse, running jobs.
- **Spend**: today and total; the daily cap.
- **Anything off**: failing status, errors in recent traces, a parity gap, local edits to shipped files.

End by asking what the engineer wants to do. Do not propose changes unless asked.
