# troubleshoot

Start with three facts: `node cli/tsf.ts status`, the server's terminal output, and
`node cli/tsf.ts traces error`.

| Symptom | Likely cause | Fix |
|---|---|---|
| CLI: "Cannot reach the factory" | server not running, or another port | `npm start`; check `TSF_PORT` in `.tsf/.env` |
| Browser shows "Client not built" | `client/dist` missing | `npm run build` in `.tsf/` |
| API returns 401 | wrong or missing token | open the app from the server's own URL (it hands the page its token); for curl use `Authorization: Bearer $TSF_TOKEN` from `.tsf/.env` |
| API returns 403 "Forbidden host" | request through a hostname or proxy | use `http://127.0.0.1:<port>`; tunnel instead of proxying |
| Replies start with "(mock runtime…" | no provider key found | set `OPENROUTER_API_KEY` in `<project>/.env`, restart |
| Run fails: unknown provider / model | bad `models.stack` entry | fix provider or model id (`cookbooks/models.md`) |
| Run fails with an auth error | key does not match the tier's provider | use a key for that provider or change the tier's provider |
| Agent says a tool "is not enabled" | tool or its extension is off | Settings → Tools / Harness, or `settings set tools.disabled []` |
| A setting change is rejected | validation or a ceiling | read the message: it names the path and the limit |
| Cron did not fire | disabled, daily cap reached, or previous firing still queued | `node cli/tsf.ts cron`; `traces cron` shows skips and why |
| Nothing happens after a message | agent busy and mode is queue | look at the queue under the transcript; `stop`, or press `B` for steer |
| "Compaction failed" notice | compaction tier unreachable | check `context.compactionTier` and its key; "New context" as a last resort |
| bash tool or shell jobs fail on Windows | Git Bash not installed | install Git for Windows |
| Server will not start: "Tool name … defined twice" | two extensions define the same tool | rename one |
| Server will not start: extension must default-export id | folder name and `id` differ | make them equal |
| `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` or similar at start | non-erasable TypeScript in server code | no enums or parameter properties; `import type` for types |
| Port in use | another factory or a stale process | change `TSF_PORT`, or stop the other process |
| Page is blank | the HTML relies on the network | pages have none: inline styles, scripts and data |
| UI looks stale after a code change | old client build | `npm run build`, hard reload |

## Resetting

| Reset | How (server stopped) |
|---|---|
| Conversation only | "New session" in the UI (no need to stop) |
| Settings | delete `.tsf/settings.json` (defaults return) |
| Everything the factory produced | delete `.tsf/data/` |
| Token | delete the `TSF_TOKEN` line in `.tsf/.env` (a new one is generated) |

## Still stuck

Run `npm test`. A failing test usually points at the broken piece. Then read
`references/architecture.md` for the data flow of the part that fails.
