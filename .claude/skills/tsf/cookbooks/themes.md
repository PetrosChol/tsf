# themes: look, nav bars, animations

## Themes

A theme is a set of colour variables applied to the whole app and passed into pages:

`bg panel panel2 border text muted accent accentText accentSoft good warn bad code`

- Built in: **Default TSF** (`default`) and **Midnight** (`midnight`). They cannot be edited or deleted.
- Custom themes are JSON files in `.tsf/themes/<id>.json`: `{ "name": "...", "vars": { ... } }`.
- Active theme: `theme.active`.

| Who | How |
|---|---|
| Engineer | Settings → Theme (`H`): click to switch, "New theme" copies the current one, colour pickers edit a custom theme |
| Factory agent | `tsf_themes` (list, read, create, update, delete, set). Variables left out of `create` come from the default theme |
| In-loop agent (configure) | write the JSON file while the server is stopped, or `POST /api/themes` while it runs |

Colours must be hex, `rgb()` or `hsl()`; anything else is rejected. Check contrast: `text` on `bg`
and `panel`, `accentText` on `accent`, `muted` still readable.

## Nav bars

Two bars, each `{ side, mode, items }` under `navbars.global` and `navbars.agent`:

- `items`: `status`, `model`, `toolCalls`, `tokensIn`, `tokensOut`, `tokensTotal`, `context`, `cost`, in display order.
- `mode`: `small` (inside the top bar or a thin strip) or `full` (its own full-width row).
- `side` (global bar): `left` or `right`.

Settings → Nav Bars (`N`), or ask the agent: "add tool calls and total tokens to the global nav
bar, small mode, left side". It uses `tsf_settings set navbars.global`.

## Animations

`animations.working`: the status chip spins and the logo glows while the agent runs.
`animations.crownPulse`: the logo flashes when a pulse fires. Both respect the system's
reduced-motion setting. Settings → Animations (`A`).

## Panels

`ui.panels.list|page|agent` open and close the three panes (`[`, `\`, `]`, or `tsf_ui panel`).
