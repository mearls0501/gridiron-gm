import { GameState, Player, Position, STARTERS } from "./types";
import { isActiveRoster } from "./select";
import { isHoldoutInactive } from "./psychology";
import { isSat } from "./inactives";
import { projectedPlayoffGames } from "./season/playoffs";

/** Whether the club still has a game to prepare for in this season. Pure. */
export function hasUpcomingUserGame(state: GameState): boolean {
  if (state.phase === "preseason") return true;
  if (state.phase === "regular") return state.games.some((g) => g.season === state.season && !g.played && !g.playoffRound && (g.homeId === state.userTeamId || g.awayId === state.userTeamId));
  if (state.phase !== "playoffs" || state.playoffs?.complete) return false;
  return projectedPlayoffGames(state).some((g) => g.homeId === state.userTeamId || g.awayId === state.userTeamId) ||
    !!state.playoffs?.seeds.some((s) => s.teamId === state.userTeamId && s.seed === 1 && state.playoffs?.round === "WC");
}

export function availabilityReason(state: GameState, p: Player): string | null {
  if (p.status === "ir") return "On IR";
  if (p.status === "ps") return "Practice squad";
  if (p.injuryWeeks > 0) return `${p.injuryDesc ?? "Injured"} · ${p.injuryWeeks}w`;
  if (isHoldoutInactive(state, p)) return "Holding out · inactive";
  if (isSat(state.teams[p.teamId ?? state.userTeamId], p.id)) return "Gameday inactive";
  return null;
}

/** Own-position projection before fallback substitutions; keeps the stored order. */
export function projectedPositionStarters(state: GameState, players: Player[], pos: Position): Set<number> {
  return new Set(players.filter((p) => isActiveRoster(p) && !availabilityReason(state, p)).slice(0, STARTERS[pos]).map((p) => p.id));
}
