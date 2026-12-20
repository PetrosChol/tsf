// Small shared building blocks: icons, toggle, segmented control, context bar, markdown.
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { formatTokens } from "../../shared/defaults.ts";

const PATHS: Record<string, string> = {
  factory: "M5 18V10l4.5 3v-3l4.5 3V7h5v11z",
  list: "M4 5h16v14H4zM9 5v14",
  page: "M4 5h16v14H4zM9 5v14M15 5v14",
  agent: "M4 5h16v14H4zM15 5v14",
  gear: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.6a7 7 0 0 0-2 1.200L5.500 5.900l-2 3.400 2 1.500a7 7 0 0 0 0 2.400l-2 1.500 2 3.400 2.300-.900a7 7 0 0 0 2 1.200l.400 2.600h4l.400-2.600a7 7 0 0 0 2-1.200l2.300.900 2-3.400-2-1.500c.070-.400.100-.800.100-1.200z",
  x: "M6 6l12 12M18 6L6 18",
  chevron: "M9 6l6 6-6 6",
  folder: "M3 7h6l2 2h10v10H3z",
  doc: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
  send: "M4 12l16-7-6 16-3-7z",
  stop: "M7 7h10v10H7z",
  plus: "M12 5v14M5 12h14",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  spark: "M12 3v6M12 15v6M3 12h6M15 12h6M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3",
  fork: "M7 4v6a4 4 0 0 0 4 4h2a4 4 0 0 1 4 4v2M17 4v4M7 20v-6",
  heart: "M12 20s-7-4.500-7-10a4 4 0 0 1 7-2.500A4 4 0 0 1 19 10c0 5.500-7 10-7 10z",
  lines: "M4 7h3M10 7h10M4 12h3M10 12h10M4 17h3M10 17h10",
  pulse: "M3 12h4l2-6 4 12 2-6h6",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  palette: "M12 3a9 9 0 1 0 0 18c1.500 0 2-1 2-2s-.500-1.500 0-2.500 2-.500 3.500-.500A3.500 3.500 0 0 0 21 12.500C21 7 17 3 12 3zM7.500 11h.010M10 7.500h.010M14.500 7.500h.010",
  wand: "M5 19L16 8M14 6l4 4M18 3v3M21 6h-3M6 4v2M7 5H5",
  bars: "M3 5h18v5H3zM3 14h18v5H3z",
  keyboard: "M3 7h18v10H3zM7 11h.010M11 11h.010M15 11h.010M8 14h8",
  brain: "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 0",
  compress: "M4 10h5V5M20 14h-5v5M9 10L4 5M15 14l5 5",
  refresh: "M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5.500 5.500 0 1 0 1 6",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z",
  bot: "M8 8h8a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM12 8V5M9.500 13.500h.010M14.500 13.500h.010",
  briefcase: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  down: "M12 5v14M6 13l6 6 6-6",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  check: "M5 12l5 5 9-10",
  up: "M12 19V5M6 11l6-6 6 6",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.500v.010",
  unselect: "M5 5h14v14H5z",
  session: "M4 5h16v12H9l-5 4zM9 11l2 2 4-4",
};

export function Icon({ name, size = 14, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className ?? ""}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" strokeDasharray={name === "unselect" ? "3 3" : undefined}>
      <path d={PATHS[name] ?? PATHS.doc} />
    </svg>
  );
}

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function Segmented<T extends string | number>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? "active" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

export function Empty({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={20} /></div>
      <div className="empty-title">{title}</div>
      {hint && <div className="muted">{hint}</div>}
    </div>
  );
}

/** Re-render on an interval, for relative times and countdowns. */
export function useNow(ms = 15000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * The context window bar. With `onChange` the two markers can be dragged or moved with the
 * arrow keys: accent = background summary starts, white = the next request waits for it.
 */
export function ContextBar({ used, window: win, background, blocking, onChange, compact }: { used: number; window: number; background: number; blocking: number; onChange?: (which: "backgroundAt" | "blockingAt", value: number) => void; compact?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ which: "backgroundAt" | "blockingAt"; value: number } | null>(null);
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / win) * 100))}%`;
  const bg = drag?.which === "backgroundAt" ? drag.value : background;
  const bl = drag?.which === "blockingAt" ? drag.value : blocking;

  const clamp = (which: "backgroundAt" | "blockingAt", v: number) => {
    const step = Math.max(1000, Math.round(win / 500 / 1000) * 1000);
    v = Math.round(v / step) * step;
    return which === "backgroundAt" ? Math.max(step, Math.min(v, bl - step)) : Math.max(bg + step, Math.min(v, win));
  };

  const start = (which: "backgroundAt" | "blockingAt") => (e: React.PointerEvent) => {
    if (!onChange || !ref.current) return;
    e.preventDefault();
    const rect = ref.current.getBoundingClientRect();
    let latest = which === "backgroundAt" ? bg : bl;
    const move = (ev: PointerEvent) => {
      latest = clamp(which, ((ev.clientX - rect.left) / rect.width) * win);
      setDrag({ which, value: latest });
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      setDrag(null);
      onChange(which, latest);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };

  const key = (which: "backgroundAt" | "blockingAt") => (e: React.KeyboardEvent) => {
    if (!onChange || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    e.stopPropagation();
    const step = (e.shiftKey ? 10 : 1) * Math.max(1000, Math.round(win / 100 / 1000) * 1000);
    onChange(which, clamp(which, (which === "backgroundAt" ? bg : bl) + (e.key === "ArrowRight" ? step : -step)));
  };

  const marker = (which: "backgroundAt" | "blockingAt", value: number, cls: string) => (
    <div className={`ctx-marker ${cls} ${onChange ? "draggable" : ""}`} style={{ left: pct(value) }} onPointerDown={start(which)} onKeyDown={key(which)} tabIndex={onChange ? 0 : -1}
      role={onChange ? "slider" : undefined} aria-label={which === "backgroundAt" ? "Background compaction threshold" : "Blocking compaction threshold"} aria-valuenow={value} aria-valuemin={0} aria-valuemax={win}>
      {!compact && <span className="ctx-label">{formatTokens(value)}</span>}
    </div>
  );

  return (
    <div className={`ctx ${compact ? "compact" : ""}`}>
      <div className="ctx-track" ref={ref}>
        <div className="ctx-hatch" style={{ left: pct(bl) }} />
        <div className="ctx-fill" style={{ width: `max(8px, ${pct(used)})` }} />
        {marker("backgroundAt", bg, "accent")}
        {marker("blockingAt", bl, "white")}
      </div>
      <div className="ctx-usage">
        <b>{formatTokens(used)}</b> <span className="muted">/ {formatTokens(win)}</span> <b>{Math.round((used / win) * 100)}%</b>
      </div>
    </div>
  );
}

// ---------- markdown (to React nodes, never raw HTML) ----------

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\((https?:\/\/[^)\s]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1]) out.push(<code key={k}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k}>{m[2].slice(2, -2)}</strong>);
    else if (m[3]) out.push(<em key={k}>{m[3].slice(1, -1)}</em>);
    else if (m[4]) out.push(<a key={k} href={m[5]} target="_blank" rel="noreferrer noopener">{m[4].slice(1, m[4].indexOf("]"))}</a>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
      i++;
      blocks.push(<pre key={k++}><code>{code.join("\n")}</code></pre>);
    } else if (/^#{1,4} /.test(line)) {
      const level = line.indexOf(" ");
      const H = (`h${Math.min(level + 2, 6)}`) as "h3";
      blocks.push(<H key={k++}>{inline(line.slice(level + 1), `h${k}`)}</H>);
      i++;
    } else if (/^\s*([-*]|\d+\.) /.test(line)) {
      const ordered = /^\s*\d+\. /.test(line);
      const items: ReactNode[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.) /.test(lines[i])) {
        items.push(<li key={items.length}>{inline(lines[i].replace(/^\s*([-*]|\d+\.) /, ""), `l${k}-${items.length}`)}</li>);
        i++;
      }
      blocks.push(ordered ? <ol key={k++}>{items}</ol> : <ul key={k++}>{items}</ul>);
    } else if (!line.trim()) {
      i++;
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !lines[i].startsWith("```") && !/^#{1,4} /.test(lines[i]) && !/^\s*([-*]|\d+\.) /.test(lines[i])) para.push(lines[i++]);
      blocks.push(<p key={k++}>{inline(para.join("\n"), `p${k}`)}</p>);
    }
  }
  return <div className="md">{blocks}</div>;
}

export const rowStyle = (cols: string): CSSProperties => ({ display: "grid", gridTemplateColumns: cols, alignItems: "center", gap: 12 });
