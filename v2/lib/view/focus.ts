import { focusBonus, recoveryShare, canFocus, NEUTRAL_SHARE, share, schemeDevelopmentMultiplier } from "../core/staff";
import { playerGrowthRate, reachableShare } from "../core/ratings";
import { playedSnaps } from "../core/season/stats";
import { headCoachDevelopment } from "../core/offseason/progression";
import type { GameState, Player, Team } from "../core/types";

export function growthBonusLabel(team: Team, count: number): string {
  return `+${Number((focusBonus(team, count) * 100).toFixed(2))}%`;
}

/** A comparison at typical development speed. Never consult hidden talent. */
export function focusGain(state: GameState, p: Player, count: number, projectedSnaps?: number): number {
  if (p.teamId !== state.userTeamId || !canFocus(p) || count < 1) return 0;
  const team = state.teams[state.userTeamId];
  const room = p.pot - p.ovr;
  const baseline = room * reachableShare(p, state.history);
  const recovered = (room - baseline) * recoveryShare(team, count);
  const broad = 1 + (share(team, "development") - NEUTRAL_SHARE) * 0.9;
  const coach = (headCoachDevelopment(team) - 50) / 220;
  const usage = Math.max(0, Math.min(1, (projectedSnaps ?? playedSnaps(p, state.season)) / 700));
  const rate = playerGrowthRate(p, p.age + 1) * (1 + coach + usage * 0.35)
    * broad * schemeDevelopmentMultiplier(state, p);
  const withFocus = Math.min(1, rate * (1 + focusBonus(team, count))) * (baseline + recovered);
  const rawLift = withFocus - Math.min(1, rate) * baseline;
  // Paired trials on 5,224 projects showed diminishing returns from
  // rounding and growth limits. Fit the estimate in solo-equivalent OVR
  // before splitting it. This curve never changes actual progression.
  const scale = 1.1;
  // Shorter windows reach the growth cap more often. Across 7,262
  // paired solo projects the mean lift was 0.512 against a 0.545 estimate.
  // Splitting the bonus reduces how much gets lost at the ceiling.
  const realization = p.earlyGrowth ? 1 - 0.06 / count : 1;
  return realization * scale * Math.tanh(0.87 * rawLift * count / scale) / count;
}

export function focusGainLabel(state: GameState, p: Player, count: number): string {
  return formatFocusGain(focusGain(state, p, count));
}

export function formatFocusGain(gain: number): string {
  return gain < 0.05 ? "Under 0.1 OVR" : `+${gain.toFixed(1)} OVR`;
}
