// Deterministic palettes from a mood and a seed.
export const MOODS = {
  calm: { hue: 200, spread: 40, sat: 35, light: 62 },
  bold: { hue: 350, spread: 140, sat: 80, light: 52 },
  earthy: { hue: 30, spread: 50, sat: 45, light: 48 },
  neon: { hue: 290, spread: 180, sat: 95, light: 58 },
  mono: { hue: 220, spread: 4, sat: 8, light: 50 },
};

function rng(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function palette(mood, seed) {
  const m = MOODS[mood] ?? MOODS.calm;
  const r = rng(`${mood}:${seed}`);
  return Array.from({ length: 5 }, (_, i) => {
    const hue = (m.hue + (r() - 0.5) * m.spread + 360) % 360;
    const light = Math.max(12, Math.min(90, m.light + (i - 2) * 11 + (r() - 0.5) * 8));
    return hslToHex(hue, m.sat, light);
  });
}
