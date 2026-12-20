// Configurable nav bar items, used by the global top bar and the agent panel bar.
import { useState } from "react";
import { TIER_FAMILY, formatCost, formatTokens } from "../../shared/defaults.ts";
import { TIERS } from "../../shared/types.ts";
import type { NavbarConfig, Tier } from "../../shared/types.ts";
import { setSetting, useStore } from "./store.ts";
import { ContextBar, Icon, useNow } from "./ui.tsx";

export function TierName({ tier, full }: { tier: Tier; full?: boolean }) {
  const stack = useStore((s) => s.factory!.settings.models.stack);
  if (full) return <span className="tier-name full">{stack[tier].model}</span>;
  return (
    <span className="tier-name">
      {TIER_FAMILY[tier].toUpperCase()} <b>{tier}</b>
    </span>
  );
}

export function StatusChip() {
  const status = useStore((s) => s.factory!.status);
  const nextPulse = useStore((s) => s.factory!.pulse.nextAt);
  const working = useStore((s) => s.factory!.settings.animations.working);
  const now = useNow(nextPulse ? 5000 : 60000);
  const busy = status.state !== "idle";
  const mins = nextPulse ? Math.max(0, Math.ceil((nextPulse - now) / 60000)) : null;
  return (
    <span className={`chip status ${busy ? "busy" : ""}`} data-testid="status-chip">
      {busy ? <span className={`dot ${working ? "spin" : "static"}`} /> : <Icon name="clock" size={12} />}
      <span>{status.label}</span>
      {!busy && mins !== null && <span className="muted">Pulse in {mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`}</span>}
    </span>
  );
}

function ModelPicker() {
  const tier = useStore((s) => s.factory!.settings.agent.tier);
  const full = useStore((s) => s.factory!.settings.models.fullNames);
  const [open, setOpen] = useState(false);
  return (
    <span className="picker" onMouseLeave={() => setOpen(false)}>
      <button className="chip" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} aria-label="Model tier">
        <span className="tier-badge"><Icon name="bot" size={12} /></span>
        <TierName tier={tier} full={full} />
        <Icon name="chevron" size={10} className="chev open" />
      </button>
      {open && (
        <div className="menu" role="listbox">
          {TIERS.map((t) => (
            <button key={t} role="option" aria-selected={t === tier} onClick={() => {
              setOpen(false);
              void setSetting("agent.tier", t);
            }}>
              <TierName tier={t} full={full} />
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

export function NavItems({ config }: { config: NavbarConfig }) {
  const counters = useStore((s) => s.factory!.counters);
  const context = useStore((s) => s.factory!.context);
  const ctx = useStore((s) => s.factory!.settings.context);
  const stat = (n: string, label: string, key: string) => (
    <span className="nav-stat" key={key}><b>{n}</b> <span className="muted">{label}</span></span>
  );
  return (
    <>
      {config.items.map((item) => {
        switch (item) {
          case "status":
            return <StatusChip key={item} />;
          case "model":
            return <ModelPicker key={item} />;
          case "toolCalls":
            return stat(String(counters.toolCalls), "tool calls", item);
          case "tokensIn":
            return stat(formatTokens(counters.tokensIn), "in", item);
          case "tokensOut":
            return stat(formatTokens(counters.tokensOut), "out", item);
          case "tokensTotal":
            return stat(formatTokens(counters.tokensIn + counters.tokensOut), "tokens", item);
          case "cost":
            return stat(formatCost(counters.cost), "spent", item);
          case "context":
            return (
              <span className={`nav-context ${config.mode}`} key={item}>
                <ContextBar used={context.used} window={context.window} background={Math.min(ctx.backgroundAt, context.window)} blocking={Math.min(ctx.blockingAt, context.window)} compact />
              </span>
            );
          default:
            return null;
        }
      })}
    </>
  );
}
