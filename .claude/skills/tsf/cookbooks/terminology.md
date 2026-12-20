# terminology

| Term | Meaning here |
|---|---|
| **Tiny Software Factory (TSF)** | A small app built for one problem, where a proactive agent works around the clock in a durable environment and the engineer stays near the loop. |
| **In the loop / near the loop / out of the loop** | Prompting back and forth / responding to decision points while the agent works on its own / not expected to show up at all. TSF targets near the loop. |
| **Empty factory** | The template: fully built, no purpose yet. This repository. |
| **Running factory** | An empty factory mounted next to a codebase and specialized for one problem. |
| **Init → Configure → Specialize** | Copy the template into a project → reshape it from a plan → keep sharpening the agent's work on the problem. |
| **Liquid software** | Software designed from the start to be reshaped, by the engineer and by its own agent, as the problem becomes clearer. |
| **In-loop agent** | The coding agent you prompt directly (Claude Code with this skill). Builds and changes the factory. |
| **Factory agent** | The durable agent inside the factory server. Works on the mission. |
| **Durable agent** | An agent whose session, queue and schedule are owned by the server and survive browser closes and restarts. |
| **Proactive agent** | Durable agent + a trigger (cron, pulse, job result). It works first and waits for review. |
| **Agentic access parity** | Everything the engineer can do in the UI, the agent can do with a tool. A control without a tool is a bug. |
| **One API for all** | UI, CLI and agent tools call the same server services. |
| **Core Four** | Context, Model, Prompt, Tools: the four things that make up an agent, each with its own settings tab. |
| **Harness** | Everything around the model that turns it into an agent: tools, prompts, loop, limits. |
| **Harness extension** | One slice of capability in `.tsf/harness_engineering/<id>/`: tools plus a prompt fragment. |
| **List / Focus / Agent** | The three panes: the list of things on the left, the selected one in the center, the agent on the right. |
| **Page** | An agent-written HTML document in the list. Rendered sandboxed; can message the agent. |
| **Tier** | A model grade (S+, S, A, B, C, D) mapped to a concrete model in `models.stack`. |
| **Thinking** | The model's reasoning effort: off, low, medium, high, max. |
| **Compaction** | Summarizing older conversation to free context: in the background at the first threshold, blocking at the second. |
| **Steer / Queue** | What a message does while the agent is busy: join the current run, or wait for it to end. |
| **Inbox** | The persisted queue every input passes through: engineer, page, cron, pulse, job. |
| **Cron prompt** | A name, a schedule and a prompt, delivered to the agent when due. |
| **Pulse** | A periodic wake-up that asks an idle agent to review its mission and move something forward. |
| **Job** | Durable background work: a shell command or a budgeted agent task, with status and logs. |
| **Subagent** | A one-off agent for one task with its own tier, prompt, tools and an enforced spend and time budget. |
| **Specialization** | A subagent's system prompt. |
| **Tool summary** | One line, written by a cheap model, describing a batch of tool calls. |
| **Classifier** | A cheap model call that returns one label for a piece of text. |
| **Trace** | One measured event: a turn, tool call, summary, subagent run, cron firing, job event, pulse, compaction or self-change. |
| **Self-change** | A change the agent made to its own settings, prompt, theme, schedule or session. Always traced. |
| **Limits** | Ceilings only the engineer can change (`limits.*`): budgets, concurrency, cron floor, daily spend cap. |
| **Mock runtime** | The built-in rule-based stand-in used when no provider key exists and in tests. |
