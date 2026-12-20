// Writes 14 days of plausible, deterministic product events to data/events.jsonl so a factory
// has something to analyse:  node scripts/seed.mjs [days]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const days = Number(process.argv[2] ?? 14);
const MOODS = ["calm", "bold", "earthy", "neon", "mono"];
const WEIGHTS = [0.34, 0.22, 0.2, 0.16, 0.08];

let state = 42;
const rand = () => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 4294967296;
};
const pick = () => {
  let r = rand();
  for (let i = 0; i < MOODS.length; i++) if ((r -= WEIGHTS[i]) <= 0) return MOODS[i];
  return MOODS[0];
};

const lines = [];
const today = new Date();
today.setHours(0, 0, 0, 0);
for (let d = days; d >= 1; d--) {
  const day = new Date(today.getTime() - d * 86_400_000);
  const weekend = day.getDay() === 0 || day.getDay() === 6;
  // Slow growth, quieter weekends, and one bad day (4 days ago) where exports broke.
  const visitors = Math.round((weekend ? 28 : 46) * (1 + (days - d) * 0.025) * (0.85 + rand() * 0.3));
  const exportsBroken = d === 4;
  for (let v = 0; v < visitors; v++) {
    const user = `u${1000 + Math.floor(rand() * 600)}`;
    const at = (offsetMin) => new Date(day.getTime() + (8 * 60 + rand() * 12 * 60 + offsetMin) * 60_000).toISOString();
    lines.push({ ts: at(0), user, type: "visit" });
    const generates = 1 + Math.floor(rand() * 5);
    let mood = pick();
    for (let g = 0; g < generates; g++) {
      if (rand() < 0.4) mood = pick();
      lines.push({ ts: at(1 + g), user, type: "generate", mood });
    }
    if (rand() < 0.31) lines.push({ ts: at(8), user, type: "save", mood });
    if (rand() < (exportsBroken ? 0.03 : 0.19)) lines.push({ ts: at(9), user, type: "export", mood, format: rand() < 0.7 ? "css" : "json" });
    if (rand() < 0.07) lines.push({ ts: at(10), user, type: "signup" });
  }
}
lines.sort((a, b) => a.ts.localeCompare(b.ts));
mkdirSync(join(root, "data"), { recursive: true });
writeFileSync(join(root, "data", "events.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
console.log(`wrote ${lines.length} events over ${days} days to data/events.jsonl`);
