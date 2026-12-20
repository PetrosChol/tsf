# Shades

A deliberately small mock product: pick a mood, get a five-colour palette, save or export it.
It exists so a Tiny Software Factory has a real codebase and real-looking data to be mounted next to.

```
node scripts/seed.mjs      # 14 days of sample events in data/events.jsonl
node server.mjs            # http://127.0.0.1:4700
```

## Data

`data/events.jsonl`, one JSON object per line:

| Field | Meaning |
|---|---|
| `ts` | ISO timestamp |
| `user` | anonymous user id |
| `type` | `visit`, `generate`, `save`, `export`, `signup` |
| `mood` | palette mood for generate / save / export: `calm`, `bold`, `earthy`, `neon`, `mono` |
| `format` | export format: `css` or `json` |

The seed data has slow growth, quiet weekends, and one day (four days before today) on which
exports almost stopped. A product-analytics factory should notice that day.

## Files

`server.mjs` (HTTP server and event log), `palette.mjs` (palette maths), `public/index.html`
(the app), `scripts/seed.mjs` (sample data). No dependencies.
