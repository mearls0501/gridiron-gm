import { isSat } from "../core/inactives";
import { isHoldoutInactive } from "../core/psychology";
import type { GameState, Player, Team } from "../core/types";

export function depthAbsence(state: GameState, team: Team, player: Player): string | undefined {
  if (player.status === "ir") return "Injured reserve";
  if (player.status === "ps") return "Practice squad";
  if (player.injuryWeeks > 0) return "Out";
  if (isHoldoutInactive(state, player)) return "Holding out";
  if (isSat(team, player.id)) return "Inactive";
}

export function depthRoles(state: GameState, team: Team, players: Player[], slots: number) {
  const absent = players.map(p => depthAbsence(state, team, p));
  const starters = players.filter((_, i) => !absent[i]).slice(0, slots);
  return players.map((p, i) => absent[i] ?? (starters.includes(p) ? "Starter" : "Backup"));
}

/**
 * Depth-chart help and card counts. Display only.
 *
 * The starter count is a position, not one number, so the paragraph names
 * the counts in words. Card subtitles agree with that count.
 */

export function starterCountLabel(count: number): string {
  const n = Math.max(0, Math.trunc(count));
  return `${n} starter${n === 1 ? "" : "s"}`;
}

export const DEPTH_CHART_HELP =
  "This chart drives the simulation. The base lineup takes available players in order — one at quarterback, running back, tight end, center, kicker, and punter; two at offensive tackle, guard, edge, defensive tackle, linebacker, and safety; three at wide receiver and corner. Packages, fatigue and the score affect substitutions. Unavailable players keep their manual rank but are skipped for the starting lineup. If a list runs short, the best remaining healthy body at that position fills in. At quarterback, a healthy quarterback — including one called up from the practice squad — plays before anyone who does not play the position.";
