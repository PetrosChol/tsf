import { type ReactNode, useEffect, useState } from "react";
import { money, shortStatus } from "./feed";
import { inline } from "./md";
import { useStore } from "./store";
import type { Profile } from "./types";
import { ago, Pill } from "./ui";

function useLoad<T>(path: string): T | null | Error {
  const { api } = useStore();
  const [v, setV] = useState<T | null | Error>(null);
  useEffect(() => {
    api.get<T>(path).then(setV, (e: Error) => setV(e));
  }, [api, path]);
  return v;
}

function Page({ title, lead, children }: { title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <main className="glass main">
      <div className="page">
        <h1>{title}</h1>
        <p className="lead">{lead}</p>
        {children}
      </div>
    </main>
  );
}

export function History() {
  const { state, dispatch } = useStore();
  const runs = state.snap?.runs ?? [];
  return (
    <Page
      title="Run history & traces"
      lead="Every run, newest first. Open one to see its conversation, full trace, report and diff."
    >
      <table className="grid" data-testid="history">
        <thead>
          <tr>
            <th>run</th>
            <th>state</th>
            <th>repairs</th>
            <th>usage</th>
            <th>started</th>
            <th>commit</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            const s = shortStatus(r.state, r.repairAttempts);
            return (
              <tr key={r.id} className="click" onClick={() => dispatch({ type: "select", id: r.id })}>
                <td>
                  {r.title ?? r.task}
                  <div className="mono faint">{r.id}</div>
                </td>
                <td>
                  <Pill tone={s.tone}>{s.label}</Pill>
                </td>
                <td>{r.repairAttempts}</td>
                <td>
                  {money(r.usageUsd)}{" "}
                  {r.fake ? <span className="faint">simulated</span> : <span className="faint">est.</span>}
                </td>
                <td>{ago(r.createdAt)}</td>
                <td className="mono">{r.commitSha?.slice(0, 10) ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!runs.length && <p className="muted">No runs yet.</p>}
    </Page>
  );
}

interface ProfileView {
  profile: Profile;
  prompts: Record<string, { source: string; text: string }>;
  lessons: string;
}

export function ProfilePage() {
  const v = useLoad<ProfileView>("/api/profile");
  if (v instanceof Error)
    return (
      <Page title="Profile & prompts" lead={v.message}>
        {null}
      </Page>
    );
  if (!v)
    return (
      <Page title="Profile & prompts" lead="loading…">
        {null}
      </Page>
    );
  const p = v.profile;
  return (
    <Page
      title={`Profile — ${p.name} v${p.version}`}
      lead={
        <>
          The liquid part of the factory: <span className="mono">.factory/</span> in your repo. Read-only
          here. Changes arrive as proposals you accept or reject (M6), so the factory never rewrites itself
          silently.
        </>
      }
    >
      <div className="cols">
        <section className="card">
          <h4>Models per role</h4>
          {Object.entries(p.models).map(([role, m]) => (
            <div className="kv" key={role}>
              <span>{role}</span>
              <b>{m}</b>
            </div>
          ))}
        </section>
        <section className="card">
          <h4>Limits</h4>
          <div className="kv">
            <span>run budget cap (estimated)</span>
            <b>{money(p.limits.runBudgetUsd)}</b>
          </div>
          <div className="kv">
            <span>repair attempts</span>
            <b>{p.limits.repairAttempts}</b>
          </div>
          <div className="kv">
            <span>question rounds</span>
            <b>{p.limits.questionRounds}</b>
          </div>
          {Object.entries(p.limits.phases).map(([role, l]) => (
            <div className="kv" key={role}>
              <span className="faint">{role}</span>
              <span>
                {l.maxTurns} turns · {money(l.maxBudgetUsd)}
              </span>
            </div>
          ))}
        </section>
        <section className="card">
          <h4>Checks (run by the backend, never by an agent)</h4>
          {[
            ...p.setup.map((s) => ({ ...s, setup: true })),
            ...p.checks.map((c) => ({ ...c, setup: false })),
          ].map((c) => (
            <div className="kv" key={c.name}>
              <span>
                {c.setup ? "setup · " : ""}
                {c.name}
              </span>
              <span className="mono">{c.cmd}</span>
            </div>
          ))}
        </section>
      </div>
      <h3 className="sec">Role prompts</h3>
      {Object.entries(v.prompts).map(([role, pr]) => (
        <details key={role} className="card" style={{ marginBottom: 8 }}>
          <summary>
            <b>{role}</b> <span className="faint">· {pr.source}</span>
          </summary>
          <pre className="out">{pr.text}</pre>
        </details>
      ))}
      <h3 className="sec">Lessons (approved learnings)</h3>
      <pre className="out">{v.lessons || "(none yet)"}</pre>
    </Page>
  );
}

interface Guardrails {
  alwaysLocked: string[];
  secretPatterns: string[];
  roleTools: Record<string, string[]>;
  profile: {
    diffGuard: Profile["diffGuard"];
    bash: Profile["tools"]["bash"];
    sandbox: Profile["sandbox"];
  };
  sandboxMode: string;
  nativeSettings: unknown;
  gates: string[];
}

const Chips = ({ items }: { items: string[] }) => (
  <div className="chips">
    {items.length ? (
      items.map((i) => (
        <span className="chip" key={i}>
          {i}
        </span>
      ))
    ) : (
      <span className="faint">none</span>
    )}
  </div>
);

export function GuardrailsPage() {
  const g = useLoad<Guardrails>("/api/guardrails");
  if (g instanceof Error)
    return (
      <Page title="Guardrails" lead={g.message}>
        {null}
      </Page>
    );
  if (!g)
    return (
      <Page title="Guardrails" lead="loading…">
        {null}
      </Page>
    );
  return (
    <Page
      title="Guardrails 🔒"
      lead="Protected machinery, enforced in code outside your repo. Shown as enforced right now. Nothing here can be changed from the console or by an agent."
    >
      <div className="cols">
        <section className="card">
          <h4>Gates</h4>
          <ul className="ticks">
            {g.gates.map((t) => (
              <li key={t}>
                <span className="chk-ok">✓</span>
                <span>{inline(t)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h4>Tools per role</h4>
          {Object.entries(g.roleTools).map(([r, t]) => (
            <div className="kv" key={r}>
              <span>{r}</span>
              <span className="mono">{t.join(" ") || "none"}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <h4>
            Bash sandbox{" "}
            <span className={`pill ${g.sandboxMode === "off" ? "bad" : "ok"}`}>{g.sandboxMode}</span>
          </h4>
          <p className="note">writable outside the worktree</p>
          <Chips items={g.profile.sandbox.allowWrite} />
          <p className="note">network allowed</p>
          <Chips items={g.profile.sandbox.allowDomains} />
        </section>
      </div>
      <div className="cols">
        <section className="card">
          <h4>Never writable by any agent</h4>
          <Chips items={[...g.alwaysLocked, ...g.profile.diffGuard.lockedPaths]} />
        </section>
        <section className="card">
          <h4>Never readable (secrets)</h4>
          <Chips items={g.secretPatterns} />
        </section>
        <section className="card">
          <h4>Bash commands</h4>
          <p className="note">allowed</p>
          <Chips items={g.profile.bash.allow} />
          <p className="note">ask you first</p>
          <Chips items={g.profile.bash.ask} />
          <p className="note">anything else, any chaining, redirects or subshells: refused</p>
        </section>
        <section className="card">
          <h4>Diff guard (fails the run, never repaired)</h4>
          <p className="note">tests may not be deleted under</p>
          <Chips items={g.profile.diffGuard.testPaths} />
          <p className="note">may not be added</p>
          <Chips items={g.profile.diffGuard.forbiddenAddedPatterns} />
        </section>
      </div>
      <details className="card">
        <summary>Native Claude Code settings applied to every agent (flag layer)</summary>
        <pre className="out">{JSON.stringify(g.nativeSettings, null, 2)}</pre>
      </details>
    </Page>
  );
}

export function Improvements() {
  return (
    <Page
      title="Improvements"
      lead="Your feedback on runs becomes proposed changes to the profile, prompts or lessons. Each one is a diff you accept or reject."
    >
      <div className="empty">
        <h2>Nothing proposed yet</h2>
        <p>
          This arrives in M6. Until then nothing changes the factory except you editing .factory/ yourself.
        </p>
      </div>
    </Page>
  );
}
