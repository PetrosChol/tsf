# agent-sandboxes

Files for running a factory where its agent cannot reach the rest of your machine.

| File | Purpose |
|---|---|
| `Dockerfile` | Node 24, git, bash, ripgrep; non-root user; starts `node server/main.ts` in `/workspace/.tsf` |
| `compose.yaml` | Mounts the project at `/workspace`, publishes the port on `127.0.0.1` only, drops capabilities, sets CPU, memory and process limits, restarts unless stopped |

Usage and variations are in `../cookbooks/sandbox.md`.

## The three rules for any sandbox

1. **Mount only the project.** The agent's shell sees what you mount and nothing else.
2. **Publish only to loopback** (or a private tunnel). The bearer token is the factory's only credential.
3. **Keep state on a volume.** `.tsf/data`, `settings.json` and `.tsf/.env` must outlive the container, or the agent loses its session, schedule and token on every rebuild.

## Checking the isolation

```
docker compose -f compose.tsf.yaml exec factory bash -lc 'id; ls /; ls /workspace | head'
```

You should see user `node`, a plain Linux root, and your project under `/workspace`.
From another machine on your network, `http://<your-ip>:<port>` must not answer.

If `.tsf/node_modules` was installed on the host under another operating system (Windows or
macOS), delete it before the first `up`: the container installs its own Linux build.

`docker compose config` was used to validate `compose.yaml`; the image itself was not built as
part of the template's test suite. Build it once before relying on it.
