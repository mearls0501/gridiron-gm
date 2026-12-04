import { GameState, Player } from "./types";
import { isHoldoutInactive } from "./psychology";
import { isSat } from "./inactives";
import { survivors } from "./season/playoffs";

/**
 * Whether the user club still has a game to prepare for this season.
 * Pure: reads the stored schedule and bracket, never draws a round.
 */
export function hasUpcomingUserGame(state: GameState): boolean {
  const id = state.userTeamId;
  if (state.phase === "preseason") return true;
  if (state.phase === "regular") {
    return state.games.some(
      (g) => g.season === state.season && !g.played && g.playoffRound === null &&
        (g.homeId === id || g.awayId === id),
    );
  }
  const ps = state.playoffs;
  if (state.phase !== "playoffs" || !ps || ps.complete) return false;
  const stored = state.games.some(
    (g) => g.season === state.season && g.playoffRound === ps.round && !g.played &&
      (g.homeId === id || g.awayId === id),
  );
  if (stored) return true;
  // A #1 seed on its bye, or a survivor whose round has not been drawn yet
  // (older saves): still in the field, so there is a game to come.
  const conf = ps.seeds.find((s) => s.teamId === id)?.conference;
  return conf !== undefined && survivors(state, conf).includes(id);
}

/** Why a player is unavailable right now, or null. Current status only. */
export function availabilityReason(state: GameState, p: Player): string | null {
  if (p.status === "ir") return "On IR";
  if (p.status === "ps") return "Practice squad";
  if (p.injuryWeeks > 0) return `${p.injuryDesc ?? "Injured"} · ${p.injuryWeeks}w`;
  if (isHoldoutInactive(state, p)) return "Holding out · inactive";
  const team = state.teams[p.teamId ?? state.userTeamId];
  if (team && isSat(team, p.id)) return "Gameday inactive";
  return null;
}
