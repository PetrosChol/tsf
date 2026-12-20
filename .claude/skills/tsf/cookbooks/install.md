# install: from a template copy to a running factory

Use after `init` (or after cloning a project that already contains `.tsf/`).

## Requirements

- Node.js 22.19 or newer (`node --version`). The server runs TypeScript directly; there is no
  server build step.
- Git Bash on Windows (the agent's `bash` tool and shell jobs use it).
- A provider key for real model calls. Without one the factory starts on its mock model.

## Steps

```
cd <project>/.tsf
npm install
npm run build        # builds the client into client/dist
npm start            # prints the URL, e.g. http://127.0.0.1:4910
```

1. Put a key in `<project>/.env`: `OPENROUTER_API_KEY=...` (or `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`
   and point `models.stack` at those providers, see `cookbooks/models.md`).
2. Start the server. The first line of output is the URL; the third says which runtime is active
   and warns when no key was found.
3. Open the URL. Send `ping`. A reply means the agent, the event stream and the token all work.
4. Run `npm test` once to confirm the copy is intact.

## Files created on first start

`.tsf/data/` (SQLite database, pages, images, job logs) and, if missing, `.tsf/.env` with a new
token and `.tsf/settings.json` with defaults. None of these belong in version control.

## Ports

`TSF_PORT` and `TSF_CLIENT_PORT` in `.tsf/.env`. Change them there if they collide; nothing else
stores the port.
