import type { Settings, Tier, Theme } from "./types.ts";

export const VERSION = "0.1.0";

export const DEFAULT_SUMMARY_PROMPT = `You write a status line about tool calls an agent just made, for an engineer glancing at a side panel.
Reply with a single line of 16 words or fewer, in the past tense, covering what the calls did and what came back or changed.

Rules:
- Mention concrete things when they help: file names, page titles, commands, counts.
- Any number you give has to be present in a result, copied exactly, with the meaning the result gives it.
- For tables, row sets or truncated output, state what was requested and how many rows returned; skip the row contents.
- Stick to what the calls show. Do not describe the engineer's actions or thoughts, and do not guess at reasons.
- No calendar dates. Use relative wording such as "yesterday" or "the last 30 days".
- Output only the line: no lead-in, no quotation marks, no "The agent", no separators such as | or --.`;

export const DEFAULT_PULSE_PROMPT = `Pulse: a scheduled check-in, nobody is waiting for a reply.
Review your mission, running jobs, cron results and anything left unfinished. If something useful can be moved forward within your limits, do it and note it on a page. If nothing needs doing, answer in one short line.`;

export const DEFAULT_STACK: Settings["models"]["stack"] = {
  "S+": { provider: "openrouter", model: "anthropic/claude-opus-5.5", label: "SOTA S+", context: 1_000_000, inPrice: 4, outPrice: 20 },
  S: { provider: "openrouter", model: "anthropic/claude-sonnet-5.5", label: "SOTA S", context: 1_000_000, inPrice: 2, outPrice: 10 },
  A: { provider: "openrouter", model: "minimax/minimax-m3.1-flash", label: "Workhorse A", context: 1_000_000, inPrice: 0.15, outPrice: 0.6 },
  B: { provider: "openrouter", model: "deepseek/deepseek-v4-flash", label: "Workhorse B", context: 1_000_000, inPrice: 0.091, outPrice: 0.182 },
  C: { provider: "openrouter", model: "qwen/qwen3.5-35b-a3b", label: "Lightweight C", context: 262_144, inPrice: 0.14, outPrice: 1 },
  D: { provider: "openrouter", model: "mistralai/mistral-nemo", label: "Lightweight D", context: 131_072, inPrice: 0.029, outPrice: 0.03 },
};

export const TIER_FAMILY: Record<Tier, string> = {
  "S+": "SOTA",
  S: "SOTA",
  A: "Workhorse",
  B: "Workhorse",
  C: "Lightweight",
  D: "Lightweight",
};

/** Settings tabs: id, label, nav section and default hotkey. */
export const SETTINGS_TABS = [
  { id: "agent", label: "Agent settings", section: "Essentials", key: "s" },
  { id: "context", label: "Context", section: "Core Four", key: "c" },
  { id: "model", label: "Model", section: "Core Four", key: "m" },
  { id: "prompt", label: "Prompt", section: "Core Four", key: "p" },
  { id: "tools", label: "Tools", section: "Core Four", key: "t" },
  { id: "cron", label: "Cron", section: "Advanced", key: "r" },
  { id: "jobs", label: "Jobs", section: "Advanced", key: "j" },
  { id: "subagents", label: "Subagents", section: "Advanced", key: "g" },
  { id: "preferences", label: "Preferences", section: "Advanced", key: "l" },
  { id: "toolSummary", label: "Tool Summary", section: "Advanced", key: "u" },
  { id: "pulse", label: "Pulse", section: "Advanced", key: "w" },
  { id: "traces", label: "Traces", section: "Advanced", key: "o" },
  { id: "harness", label: "Harness", section: "Advanced", key: "e" },
  { id: "theme", label: "Theme", section: "Advanced", key: "h" },
  { id: "animations", label: "Animations", section: "Advanced", key: "a" },
  { id: "navbars", label: "Nav Bars", section: "Advanced", key: "n" },
  { id: "hotkeys", label: "Hotkeys", section: "Advanced", key: "?" },
] as const;

export type SettingsTabId = (typeof SETTINGS_TABS)[number]["id"];

/** Hotkey actions: id, group, label, default combo. `mod` = Cmd on macOS, Ctrl elsewhere. */
export const HOTKEY_ACTIONS: { id: string; group: "Panels" | "Agent" | "Settings"; label: string; combo: string; fixed?: boolean }[] = [
  { id: "panel-list", group: "Panels", label: "Open or close the list", combo: "[" },
  { id: "panel-page", group: "Panels", label: "Open or close the page", combo: "\\" },
  { id: "page-unfocus", group: "Panels", label: "Unfocus: close the open page", combo: "`" },
  { id: "panel-agent", group: "Panels", label: "Open or close the agent", combo: "]" },
  { id: "page-open", group: "Panels", label: "Open page 1 to 9 in the list", combo: "1-9", fixed: true },
  { id: "agent-focus", group: "Agent", label: "Message the agent", combo: "/" },
  { id: "agent-stop", group: "Agent", label: "Stop the agent", combo: "mod+." },
  { id: "agent-busyMode", group: "Agent", label: "When busy: queue or steer", combo: "b" },
  { id: "agent-history", group: "Agent", label: "Earlier and later prompts, in the message box", combo: "up/down", fixed: true },
  { id: "settings-open", group: "Settings", label: "Settings", combo: "," },
  ...SETTINGS_TABS.map((t) => ({ id: `settings-${t.id}`, group: "Settings" as const, label: t.label, combo: t.key })),
];

export const NAVBAR_ITEMS = [
  { id: "status", label: "Agent status" },
  { id: "model", label: "Model picker" },
  { id: "toolCalls", label: "Tool calls" },
  { id: "tokensIn", label: "Input tokens" },
  { id: "tokensOut", label: "Output tokens" },
  { id: "tokensTotal", label: "Total tokens" },
  { id: "context", label: "Context bar" },
  { id: "cost", label: "Session cost" },
] as const;

export const EXTENSION_IDS = [
  "factory",
  "coding-tools",
  "pages",
  "images",
  "tsf",
  "agent-identity",
  "user-preferences",
  "subagents",
  "jobs",
  "classifier",
  "tool-summary",
] as const;

export function defaultSettings(): Settings {
  return {
    agent: { tier: "A", thinking: "high", busyMode: "steer", name: "" },
    models: {
      fullNames: false,
      stack: structuredClone(DEFAULT_STACK),
      image: { provider: "openrouter", model: "openai/gpt-image-2.5-sunburst" },
    },
    context: { backgroundAt: 200_000, blockingAt: 502_000, compaction: true, compactionTier: "B", keepRecentTokens: 20_000 },
    prompt: {
      snippets: [
        { id: "concise", name: "Short answers", text: "Keep replies short. Lead with the result; skip restating the request.", enabled: true },
        { id: "pages-first", name: "Show work on pages", text: "When an answer has structure (tables, comparisons, reports), build or update a page and give a one-line pointer in chat.", enabled: true },
        { id: "ask-before-spend", name: "Check before spending", text: "Before starting work that could cost more than a few cents or run longer than a few minutes, say what it will cost and wait for a yes.", enabled: false },
      ],
      custom: [],
    },
    tools: { disabled: [], view: "description", paramsFormat: "json" },
    harness: Object.fromEntries(EXTENSION_IDS.map((id) => [id, { enabled: true }])),
    toolSummary: { enabled: true, every: 1, lines: 2, tier: "C", thinking: "low", prompt: DEFAULT_SUMMARY_PROMPT },
    subagents: { defaults: { tier: "A", thinking: "medium", budgetUsd: 0.25, minutes: 10, maxConcurrent: 4 } },
    classifier: { tier: "D" },
    pulse: { enabled: false, minutes: 30, prompt: DEFAULT_PULSE_PROMPT },
    theme: { active: "default" },
    animations: { working: true, crownPulse: false },
    navbars: {
      global: { side: "left", mode: "small", items: ["status"] },
      agent: { side: "left", mode: "small", items: [] },
    },
    hotkeys: Object.fromEntries(HOTKEY_ACTIONS.filter((a) => !a.fixed).map((a) => [a.id, a.combo])),
    ui: { panels: { list: true, page: true, agent: true } },
    list: { domain: { singular: "page", plural: "Pages" } },
    limits: {
      maxSubagentBudgetUsd: 2,
      maxSubagentMinutes: 30,
      maxConcurrentSubagents: 8,
      maxJobBudgetUsd: 5,
      minCronMinutes: 1,
      maxDailySpendUsd: 25,
    },
  };
}

/** Theme variables every theme defines. Pages receive them too. */
export const THEME_VARS = [
  "bg", "panel", "panel2", "border", "text", "muted", "accent", "accentText", "accentSoft", "good", "warn", "bad", "code",
] as const;

export const BUILTIN_THEMES: Theme[] = [
  {
    id: "default",
    name: "Default TSF",
    builtin: true,
    vars: {
      bg: "#0b0b0d", panel: "#111114", panel2: "#17171b", border: "#26262c", text: "#ececf1", muted: "#8a8a96",
      accent: "#f0668a", accentText: "#1a0b10", accentSoft: "#3a1a26", good: "#4fd6a0", warn: "#e6b450", bad: "#ef6b6b", code: "#0e0e11",
    },
  },
  {
    id: "midnight",
    name: "Midnight",
    builtin: true,
    vars: {
      bg: "#070b16", panel: "#0c1222", panel2: "#121a2e", border: "#1f2a44", text: "#e3e9f7", muted: "#7f8cab",
      accent: "#6ea8ff", accentText: "#06101f", accentSoft: "#16284a", good: "#5fd3b0", warn: "#e3c16a", bad: "#f07a8a", code: "#0a0f1d",
    },
  },
];

// ---------- small helpers used on both sides ----------

export function getPath(obj: any, path: string): any {
  if (!path) return obj;
  let cur = obj;
  for (const key of path.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[key];
  }
  return cur;
}

export function setPath(obj: any, path: string, value: unknown): void {
  const keys = path.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (k === "__proto__" || k === "constructor" || k === "prototype") throw new Error("Invalid settings path");
    if (cur[k] == null || typeof cur[k] !== "object") cur[k] = {};
    cur = cur[k];
  }
  const last = keys[keys.length - 1];
  if (last === "__proto__" || last === "constructor" || last === "prototype") throw new Error("Invalid settings path");
  cur[last] = value;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 2)}M`;
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function formatCost(n: number): string {
  if (n === 0) return "$0";
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(4).replace(/0{1,2}$/, "")}`; // $0.15, $0.125, $0.0312
  if (n >= 0.0001) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(6)}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s - m * 60)}s`;
}

export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
