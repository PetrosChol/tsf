// A rule-based stand-in for a model, used when no provider key exists and in tests.
// It is a pure function of the transcript: it finds the last user message, counts how many
// assistant steps followed it, and returns the next step (tool calls or a final text).

export interface SimpleMessage {
  role: "user" | "assistant" | "toolResult";
  text: string;
  toolName?: string;
  isError?: boolean;
}

export interface MockCall {
  name: string;
  args: Record<string, unknown>;
}

export type MockStep = { calls: MockCall[] } | { text: string };

type StepFn = (results: SimpleMessage[], history: SimpleMessage[]) => MockStep;

const LANGS = ["Python", "TypeScript", "Rust"] as const;

const CONCEPTS: Record<string, string[]> = {
  Python: ["Context managers", "Generators", "Decorators", "Dataclasses", "List comprehensions"],
  TypeScript: ["Utility types", "Discriminated unions", "Generics", "Type guards", "Mapped types"],
  Rust: ["Lifetimes", "Ownership", "Traits", "Pattern matching", "Error handling with Result"],
};

function card(title: string, lead: string, sections: [string, string][]): string {
  return `<main style="max-width:760px;margin:0 auto">
<h1>${title}</h1>
<p class="muted">${lead}</p>
${sections.map(([h, body]) => `<section class="card"><h3>${h}</h3>${body}</section>`).join("\n")}
</main>`;
}

function basicsPage(lang: string): string {
  const hello: Record<string, string> = {
    Python: 'print("hello")',
    TypeScript: 'console.log("hello");',
    Rust: 'fn main() {\n    println!("hello");\n}',
  };
  return card(`${lang} Basics`, `The essentials of ${lang}: syntax, types, collections, control flow, functions, errors and tooling.`, [
    ["1. Hello world", `<pre><code>${hello[lang]}</code></pre>`],
    ["2. Variables and types", `<p>How ${lang} names and types values.</p>`],
    ["3. Collections and control flow", `<p>Lists, maps and loops in ${lang}.</p>`],
    ["4. Functions and errors", `<p>Defining functions and handling failure in ${lang}.</p>`],
    ["5. Tooling and gotchas", `<p>The everyday tools and the classic mistakes.</p>`],
  ]);
}

/** Strip the <event …> wrapper the factory puts around non-engineer input. */
function unwrap(text: string): { source: string; label: string; body: string } {
  const m = /^<event source="([^"]*)"(?: name="([^"]*)")?>\n?([\s\S]*?)\n?<\/event>$/.exec(text.trim());
  return m ? { source: m[1], label: m[2] ?? "", body: m[3] } : { source: "engineer", label: "", body: text };
}

const NAV_WORDS: [RegExp, string][] = [
  [/agent status|\bstatus\b/, "status"],
  [/model picker|\bmodel\b/, "model"],
  [/tool calls/, "toolCalls"],
  [/\binput\b/, "tokensIn"],
  [/\boutput\b/, "tokensOut"],
  [/total tokens|\btotal\b/, "tokensTotal"],
  [/context bar|\bcontext\b/, "context"],
  [/\bcost\b/, "cost"],
];

function plan(userText: string, history: SimpleMessage[]): StepFn[] {
  const { source, label, body } = unwrap(userText);
  const t = body.toLowerCase();

  // Direct tool script: lines of `tool:<name> <json>`; optional `say:<text>` at the end.
  if (/^\s*(tool|say):/m.test(body)) {
    const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const steps: StepFn[] = [];
    let say = "";
    for (const line of lines) {
      const tm = /^tool:([a-z_]+)\s*(\{[\s\S]*\})?$/.exec(line);
      if (tm) {
        const args = tm[2] ? JSON.parse(tm[2]) : {};
        steps.push(() => ({ calls: [{ name: tm[1], args }] }));
      } else if (line.startsWith("say:")) say = line.slice(4).trim();
    }
    steps.push((results) => ({ text: say || `Done. ${results.map((r) => `${r.toolName}: ${r.isError ? "error: " : ""}${r.text.slice(0, 200)}`).join(" | ")}` }));
    return steps;
  }

  if (source === "pulse") return [() => ({ text: "Pulse check: nothing needs doing right now." })];

  if (source === "cron") {
    return [
      () => ({ calls: [{ name: "pages_read", args: {} }] }),
      (results) => {
        const outline = results[0]?.text ?? "";
        const calls: MockCall[] = [];
        for (const lang of LANGS) {
          if (!new RegExp(`\\[folder\\] ${lang} \\(id`, "i").test(outline)) continue;
          const done = (outline.match(new RegExp(`\\[page\\] ${lang}: `, "g")) ?? []).length;
          const concept = CONCEPTS[lang][done % CONCEPTS[lang].length];
          calls.push({
            name: "pages_create",
            args: {
              title: `${lang}: ${concept}`,
              folder: lang,
              tag: "concept",
              description: `One ${lang} concept explained`,
              focus: false,
              html: card(`${lang}: ${concept}`, `One concept, broken down.`, [["What it is", `<p>${concept} in ${lang}.</p>`], ["Why it matters", "<p>It removes a whole class of mistakes.</p>"], ["Common mistakes", "<p>Using it where a simpler tool would do.</p>"]]),
            },
          });
        }
        if (!calls.length) {
          // No language folders: file a dated note, inside a folder named like the cron if one exists
          // ("Daily numbers" → folder "Daily").
          const first = (label.split(" ")[0] ?? "").toLowerCase();
          const folder = first ? new RegExp(`\\[folder\\] (${first}[^(]*?) \\(id`, "i").exec(outline)?.[1] : undefined;
          const title = `${new Date().toISOString().slice(0, 10)} ${label || "Scheduled note"}`;
          calls.push({ name: "pages_create", args: { title, ...(folder ? { folder } : {}), tag: first || "cron", description: "Placeholder written by the mock model", focus: false, html: card(title, "The mock model wrote this placeholder. With a provider key the agent would do the work below.", [["Work order", `<p>${body.replace(/[<>&]/g, " ")}</p>`]]) } });
        }
        return { calls };
      },
      (results) => ({ text: `Added ${results.filter((r) => r.toolName === "pages_create" && !r.isError).length} page(s) for ${label || "the schedule"}.` }),
    ];
  }

  if (/^\s*ping\b/.test(t)) return [() => ({ text: "pong" })];

  if (/^(confirm|yes|go ahead|confirm anyway)\b/.test(t)) {
    const earlier = [...history].reverse().find((m) => m.role === "user" && /cron/i.test(m.text) && /every/i.test(m.text) && !/^(confirm|yes)/i.test(unwrap(m.text).body));
    if (earlier) return cronPlan(unwrap(earlier.text).body, true);
  }

  if (/cron/.test(t) && /every/.test(t)) return cronPlan(body, false);

  if (/python/.test(t) && /typescript/.test(t) && /rust/.test(t) && /basics|explain/.test(t)) {
    return [
      () => ({ calls: [{ name: "pages_create", args: { title: "Language Basics", kind: "folder" } }] }),
      () => ({ calls: LANGS.map((lang) => ({ name: "pages_create", args: { title: lang, kind: "folder", folder: "Language Basics" } })) }),
      () => ({
        calls: [
          ...LANGS.map((lang) => ({ name: "pages_create", args: { title: `${lang} Basics`, folder: lang, tag: "basics", description: `Syntax, types and tooling in ${lang}`, focus: false, html: basicsPage(lang) } })),
          { name: "pages_create", args: { title: "Start Here", folder: "Language Basics", tag: "overview", description: "All three languages side by side", focus: true, html: card("Start Here", "Python, TypeScript and Rust compared.", [["Typing", "<p>Python: dynamic. TypeScript: static, structural. Rust: static, inferred.</p>"], ["Memory", "<p>Python and TypeScript: garbage collected. Rust: ownership and borrowing.</p>"]]) } },
        ],
      }),
      () => ({ text: "Done. Under **Language Basics** there are three nested folders (Python, TypeScript, Rust), each with a basics page, plus a **Start Here** page that compares all three. Start Here is open on your screen now." }),
    ];
  }

  if (/list pages tools/.test(t)) {
    return [() => ({ text: "Pages tools (5): `pages_read`, `pages_create`, `pages_update`, `pages_delete`, `components_stash`. `tsf_ui` (focus/unfocus) switches your screen to a page. Pages can message me with `tsf.send(\"...\")` or a `data-send` button." })];
  }

  const steps: StepFn[] = [];
  const notes: string[] = [];
  const push = (calls: MockCall[], note: string) => {
    steps.push(() => ({ calls }));
    notes.push(note);
  };

  if (/disable all coding tools/.test(t)) push([{ name: "tsf_settings", args: { action: "set", path: "harness.coding-tools.enabled", value: false } }], "coding tools disabled");
  if (/enable all coding tools/.test(t)) push([{ name: "tsf_settings", args: { action: "set", path: "harness.coding-tools.enabled", value: true } }], "coding tools enabled");
  const think = /thinking(?: level)? to (off|low|medium|high|max)/.exec(t);
  if (think) push([{ name: "tsf_settings", args: { action: "set", path: "agent.thinking", value: think[1] } }], `thinking set to ${think[1]}`);

  const every = /tool summar(?:y|ies)[^.]*?every (\w+)(?: tool)? calls?/.exec(t);
  if (every) {
    const n = ({ one: 1, two: 2, three: 3, five: 5, ten: 10 } as Record<string, number>)[every[1]] ?? Number(every[1]);
    push([{ name: "tsf_settings", args: { action: "set", path: "toolSummary.every", value: n } }], `tool summary every ${n} calls`);
  } else if (/tool summar(?:y|ies) back to every call/.test(t)) push([{ name: "tsf_settings", args: { action: "set", path: "toolSummary.every", value: 1 } }], "tool summary on every call");
  const lines = /visible lines to (\w+)/.exec(t);
  if (lines) {
    const n = ({ one: 1, two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[lines[1]] ?? Number(lines[1]);
    push([{ name: "tsf_settings", args: { action: "set", path: "toolSummary.lines", value: n } }], `summary lines ${n}`);
  }
  if (/enable crown pulse/.test(t)) push([{ name: "tsf_settings", args: { action: "set", path: "animations.crownPulse", value: true } }], "crown pulse on");

  const themeSwitch = /switch (?:back )?to (?:the )?(.+?) theme/.exec(t);
  if (/create (?:a |an )?(?:new )?.*theme/.test(t) || /update to another dark theme/.test(t)) {
    const orange = /orange/.test(t);
    const name = orange ? "Kiln" : "Deep Slate";
    const vars = orange
      ? { bg: "#0d0a08", panel: "#14100d", panel2: "#1b1612", border: "#2e241c", text: "#efe6d8", muted: "#9a8b78", accent: "#d9823b", accentText: "#1a0f06", accentSoft: "#3a2413", code: "#110d0a" }
      : { bg: "#0a0d10", panel: "#10151a", panel2: "#161d24", border: "#243039", text: "#e4ebf0", muted: "#8496a3", accent: "#5bbfb0", accentText: "#06110f", accentSoft: "#153530", code: "#0c1115" };
    steps.push(() => ({ calls: [{ name: "tsf_themes", args: { action: "list" } }] }));
    steps.push((results) => ({ calls: [/"id":\s*"(kiln|deep-slate)"/.test(results[results.length - 1]?.text ?? "") && new RegExp(`"id":\\s*"${name.toLowerCase().replace(" ", "-")}"`).test(results[results.length - 1].text) ? { name: "tsf_themes", args: { action: "update", id: name.toLowerCase().replace(" ", "-"), vars } } : { name: "tsf_themes", args: { action: "create", name, vars } }] }));
    steps.push(() => ({ calls: [{ name: "tsf_themes", args: { action: "set", id: name } }] }));
    notes.push(`created and set the ${name} theme`);
  } else if (themeSwitch) push([{ name: "tsf_themes", args: { action: "set", id: themeSwitch[1].replace(/^default tsf$/, "default") } }], `theme set to ${themeSwitch[1]}`);

  const nav = /add (.+?) (?:to|in) the (global|agent) nav ?bar/.exec(t);
  if (nav) {
    const which = nav[2];
    const items = NAV_WORDS.filter(([re]) => re.test(nav[1])).map(([, id]) => id);
    const rest = t.slice(nav.index);
    steps.push(() => ({ calls: [{ name: "tsf_settings", args: { action: "get", path: `navbars.${which}` } }] }));
    steps.push((results) => {
      let cur: any = {};
      try {
        cur = JSON.parse(results[results.length - 1].text);
      } catch {
        /* keep defaults */
      }
      const value = {
        side: /right side/.test(rest) ? "right" : /left side/.test(rest) ? "left" : cur.side ?? "left",
        mode: /full(?:-| )width|full mode/.test(rest) ? "full" : /small mode/.test(rest) ? "small" : cur.mode ?? "small",
        items: [...new Set([...(cur.items ?? []), ...items])],
      };
      return { calls: [{ name: "tsf_settings", args: { action: "set", path: `navbars.${which}`, value } }] };
    });
    notes.push(`${which} navbar: added ${items.join(", ")}`);
  }

  const openTab = /open settings (\w+)/.exec(t);
  if (openTab) push([{ name: "tsf_ui", args: { action: "open_settings", tab: openTab[1] } }], `opened settings ${openTab[1]}`);
  if (/unselect the page|unfocus/.test(t)) push([{ name: "tsf_ui", args: { action: "unfocus" } }], "page unselected");

  if (/(pick|give yourself).*name/.test(t)) push([{ name: "agent_identity", args: { action: "set", name: "Tally" } }], "name set to Tally");

  const sub = /start (\w+) (?:lightweight )?subagents?/.exec(t);
  if (sub) {
    const budget = Number(/(\d*\.?\d+) ?(?:cent|budget)/.exec(t.replace(/(\d+) cents?/, (_, c) => `${Number(c) / 100} budget`))?.[1] ?? 0.15) || 0.15;
    const minutes = Number(/(\d+) minutes?/.exec(t)?.[1] ?? 1);
    const targets = /server/.test(t) && /client/.test(t) ? ["Server", "Client", "Skill"] : ["First", "Second", "Third"];
    const dirs: Record<string, string> = { Server: ".tsf/server", Client: ".tsf/client", Skill: ".claude/skills/tsf" };
    steps.push(() => ({
      calls: targets.map((name) => ({
        name: "subagent_run",
        args: {
          name: `${name} summarizer`,
          tier: /lightweight/.test(t) ? "C" : undefined,
          budget_usd: budget,
          time_limit_seconds: minutes * 60,
          specialization: "You read code quickly and report only what you saw.",
          task: `## Purpose\nSummarize ${dirs[name] ?? name}.\n\n## Workflow\n1. List the files.\n2. Write the summary.\n\n## Definition Of Done\nPlain text, at most 150 words.`,
          tools: ["read", "bash"],
        },
      })),
    }));
    steps.push((results) => ({ calls: results.map((r) => ({ name: "subagent_read", args: { id: /sa-\d+/.exec(r.text)?.[0] ?? "", wait: true } })) }));
    steps.push((results) => ({
      calls: [
        {
          name: "pages_create",
          args: {
            title: "TSF Architecture",
            tag: "summary",
            description: "Server, client and skill summarized by subagents",
            html: card("TSF architecture", "Each part summarized by its own subagent.", results.slice(-targets.length).map((r, i) => {
              let answer = r.text;
              try {
                answer = JSON.parse(r.text).answer ?? r.text;
              } catch {
                /* plain text result */
              }
              return [targets[i], `<p>${answer.replace(/[<>&]/g, " ").slice(0, 600)}</p>`] as [string, string];
            })),
          },
        },
      ],
    }));
    notes.push(`ran ${targets.length} subagents and built the TSF Architecture page`);
  }

  if (steps.length) {
    steps.push((results) => {
      const failed = results.filter((r) => r.isError);
      return { text: failed.length ? `Some steps failed: ${failed.map((r) => `${r.toolName}: ${r.text.slice(0, 160)}`).join("; ")}` : `Done: ${notes.join("; ")}.` };
    });
    return steps;
  }

  return [() => ({ text: `(mock runtime, no model key configured) You said: "${body.slice(0, 200)}"` })];
}

function cronPlan(body: string, confirm: boolean): StepFn[] {
  const t = body.toLowerCase();
  const m = /every (\d+ )?(minute|minutes|min|m|hour|hours|h)\b/.exec(t);
  const n = m?.[1] ? Number(m[1]) : 1;
  const schedule = `every ${n}${m && m[2].startsWith("h") ? "h" : "m"}`;
  const prompt = body.replace(/^.*?every (\d+ )?\w+,?\s*/i, "").trim() || body;
  return [
    () => ({ calls: [{ name: "tsf_cron", args: { action: "create", name: /concept/.test(t) ? "Language concepts" : "Scheduled prompt", schedule, prompt, ...(confirm ? { confirm: true } : {}) } }] }),
    (results) => {
      const r = results[results.length - 1];
      if (r?.isError) return { text: `Before I add this: ${r.text.replace(/^Error:\s*/, "")} Reply "confirm" to go ahead.` };
      return { text: `Cron added: ${schedule}. It keeps running on the server when this window is closed.` };
    },
  ];
}

/** Next step for the main factory agent. */
export function mockAgentStep(history: SimpleMessage[]): MockStep {
  let lastUser = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === "user") {
      lastUser = i;
      break;
    }
  }
  if (lastUser === -1) return { text: "(mock runtime) Nothing to answer." };
  const after = history.slice(lastUser + 1);
  const stepIndex = after.filter((m) => m.role === "assistant").length;
  const results = after.filter((m) => m.role === "toolResult");
  let steps: StepFn[];
  try {
    steps = plan(history[lastUser].text, history.slice(0, lastUser));
  } catch (err) {
    return { text: `(mock runtime) Could not read that instruction: ${(err as Error).message}` };
  }
  const fn = steps[Math.min(stepIndex, steps.length - 1)];
  const step = fn(results, history);
  // Never loop: once past the planned steps, only text is allowed.
  if (stepIndex >= steps.length && "calls" in step) return { text: "Done." };
  return step;
}

/** Next step for a subagent or agent job: one budget check, then an answer. */
export function mockWorkerStep(history: SimpleMessage[], toolNames: string[]): MockStep {
  const task = history.find((m) => m.role === "user")?.text ?? "";
  const steps = history.filter((m) => m.role === "assistant").length;
  const slow = /\[mock:slow\]/.test(task);
  const spendy = /\[mock:spend\]/.test(task);
  if (slow || spendy) {
    // Test hooks: keep working until the enforced limit stops the run.
    if (toolNames.includes("check_time")) return { calls: [{ name: slow ? "check_time" : "check_spend", args: {} }] };
  }
  if (steps === 0 && toolNames.includes("check_spend")) return { calls: [{ name: "check_spend", args: {} }] };
  const purpose = /## Purpose\s*\n([^\n]+)/.exec(task)?.[1] ?? task.split("\n")[0];
  return { text: `Purpose: ${purpose.trim()} (mock answer; no model key configured). The area holds source files, a clear entry point and tests.` };
}

/** One-shot completions. */
export function mockComplete(purpose: "summary" | "compaction" | "classifier", system: string, prompt: string): string {
  if (purpose === "summary") {
    const names = [...prompt.matchAll(/^Tool: ([a-z_]+)/gm)].map((m) => m[1]);
    const uniq = [...new Set(names)];
    return `Ran ${uniq.join(", ") || "tools"} (${names.length || 1} call${names.length === 1 ? "" : "s"}).`;
  }
  if (purpose === "compaction") return `Summary of the earlier conversation (mock): ${prompt.length} characters of history condensed.`;
  const labels = /Labels: (.+)/.exec(prompt)?.[1].split(",").map((s) => s.trim()) ?? ["yes", "no"];
  const input = (/Input:\n([\s\S]*)$/.exec(prompt)?.[1] ?? "").toLowerCase();
  const hit = labels.find((l) => input.includes(l.toLowerCase()));
  return JSON.stringify({ label: hit ?? labels[0], confidence: hit ? 0.9 : 0.5 });
}
