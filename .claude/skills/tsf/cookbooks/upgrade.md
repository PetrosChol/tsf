# upgrade: bring template improvements into a running factory

A mounted factory is a copy. It drifts from the template on purpose (that is what configure
does), so upgrading is a merge, not an overwrite.

## Steps

1. In the target project, commit or stash so the factory's current state is recoverable.
2. Stop the factory server.
3. Compare first. From the template root:
   ```
   git diff --no-index --stat .tsf <target>/.tsf -- . ':!node_modules' ':!data' ':!client/dist'
   ```
   Sort the differences into: template moved on (take), target was specialized (keep), both changed (merge by hand).
4. For a factory with few code changes, re-run init with `--force`:
   ```
   node .claude/skills/tsf/scripts/init.mjs <target> --force
   ```
   It overwrites factory code and the skill, and keeps `settings.json`, `SYSTEM_PROMPT.md`,
   custom themes, `data/` and `.env`. **It also overwrites edits made to shipped files** (for
   example a changed `pages` extension). Extensions in their own new folders are left alone.
5. For a heavily specialized factory, port changes file by file instead.
6. In the target: `npm install`, `npm run typecheck`, `npm test`, `npm run build`, start, `status`.
7. New settings get their defaults automatically (stored settings are merged over defaults at
   start). The database schema only ever adds tables and columns.

## Rules

- Never upgrade in the other direction by copying a project's `.tsf/` over the template.
  Improvements go into the template deliberately, as a reviewed change.
- If tests fail after an upgrade, fix the merge before starting the server: the agent would
  otherwise run on half-merged tools.
