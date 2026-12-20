# pages: the list on the left and the focus in the center

Every product is a list of something. In the empty factory the list holds **pages**: HTML
documents the agent writes, in nested folders. The selected one fills the center.

## Storage

`.tsf/data/pages/index.json` is the tree (id, kind, title, tag, description, parent, position,
times). Each page's HTML is `.tsf/data/pages/<id>.html`. Page data is baked into the HTML.

## Tools (factory agent)

| Tool | Use |
|---|---|
| `pages_read` | no id: the tree with ids; id: that page's HTML |
| `pages_create` | a page (`title`, `html`) or folder (`kind: "folder"`); `folder` = parent id or title; opens on screen unless `focus: false` |
| `pages_update` | new `title`, whole `html`, or exact `edits: [{find, replace}]`; move with `folder` (`""` = top), reorder with `position` |
| `pages_delete` | by id; a folder takes its contents with it |
| `components_stash` | save reusable fragments; include with `{{component:name}}` |
| `tsf_ui` | `focus` / `unfocus` switch the engineer's screen |

Engineer: click to open, `1`–`9` open the first nine pages, `` ` `` closes, row menu to rename,
move or delete. CLI: `node cli/tsf.ts pages`, `pages show <id>`, `pages rm <id>`.

## How a page renders

In an `<iframe sandbox="allow-scripts">` with a content security policy that blocks all network
access. A page can run its own inline script and style, and nothing else. The frame supplies:

- theme variables: `--bg --panel --panel2 --border --text --muted --accent --accentSoft --good --warn --bad --code`
- classes: `.card .grid .stat (.stat-label .stat-value .stat-note) .tag .btn .muted`
- `tsf.send("text")` and `data-send="text"` on any element: sends that text to the agent
- images made by `image_create`: `<img src="tsf-image://img-3">`

This is how a page becomes a small tool: a button that says `data-send="Rerun the weekly report"`
is a one-click instruction to the agent.

## Renaming the domain

If the factory's list is not "pages" (reports, tickets, experiments), set
`list.domain = { "singular": "report", "plural": "Reports" }`. The list header, empty states and
the agent's prompt follow. The tool names stay `pages_*`.

## Replacing the list entirely

When the items are not documents (rows from a database, pull requests), build a new extension
with its own service, routes, tools and list component, following `cookbooks/extensions.md` and
`cookbooks/tools.md`. Keep the three-pane shape: list left, focus center, agent right.
