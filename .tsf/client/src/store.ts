import { useSyncExternalStore } from "react";
import type { FactoryState, PageNode, SummaryLine, Theme, TranscriptMessage } from "../../shared/types.ts";
import { api, openStream } from "./api.ts";

export type Summary = SummaryLine & { afterSeq: number };

export interface AppState {
  ready: boolean;
  connected: boolean;
  factory: FactoryState | null;
  messages: TranscriptMessage[];
  summaries: Summary[];
  partial: { text: string; thinking: string };
  runningTools: { callId: string; name: string; args: any }[];
  notices: { id: number; level: string; text: string; afterSeq: number }[];
  tree: PageNode[];
  focus: string | null;
  themes: Theme[];
  settingsOpen: boolean;
  settingsTab: string;
  pulseFiredAt: number;
  /** Bumped when server-side lists change, so open settings tabs refetch. */
  versions: Record<string, number>;
  error: string;
}

let state: AppState = {
  ready: false, connected: false, factory: null, messages: [], summaries: [], partial: { text: "", thinking: "" }, runningTools: [], notices: [],
  tree: [], focus: null, themes: [], settingsOpen: false, settingsTab: "agent", pulseFiredAt: 0, versions: {}, error: "",
};

const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  for (const l of listeners) l();
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => selector(state),
  );
}

/** Refetch helper for settings tabs: changes whenever the server says that list changed. */
export function useVersion(key: string): number {
  return useStore((s) => s.versions[key] ?? 0);
}

function patchFactory(patch: Partial<FactoryState>): void {
  if (state.factory) setState({ factory: { ...state.factory, ...patch } });
}

let noticeId = 0;

export function showError(err: unknown): void {
  const text = err instanceof Error ? err.message : String(err);
  setState({ error: text });
  setTimeout(() => state.error === text && setState({ error: "" }), 6000);
}

/** Run an API action and surface any failure in the toast. */
export async function act<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    showError(err);
    return undefined;
  }
}

async function loadAll(): Promise<void> {
  const [transcript, pages, themes] = await Promise.all([api("agent.transcript"), api("pages.list"), api("themes.list")]);
  setState({
    messages: transcript.messages, summaries: transcript.summaries, partial: transcript.partial, runningTools: transcript.runningTools,
    tree: pages.tree, focus: pages.focus, themes: themes.themes, ready: true,
  });
}

function onEvent(type: string, data: any): void {
  switch (type) {
    case "hello":
      setState({ factory: data.state, focus: data.state.ui.focus });
      void loadAll().catch(showError);
      break;
    case "status":
      patchFactory({ status: data.status });
      if (data.status.state === "idle") setState({ partial: { text: "", thinking: "" }, runningTools: [] });
      break;
    case "queue":
      patchFactory({ queue: data.queue });
      break;
    case "message": {
      const m: TranscriptMessage = data.message;
      if (state.messages.some((x) => x.id === m.id)) break;
      setState({ messages: [...state.messages, m], ...(m.role === "assistant" ? { partial: { text: "", thinking: "" } } : {}) });
      patchFactory({ counters: data.counters, context: data.context });
      break;
    }
    case "delta":
      setState({ partial: { ...state.partial, [data.kind]: state.partial[data.kind as "text"] + data.text } });
      break;
    case "tool_start":
      if (!state.runningTools.some((t) => t.callId === data.callId)) setState({ runningTools: [...state.runningTools, data] });
      break;
    case "tool_end":
      setState({ runningTools: state.runningTools.filter((t) => t.callId !== data.callId) });
      patchFactory({ counters: data.counters });
      break;
    case "summary":
      if (!state.summaries.some((s) => s.id === data.summary.id)) setState({ summaries: [...state.summaries, data.summary] });
      break;
    case "session":
      setState({ messages: [], summaries: [], notices: [], partial: { text: "", thinking: "" }, runningTools: [] });
      patchFactory({ session: { id: data.id, startedAt: data.startedAt }, counters: data.counters, context: data.context });
      break;
    case "settings":
      patchFactory({ settings: data.settings });
      break;
    case "pages":
      setState({ tree: data.tree });
      bump("pages");
      break;
    case "ui":
      if (data.action === "focus") setState({ focus: data.id });
      else if (data.action === "unfocus") setState({ focus: null });
      else if (data.action === "open_settings") setState({ settingsOpen: true, settingsTab: data.tab });
      else if (data.action === "close_settings") setState({ settingsOpen: false });
      break;
    case "pulse":
      patchFactory({ pulse: { nextAt: data.nextAt } });
      if (data.firedAt) setState({ pulseFiredAt: data.firedAt });
      break;
    case "compaction":
      if (data.context) patchFactory({ context: data.context });
      else if (state.factory) patchFactory({ context: { ...state.factory.context, compacting: data.state === "started" } });
      break;
    case "identity":
      patchFactory({ identity: { name: data.name } });
      break;
    case "themes":
      setState({ themes: data.themes });
      break;
    case "notice":
      setState({ notices: [...state.notices, { id: ++noticeId, level: data.level, text: data.text, afterSeq: state.messages[state.messages.length - 1]?.seq ?? 0 }] });
      break;
    case "trace":
      bump("traces");
      break;
    default:
      // cron, job, subagent, preferences, images, components, prompt
      bump(type);
  }
}

function bump(key: string): void {
  setState({ versions: { ...state.versions, [key]: (state.versions[key] ?? 0) + 1 } });
}

export function connect(): () => void {
  return openStream(onEvent, (connected) => setState({ connected }));
}

// ---------- actions shared by components and hotkeys ----------

export const setSetting = (path: string, value: unknown) => act(() => api("settings.set", { body: { path, value } }));
export const uiAct = (body: Record<string, unknown>) => act(() => api("ui.act", { body }));
export const openSettings = (tab?: string) => setState({ settingsOpen: true, ...(tab ? { settingsTab: tab } : {}) });
export const closeSettings = () => setState({ settingsOpen: false });

export function flatPages(tree: PageNode[]): PageNode[] {
  return tree.flatMap((n) => (n.kind === "folder" ? flatPages(n.children ?? []) : [n]));
}

export function findNode(tree: PageNode[], id: string | null): PageNode | undefined {
  if (!id) return undefined;
  for (const n of tree) {
    if (n.id === id) return n;
    const inner = findNode(n.children ?? [], id);
    if (inner) return inner;
  }
  return undefined;
}
