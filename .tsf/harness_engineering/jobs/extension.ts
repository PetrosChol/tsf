import { TIERS } from "../../shared/types.ts";
import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

const extension: ExtensionDef = {
  id: "jobs",
  name: "Durable jobs",
  description: "jobs_list, jobs_run, jobs_read and jobs_stop: long-running background work (shell commands or agent tasks) that outlives a chat turn and a server restart.",
  tools: (f) => [
    {
      name: "jobs_list",
      description: "Background jobs, newest first, optionally only those with one status (queued, running, done, failed, stopped, interrupted).",
      parameters: obj({ status: { type: "string", enum: ["queued", "running", "done", "failed", "stopped", "interrupted"] } }),
      returns: "object",
      execute: ({ status }) => f.jobs.list(status).slice(0, 50).map((j) => ({ id: j.id, name: j.name, kind: j.kind, status: j.status, exitCode: j.exitCode, startedAt: j.startedAt, endedAt: j.endedAt })),
    },
    {
      name: "jobs_run",
      description: "Start a background job and return at once. kind \"shell\" runs a command in the workspace and captures its output (a build, a test run, a data export, a watcher). kind \"agent\" hands a task to a budgeted background agent. Use a job rather than bash for anything that takes longer than about a minute. notify: true sends you a message when it ends; restart_on_boot: true restarts it after a server restart.",
      parameters: obj(
        {
          name: { type: "string" },
          kind: { type: "string", enum: ["shell", "agent"] },
          command: { type: "string", description: "For shell jobs." },
          task: { type: "string", description: "For agent jobs: the full brief." },
          tier: { type: "string", enum: TIERS },
          budget_usd: { type: "number", description: "Agent jobs: spend limit." },
          time_limit_seconds: { type: "number" },
          restart_on_boot: { type: "boolean" },
          notify: { type: "boolean" },
        },
        ["name", "kind"],
      ),
      returns: "{ id: string; status: string }",
      execute: (args) => {
        const j = f.jobs.run(args, "agent");
        return { id: j.id, status: j.status, kind: j.kind };
      },
    },
    {
      name: "jobs_read",
      description: "One job's status, exit code and the end of its log. tail sets how many log lines (default 80).",
      parameters: obj({ id: { type: "string" }, tail: { type: "number" } }, ["id"]),
      returns: "object",
      execute: ({ id, tail }) => f.jobs.read(id, tail ?? 80),
    },
    {
      name: "jobs_stop",
      description: "Stop a running job by id.",
      parameters: obj({ id: { type: "string" } }, ["id"]),
      returns: "object",
      execute: ({ id }) => {
        const j = f.jobs.stop(id);
        return { id: j.id, status: j.status };
      },
    },
  ],
};

export default extension;
