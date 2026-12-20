# deploy: keep a factory running

A factory is useful when it is always on. "Deploy" here means: a machine that stays up, a process
that restarts, and a private way for you to reach it.

## Options

| Where | How | Notes |
|---|---|---|
| Your workstation | `npm start` in a terminal, or a login service | Simplest. Stops when the machine sleeps. |
| A container | `cookbooks/sandbox.md` with `restart: unless-stopped` | Recommended default: isolated and restarts itself. |
| A small server or VM | the container, or a service unit running `node server/main.ts` | Reach it through an SSH tunnel or a private network. |

## Reaching it from elsewhere

The server binds to loopback and checks the Host header. Keep it that way and bring yourself to
it instead:

```
ssh -N -L 4910:127.0.0.1:4910 you@server      # then open http://127.0.0.1:4910
```

A private network (Tailscale, WireGuard) with a local forward works the same way. Do not put the
factory behind a public reverse proxy: the bearer token is its only credential and the agent has
a shell.

## Service unit (Linux, systemd)

```
[Unit]
Description=Tiny Software Factory (%i)
After=network-online.target

[Service]
WorkingDirectory=/srv/%i/.tsf
ExecStart=/usr/bin/node server/main.ts
Restart=always
RestartSec=3
User=tsf

[Install]
WantedBy=multi-user.target
```

## Before leaving it alone

- A provider key is set and `node cli/tsf.ts status` does not say "mocked model".
- `limits.maxDailySpendUsd` is a number you are comfortable losing in a day.
- Cron entries and the pulse are what you intend (`node cli/tsf.ts cron`).
- `npm test` passes on that machine.
- You know how to stop it: `node cli/tsf.ts stop` stops a run; stopping the service stops everything.

## Backups

Everything worth keeping is in `.tsf/`: `data/` (database, pages, images, logs), `settings.json`,
`SYSTEM_PROMPT.md`, `themes/`, `harness_engineering/`. Stop the server (or copy `tsf.db` together
with its `-wal` file) and archive the folder.
