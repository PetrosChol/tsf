# API

Base: `http://127.0.0.1:<TSF_PORT>/api`. Every request needs `Authorization: Bearer <TSF_TOKEN>`
(both values are in `.tsf/.env`). Bodies and responses are JSON. Errors: `{ "error": "message" }`
with 400 (invalid), 401 (token), 403 (Host not loopback), 404 (not found).

The source of truth is `.tsf/shared/routes.ts`; this page mirrors it. The last column is the
agent tool that does the same thing.

```
curl -s -H "Authorization: Bearer $TSF_TOKEN" http://127.0.0.1:$TSF_PORT/api/state
```

## Agent and session

| Route | Body / query | Tool |
|---|---|---|
| `GET /state` | | `tsf_context` |
| `POST /agent/message` | `{text, mode?: "steer"\|"queue", source?: "cli"\|"page", label?}` | (conversation) |
| `POST /agent/stop` | | (conversation) |
| `DELETE /agent/queue/:id` | drop a queued message | (conversation) |
| `GET /agent/transcript` | messages, summaries, streaming partial, running tools | `tsf_traces` |
| `POST /agent/session` | new session | `tsf_context` |
| `POST /agent/compact` | compact now | `tsf_context` |

## Settings, tools, prompt

| Route | Body / query | Tool |
|---|---|---|
| `GET /settings` | `?path=agent.tier` for one value | `tsf_settings` |
| `PATCH /settings` | `{path, value}` or `{changes: [{path, value}]}` | `tsf_settings` |
| `POST /settings/reset` | `{path}` | `tsf_settings` |
| `GET /tools` | each tool with schema, enabled flag and rendered params (json, typescript, python) | `tsf_settings` |
| `GET /harness` | extensions | `tsf_settings` |
| `GET /models` | stack, image model, runtime name | `tsf_settings` |
| `POST /pulse/fire` | pulse now | `tsf_settings` |
| `GET /prompt/system` | system prompt, snippets, extension prompts, custom prompts | `tsf_snippets` |
| `PUT /prompt/system` | `{text}` | `tsf_snippets` |
| `GET /prompt/preview` | assembled prompt | `tsf_snippets` |
| `POST /prompt/snippets` | `{kind: "snippet"\|"custom", name?, text}` | `tsf_snippets` |
| `PATCH /prompt/snippets/:id` | `{name?, text?, enabled?}` | `tsf_snippets` |
| `DELETE /prompt/snippets/:id` | | `tsf_snippets` |

## Pages and UI

| Route | Body / query | Tool |
|---|---|---|
| `GET /pages` | tree + focused id | `pages_read` |
| `GET /pages/:id` | node, html, rendered html | `pages_read` |
| `POST /pages` | `{title, html?, kind?, folder?, tag?, description?, position?, focus?}` | `pages_create` |
| `PATCH /pages/:id` | `{title?, html?, edits?, folder?, position?, tag?, description?, focus?}` | `pages_update` |
| `DELETE /pages/:id` | | `pages_delete` |
| `POST /ui` | `{action: focus\|unfocus\|open_settings\|close_settings\|panel\|tools_view, …}` | `tsf_ui` |
| `GET /components` | `?name=` for one | `components_stash` |
| `POST /components` | `{name, html, description?}` | `components_stash` |
| `DELETE /components/:name` | | `components_stash` |

## Automation

| Route | Body / query | Tool |
|---|---|---|
| `GET /cron` | | `tsf_cron` |
| `POST /cron` | `{name, schedule, prompt, enabled?}` | `tsf_cron` |
| `PATCH /cron/:id` | any of the above | `tsf_cron` |
| `DELETE /cron/:id` | | `tsf_cron` |
| `POST /cron/:id/run` | fire now | `tsf_cron` |
| `GET /jobs` | `?status=` | `jobs_list` |
| `POST /jobs` | `{name, kind, command?, task?, tier?, budget_usd?, time_limit_seconds?, restart_on_boot?, notify?}` | `jobs_run` |
| `GET /jobs/:id` | `?tail=200` | `jobs_read` |
| `POST /jobs/:id/stop` | | `jobs_stop` |
| `GET /subagents` | runs + running count | `subagent_read` |
| `POST /subagents` | `{name, task, specialization?, tier?, thinking?, tools?, budget_usd?, time_limit_seconds?}` | `subagent_run` |
| `GET /subagents/:id` | full run with tool calls | `subagent_read` |
| `POST /subagents/:id/stop` | | `subagent_stop` |

## Preferences, identity, themes, images, classifier

| Route | Body / query | Tool |
|---|---|---|
| `GET /preferences`, `POST /preferences` `{text, category?}` | | `read_user_preferences`, `create_user_preference` |
| `PATCH /preferences/:id` `{text?, category?, enabled?}`, `DELETE /preferences/:id` | | `update_user_preference`, `delete_user_preference` |
| `GET /identity`, `PUT /identity` `{name}` | | `agent_identity` |
| `GET /themes`, `POST /themes` `{name, vars}` | | `tsf_themes` |
| `PATCH /themes/:id`, `DELETE /themes/:id`, `POST /themes/:id/set` | | `tsf_themes` |
| `GET /images`, `POST /images` `{prompt, name?}`, `GET /images/:id` (binary) | | `image_create` |
| `POST /images/:id/edit` `{prompt, name?}` | | `image_edit` |
| `POST /classify` `{question, input, labels?, tier?}` | | `ask_classifier_model` |

## Observability

| Route | Body / query | Tool |
|---|---|---|
| `GET /traces` | `?kind=&q=&limit=` | `tsf_traces` |
| `GET /traces/stats` | totals per kind, today's spend | `tsf_traces` |
| `GET /traces/:id` | one trace with details | `tsf_traces` |
| `GET /summaries` | recent tool-summary lines and total cost | `tsf_traces` |

## Event stream: `GET /api/events`

Server-Sent Events. Send `Last-Event-ID: <n>` to get everything after event `n` replayed (the
last 5000 events are kept). Frames:

```
id: 412
event: message
data: {"data": { ... }, "ts": 1794842880810}
```

The first frame is always `hello` with `{lastEventId, state}`. `delta` frames carry no id and are
not replayed; after a reconnect, `GET /agent/transcript` returns the partial text so far.

| Event | Data |
|---|---|
| `hello` | `{lastEventId, state}` (state = `GET /state`) |
| `status` | `{status: {state: idle\|running\|compacting, label, since}}` |
| `queue` | `{queue[], steered?}` |
| `message` | `{message, counters, context}` (a completed user, assistant or tool-result message) |
| `delta` | `{kind: text\|thinking, text}` (live only) |
| `tool_start` | `{callId, name, args}` |
| `tool_end` | `{callId, name, isError, durationMs, counters}` |
| `summary` | `{summary: {id, text, callIds, toolNames, durationMs, cost, afterSeq}}` |
| `session` | `{id, startedAt, counters, context}` |
| `settings` | `{path, value, actor, settings}` |
| `pages` | `{tree}` |
| `ui` | `{action: focus\|unfocus\|open_settings\|close_settings, id?, tab?}` |
| `compaction` | `{state: started\|done, reason, context?}` |
| `pulse` | `{nextAt, firedAt?}` |
| `identity` | `{name}` |
| `themes` | `{themes}` |
| `notice` | `{level: info\|error, text}` |
| `cron`, `job`, `subagent`, `preferences`, `images`, `components`, `prompt`, `trace` | the changed list or item; clients refetch |
