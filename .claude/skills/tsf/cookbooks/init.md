# init: mount a new factory in a project

`/tsf init <path>` copies the empty factory from this template into a target project. The target
can be a new folder or an existing codebase, often a sibling directory (`../my-app`).

## Steps

1. Resolve `<path>` to an absolute path and tell the engineer where the factory will land.
2. Run the script from the template root:
   ```
   node .claude/skills/tsf/scripts/init.mjs <path>
   ```
   Add `--install` to also run `npm install` and build the client. It prints a JSON summary.
3. Read the summary and report: target, URL (`http://127.0.0.1:<port>`), files copied, next steps.
4. Point out that provider keys go in `<path>/.env` (`OPENROUTER_API_KEY=`). Without a key the
   factory runs on its built-in mock model.

## What the script does

- Copies `.claude/skills/tsf/` and `.tsf/` into the target. It leaves out `node_modules/`,
  `data/`, `.env`, `client/dist/` and test output, so each factory starts with no history.
- Picks a free port pair starting at 4910 (server, client dev server) so several factories can run
  side by side. The template keeps 4900.
- Generates a fresh bearer token and writes `.tsf/.env` (`TSF_PORT`, `TSF_CLIENT_PORT`, `TSF_TOKEN`).
- Writes `.env` placeholders in the target root if there is no `.env`, and adds the factory's
  ignore lines to `.gitignore`.
- Refuses when the target is the template or inside it, or when `.tsf/` already exists
  (`--force` overwrites code but keeps settings, prompt, themes, data and `.env`).

## Rules

- The template is read-only here. If `git status` in the template shows changes after init,
  something went wrong: stop and report.
- Do not start configuring in the same step. Init is quick and mechanical; `configure` is the
  long build and needs a plan (`cookbooks/configure.md`).
