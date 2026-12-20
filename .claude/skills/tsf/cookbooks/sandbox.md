# sandbox: run a factory inside a container

A proactive agent with `bash` should not share your whole machine. `agent-sandboxes/` holds a
Dockerfile and a compose file that run one factory in a container with only the project mounted.

## What the container gives you

- The agent's coding tools and shell jobs see `/workspace` (your project) and nothing else on the host.
- The process runs as a non-root user.
- The port is published on the host's loopback only (`127.0.0.1:<port>`).
- Factory state (`.tsf/data`, settings, token) stays in the mounted project, so it survives
  rebuilding the image.

## Start

From the project root (the folder that contains `.tsf/`):

```
cp .claude/skills/tsf/agent-sandboxes/compose.yaml ./compose.tsf.yaml
docker compose -f compose.tsf.yaml up --build -d
docker compose -f compose.tsf.yaml logs -f
```

Open `http://127.0.0.1:<TSF_PORT>` (the port from `.tsf/.env`). Keys come from the project's `.env`.

## How it works

Inside a container the server must listen on the container's own interface for the port to be
published, so the image sets `TSF_BIND=0.0.0.0` **and** compose publishes it as `127.0.0.1:port`
on the host. The Host-header check and the bearer token still apply. Do not publish the port on
`0.0.0.0` on the host.

`TSF_BIND` is read only when `TSF_SANDBOX=1` is also set, so a normal install cannot be opened to
the network by a stray variable.

## Tighter setups

- Read-only code: mount the project read-only and mount only `.tsf/data` read-write. The agent
  can then analyse but not edit the codebase.
- No outbound network except the model provider: put the service on a network with an egress
  proxy that allows only `openrouter.ai` (or your provider).
- Resource limits: `cpus` and `mem_limit` are set in the compose file; adjust to the work.
- Other sandboxes (a VM, a cloud dev box, a remote sandbox service): the same three rules apply.
  Mount only the project, publish only to loopback or a private tunnel, keep the token.

## Stop

`docker compose -f compose.tsf.yaml down`. The session, cron entries and jobs are on disk and
come back on the next `up`.
