import type { ReactNode } from "react";
import type { Tone } from "./feed";

export function Pill({ tone, live, children }: { tone: Tone; live?: boolean; children: ReactNode }) {
  return (
    <span className={`pill ${tone}${live ? " pulse" : ""}`}>
      <span className="dot" />
      {children}
    </span>
  );
}

export const hhmm = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "";

export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  if (s < 172800) return "yesterday";
  return `${Math.round(s / 86400)} d`;
}

const AV: Record<string, [string, string]> = {
  you: ["you", "You"],
  foreman: ["opus", "F"],
  builder: ["son", "B"],
  repairer: ["son", "R"],
  reviewer: ["son", "V"],
  summarizer: ["hai", "S"],
  system: ["sys", "⚙"],
};

export function Msg({
  who,
  title,
  at,
  children,
}: {
  who: string;
  title: ReactNode;
  at?: string;
  children: ReactNode;
}) {
  const [cls, letter] = AV[who] ?? ["sys", "⚙"];
  return (
    <div className="msg">
      <div className={`av ${cls}`} aria-hidden>
        {letter}
      </div>
      <div>
        <div className="who">
          <b>{title}</b>
          {at ? ` · ${hhmm(at)}` : ""}
        </div>
        {children}
      </div>
    </div>
  );
}
