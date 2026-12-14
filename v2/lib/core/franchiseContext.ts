import { GameState, Player } from "./types";
import { isHoldoutInactive } from "./psychology";
import { isSat } from "./inactives";
import { survivors } from "./season/playoffs";
import { isOnBye } from "./season/engine";

export interface UserGameOutlook {
  /** The club still has a game to play this season (preseason counts). */
  alive: boolean;
  /** The club's next kickoff is this week: alive, not on a bye, not on the Wild Card bye. */
  playsThisWeek: boolean;
}

/**
 * Whether there is a game left to prepare for. Pure: reads the schedule and
 * the bracket, never builds playoff games (that allocates ids and weather draws).
 */
export function userGameOutlook(state: GameState): UserGameOutlook {
  const uid = state.userTeamId;
  if (state.phase === "preseason") return { alive: true, playsThisWeek: true };
  if (state.phase === "regular") {
    const alive = state.games.some((g) =>
      g.season === state.season && !g.played && !g.playoffRound && (g.homeId === uid || g.awayId === uid));
    return { alive, playsThisWeek: alive && !isOnBye(state, uid) };
  }
  if (state.phase === "playoffs") {
    const ps = state.playoffs;
    const seed = ps?.seeds.find((s) => s.teamId === uid);
    if (!ps || ps.complete || !seed) return { alive: false, playsThisWeek: false };
    const alive = survivors(state, seed.conference).includes(uid);
    return { alive, playsThisWeek: alive && !(ps.round === "WC" && seed.seed === 1) };
  }
  return { alive: false, playsThisWeek: false };
}

/** The club still has a game to prepare for this season. */
export function hasUpcomingUserGame(state: GameState): boolean {
  return userGameOutlook(state).alive;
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
