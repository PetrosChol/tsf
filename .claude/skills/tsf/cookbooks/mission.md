# mission: what the factory is for

An empty factory has no purpose. The mission gives it one. It lives in the agent's prompt, which
is assembled before every request from four parts, in this order:

1. `.tsf/SYSTEM_PROMPT.md`: identity, mission, workspace, how to work.
2. Enabled **snippets** (`prompt.snippets`): short rules that can be switched on and off.
3. **Extension prompts**: one fragment per enabled harness extension (how to use its tools).
4. **Custom prompts** (`prompt.custom`): free text appended last.

See the result at any time: Settings → Prompt → "Preview assembled prompt", or
`GET /api/prompt/preview`.

## Writing SYSTEM_PROMPT.md

Keep the four headings and fill them for the one problem:

- **Identity**: who the agent is here. `{{agent_name}}` is replaced with its name.
- **Mission**: the problem in two or three sentences; what a good week looks like; what it must
  never do. Name the audience of its output.
- **Workspace**: `{{workspace}}` is the project root. Say where the code, data and logs are and
  how to run or query them. Paths and commands, not descriptions.
- **How you work**: when to act alone, when to stop for a decision, how to report (pages, tags,
  naming), how to treat `<event source="cron|pulse|job|page">` inputs.

Placeholders: `{{agent_name}}`, `{{workspace}}`, `{{list_plural}}`, `{{list_singular}}`.

Write it to the agent in the second person. State rules with their reason. Leave tool usage to
the extension prompts; repeat nothing that is already there.

## Changing it later

- Engineer: Settings → Prompt, or edit the file (the next request picks it up; no restart).
- Factory agent: `tsf_snippets` (`read_system`, `write_system`, snippet and custom-prompt actions).
  Every self-change is recorded as a `self_change` trace with before and after.
- A rule that should be easy to switch off belongs in a snippet, not in the system prompt.

## Check

Send the agent "What is your mission, and what will you do first?" Its answer should restate the
problem, name the data it will look at, and say where it will stop for you.
