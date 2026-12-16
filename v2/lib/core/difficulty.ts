import type { GameState } from "./types";

export const presets = ["Rookie", "Pro", "All-Pro", "Hall of Fame", "Legend"] as const;
export type Level = 0 | 1 | 2 | 3 | 4;
export type Axis = "trade" | "contract" | "market" | "scouting" | "cpu" | "owner" | "injuries" | "cap" | "fog";
export type Difficulty = Record<Axis, Level> & { commissioner: boolean };

export function preset(level: Level): Difficulty {
  return {
    trade: level, contract: level, market: level, scouting: level, cpu: level,
    owner: level, injuries: 2, cap: level < 2 ? level : 2, fog: level, commissioner: false,
  };
}

export function normalizeDifficulty(raw?: Partial<Difficulty>): Difficulty {
  const d = preset(2);
  for (const key of Object.keys(d) as (keyof Difficulty)[]) {
    if (key === "commissioner") continue;
    const n = raw?.[key];
    if (n !== undefined && Number.isInteger(n) && n >= 0 && n <= (key === "cap" ? 2 : 4)) d[key] = n;
  }
  d.commissioner = raw?.commissioner === true;
  return d;
}

export function presetName(d: Difficulty) {
  return presets.find((_, i) => {
    const p = preset(i as Level);
    return (Object.keys(p) as (keyof Difficulty)[]).every(k => k === "commissioner" || p[k] === d[k]);
  }) ?? "Custom";
}

type League = Pick<GameState, "settings" | "userTeamId">;
export function commissioner(s: League) {
  return s.settings?.difficulty?.commissioner === true;
}

// Gameplay preferences, independent of the league calibration and staff budget.
export const factors = {
  trade: [0.80, 0.93, 1.08, 1.15, 1.25],
  contract: [0.88, 0.95, 1, 1.06, 1.12],
  market: [0.86, 0.94, 1, 1.06, 1.12],
  scouting: [0.45, 0.75, 1, 1.25, 1.55],
  cpu: [1.6, 1.3, 1, 0.8, 0.6],
  owner: [0.35, 0.18, -0.08, -0.19, -0.30],
  injuries: [0, 0.5, 1, 1.25, 1.5],
  cap: [25_000_000, 12_000_000, 0],
  fog: [0, 0.6, 1, 1.4, 1.8],
} as const;

export function factor(s: League, key: Axis): number {
  // Before difficulty was introduced, franchises used the original desk.
  // Keep those contracts and market rules until the GM applies a preset.
  if (!s.settings?.difficulty && key === "trade") return 1.03;
  if (!s.settings?.difficulty && key === "owner") return 0;
  const i = s.settings?.difficulty?.[key] ?? 2;
  const row = factors[key];
  return Number.isInteger(i) ? row[i] ?? row[2] : row[2];
}

export function capCredit(s: League, id: number) {
  if (id !== s.userTeamId) return 0;
  return commissioner(s) ? 1_000_000_000 : factor(s, "cap");
}

export function veteranError(s: League, id: number) {
  return id === s.userTeamId ? (commissioner(s) ? 0 : factor(s, "fog")) : factor(s, "cpu");
}
