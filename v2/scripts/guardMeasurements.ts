import baselines from "../docs/baselines.json";
import { GameState, ScoringPlay } from "../lib/core/types";

export interface Bound { target?: number; tol?: number; min?: number; max?: number }
export function bandLimits(bound: Bound): { lo: number; hi: number } {
  if (Object.values(bound).some((v) => !Number.isFinite(v)) ||
      (bound.target === undefined) !== (bound.tol === undefined) ||
      (bound.tol !== undefined && bound.tol < 0)) throw new Error("invalid locked band");
  let lo = bound.min ?? -Infinity, hi = bound.max ?? Infinity;
  if (bound.target !== undefined && bound.tol !== undefined) {
    lo = Math.max(lo, bound.target - bound.tol); hi = Math.min(hi, bound.target + bound.tol);
  }
  if (lo > hi || (lo === -Infinity && hi === Infinity)) throw new Error("missing or inconsistent locked band");
  return { lo, hi };
}
export function lockedBand(name: string): { lo: number; hi: number } {
  const bounds: Record<string, Bound> = baselines.metrics;
  const b = bounds[name];
  if (!b) throw new Error(`missing locked baseline ${name}`);
  // Only bound fields; NFL provenance and notes are not limits.
  return bandLimits({ ...("target" in b ? { target: b.target } : {}), ...("tol" in b ? { tol: b.tol } : {}),
    ...("min" in b ? { min: b.min } : {}), ...("max" in b ? { max: b.max } : {}) });
}
export function insideBand(value: number, band: { lo: number; hi: number }): boolean {
  return Number.isFinite(value) && value >= band.lo && value <= band.hi;
}

// Fixed diagnostic expansion: preserve the original five and include every ID through 100.
// §6.8C and §6.13. Include the unmodified default seed as panel zero.
export const QB20_PANEL = Object.freeze(Array.from({ length: 60 }, (_, i) => i));
export function qb20PanelMean(samples: readonly { panel: number; yards: number }[]): number {
  if (samples.length !== QB20_PANEL.length || new Set(samples.map(s => s.panel)).size !== QB20_PANEL.length ||
      samples.some(s => !QB20_PANEL.includes(s.panel) || !Number.isSafeInteger(s.yards) || s.yards <= 0)) {
    throw new Error("QB20 requires each panel 0–59 exactly once");
  }
  return samples.reduce((sum, s) => sum + s.yards, 0) / QB20_PANEL.length;
}

export const RB_PANEL = Object.freeze(Array.from({ length: 100 }, (_, i) => i + 1));
export function rushingPanelMean(samples: readonly { panel: number; yards: number }[]): number {
  if (samples.length !== RB_PANEL.length || new Set(samples.map((s) => s.panel)).size !== RB_PANEL.length ||
      samples.some((s) => !RB_PANEL.includes(s.panel) || !Number.isFinite(s.yards) || s.yards < 0)) {
    throw new Error("RB guard requires each standard panel seed exactly once");
  }
  return samples.reduce((n, s) => n + s.yards, 0) / RB_PANEL.length;
}

/** Independent REG box evidence, captured before any playoff game. */
export function captureRushingRank5(state: GameState): number {
  const current = state.games.filter((g) => g.season === state.season);
  const regular = current.filter((g) => g.playoffRound === null);
  if (state.phase !== "playoffs" || !regular.length || regular.some((g) => !g.played || !g.boxScore) ||
      current.some((g) => g.playoffRound !== null && g.played)) throw new Error("RB panel requires complete REG boxes before playoffs");
  const yards = new Map<number, number>();
  for (const g of regular) {
    const seen = new Set<number>();
    for (const row of g.boxScore!.players) {
      if (seen.has(row.playerId) || !Number.isFinite(row.rushYds)) throw new Error("invalid or duplicate REG rushing row");
      seen.add(row.playerId);
      yards.set(row.playerId, (yards.get(row.playerId) ?? 0) + row.rushYds);
    }
  }
  const ranked = [...yards.values()].filter((v) => v > 0).sort((a, b) => b - a);
  if (ranked.length < 5) throw new Error("RB panel has fewer than five rushing observations");
  return ranked[4];
}


export const BYE_PANEL = Object.freeze([1, 2, 3, 4, 5]);
export const BYE_SEASONS_PER_PANEL = 6;
export interface ByeRecord { wins: number; games: number; ties: number }
export interface ByeSeasonSample extends ByeRecord { index: number }

/** Same REG population as conditions.ts; a tie remains a non-win. */
export function captureByeRecord(state: GameState): ByeRecord {
  const current = state.games.filter(g => g.season === state.season);
  const regular = current.filter(g => g.playoffRound === null);
  if (state.phase !== "playoffs" || !regular.length || regular.some(g => !g.played || !g.boxScore) ||
      current.some(g => g.playoffRound !== null && g.played)) throw new Error("bye panel requires complete REG boxes before playoffs");
  let wins = 0, games = 0, ties = 0;
  for (const g of regular) {
    const c = g.conditions;
    if (!c || !Number.isFinite(c.homeRest) || !Number.isFinite(c.awayRest)) throw new Error("bye panel requires recorded rest");
    const home = c.homeRest >= 13, away = c.awayRest >= 13;
    if (home === away) continue;
    games++;
    if (g.homeScore === g.awayScore) ties++;
    if (home ? g.homeScore > g.awayScore : g.awayScore > g.homeScore) wins++;
  }
  return Object.freeze({ wins, games, ties });
}

/** Arithmetic mean of five six-league rates, matching the standard gate panel. */
export function byePanelSummary(samples: readonly { panel: number; seasons: readonly ByeSeasonSample[] }[]) {
  if (samples.length !== BYE_PANEL.length || new Set(samples.map(s => s.panel)).size !== BYE_PANEL.length ||
      samples.some(s => !BYE_PANEL.includes(s.panel))) throw new Error("bye guard requires each standard panel seed exactly once");
  const rates = samples.map(s => {
    if (s.seasons.length !== BYE_SEASONS_PER_PANEL || new Set(s.seasons.map(r => r.index)).size !== BYE_SEASONS_PER_PANEL ||
        s.seasons.some(r => !Number.isInteger(r.index) || r.index < 0 || r.index >= BYE_SEASONS_PER_PANEL ||
          [r.wins, r.games, r.ties].some(n => !Number.isInteger(n) || n < 0) || r.wins + r.ties > r.games)) {
      throw new Error("bye guard requires six complete fresh-league observations per panel");
    }
    const wins = s.seasons.reduce((n, r) => n + r.wins, 0), games = s.seasons.reduce((n, r) => n + r.games, 0);
    const ties = s.seasons.reduce((n, r) => n + r.ties, 0);
    if (!games) throw new Error("bye guard requires eligible games in every panel");
    return Object.freeze({ panel: s.panel, wins, games, ties, pct: 100 * wins / games });
  });
  const wins = rates.reduce((n, r) => n + r.wins, 0), games = rates.reduce((n, r) => n + r.games, 0);
  return Object.freeze({ mean: rates.reduce((n, r) => n + r.pct, 0) / BYE_PANEL.length, rates,
    wins, games, ties: rates.reduce((n, r) => n + r.ties, 0), pooledPct: 100 * wins / games });
}


export const WR_PANEL = Object.freeze([1, 2, 3, 4, 5]);
export function receivingPanelMean(samples: readonly { panel: number; yards: number }[]): number {
  if (samples.length !== WR_PANEL.length || new Set(samples.map(s => s.panel)).size !== WR_PANEL.length ||
      samples.some(s => !WR_PANEL.includes(s.panel) || !Number.isFinite(s.yards) || s.yards < 0)) {
    throw new Error("WR10 guard requires each standard panel seed exactly once");
  }
  return samples.reduce((n, s) => n + s.yards, 0) / WR_PANEL.length;
}

/** REG receiving leaderboard across all players, matching statcheck's existing rank. */
export function captureReceivingRank10(state: GameState): number {
  const current = state.games.filter(g => g.season === state.season);
  const regular = current.filter(g => g.playoffRound === null);
  if (state.phase !== "playoffs" || !regular.length || regular.some(g => !g.played || !g.boxScore) ||
      current.some(g => g.playoffRound !== null && g.played)) throw new Error("WR10 panel requires complete REG boxes before playoffs");
  const yards = new Map<number, number>();
  for (const g of regular) {
    const seen = new Set<number>();
    for (const row of g.boxScore!.players) {
      if (seen.has(row.playerId) || !Number.isFinite(row.recYds)) throw new Error("invalid or duplicate REG receiving row");
      seen.add(row.playerId);
      yards.set(row.playerId, (yards.get(row.playerId) ?? 0) + row.recYds);
    }
  }
  const ranked = [...yards.values()].filter(v => v > 0).sort((a, b) => b - a);
  if (ranked.length < 10) throw new Error("WR10 panel has fewer than ten receiving observations");
  return ranked[9];
}


/** One field-goal try, as the engine logged it (game.ts attemptFieldGoal). */
export interface Kick { teamId: number; distance: number; made: boolean }
const FG_LINE = / (\d+) yd field goal is (GOOD|NO GOOD|BLOCKED)$/;

/**
 * Every field-goal try in a box, from its scoring-play log. The engine records
 * each try (made, missed or blocked) there with its distance, and the box's
 * `longFg` keeps only the longest make per kicker-game. Measurement only.
 */
export function fieldGoalKicks(plays: readonly ScoringPlay[]): Kick[] {
  const out: Kick[] = [];
  for (const sp of plays) {
    const m = FG_LINE.exec(sp.desc);
    if (m) out.push({ teamId: sp.teamId, distance: Number(m[1]), made: m[2] === "GOOD" });
  }
  return out;
}

/** Made-FG mean distance and make rate over a set of tries. */
export function madeFgSummary(kicks: readonly Kick[]): { att: number; made: number; meanMadeDist: number; makePct: number } {
  const made = kicks.filter((k) => k.made);
  return {
    att: kicks.length,
    made: made.length,
    meanMadeDist: made.length ? made.reduce((n, k) => n + k.distance, 0) / made.length : NaN,
    makePct: kicks.length ? (100 * made.length) / kicks.length : NaN,
  };
}
