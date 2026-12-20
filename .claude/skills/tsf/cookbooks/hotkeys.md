# hotkeys

Keys without a modifier work only when no text field has focus. `/` jumps into the message box,
`Esc` leaves it (and closes Settings). `Mod` is Cmd on macOS and Ctrl elsewhere.

## Defaults

| Group | Action | Key | Setting |
|---|---|---|---|
| Panels | Open or close the list | `[` | `hotkeys.panel-list` |
| Panels | Open or close the page | `\` | `hotkeys.panel-page` |
| Panels | Unfocus: close the open page | `` ` `` | `hotkeys.page-unfocus` |
| Panels | Open or close the agent | `]` | `hotkeys.panel-agent` |
| Panels | Open page 1 to 9 in the list | `1`–`9` | fixed |
| Agent | Message the agent | `/` | `hotkeys.agent-focus` |
| Agent | Stop the agent | `Mod+.` | `hotkeys.agent-stop` |
| Agent | When busy: queue or steer | `B` | `hotkeys.agent-busyMode` |
| Agent | Earlier and later prompts, in the message box | `↑` `↓` | fixed |
| Settings | Settings | `,` | `hotkeys.settings-open` |
| Settings | Agent settings / Context / Model / Prompt / Tools | `S` `C` `M` `P` `T` | `hotkeys.settings-<tab>` |
| Settings | Cron / Jobs / Subagents / Preferences / Tool Summary / Pulse | `R` `J` `G` `L` `U` `W` | `hotkeys.settings-<tab>` |
| Settings | Traces / Harness / Theme / Animations / Nav Bars / Hotkeys | `O` `E` `H` `A` `N` `?` | `hotkeys.settings-<tab>` |

Tab ids: `agent context model prompt tools cron jobs subagents preferences toolSummary pulse traces harness theme animations navbars hotkeys`.

## Changing one

- Engineer: Settings → Hotkeys (`?`) → Edit → press the new key (Esc cancels).
- Factory agent: `tsf_settings set hotkeys.settings-open ";"`.
- CLI: `node cli/tsf.ts settings set hotkeys.agent-busyMode q`.

Combos are lower-case, modifiers first: `mod+k`, `alt+p`, `;`. Two actions cannot share a combo,
and `1`–`9` are reserved; both are rejected with a message naming the conflict.
`settings reset hotkeys` (or "Reset all to defaults") restores the table above.

## Adding a new action

1. Add it to `HOTKEY_ACTIONS` in `.tsf/shared/defaults.ts` (id, group, label, default combo).
2. Handle the id in `useHotkeys` in `.tsf/client/src/App.tsx`.
3. Make sure the action itself has an agent tool (`cookbooks/tools.md`); the key binding is
   already reachable through `tsf_settings`.
