import { advanceOffseason } from "../core/offseason";
import type { GameState } from "../core/types";

/** Run the same waiver settlement and progression as Continue, in isolation.
 * Only expose the managed club's review. Never retain the simulated league. */
export function seasonProjection(state: GameState | null) {
  if (!state || state.phase !== "offseason-recap" || state.forcedMove?.retired) return null;
  const copy = structuredClone(state);
  advanceOffseason(copy);
  const review = copy.developmentReview;
  if (!review || review.teamId !== state.userTeamId || review.season !== state.season) return null;
  const retired = new Set(copy.players.filter(p => p.retiredSeason === state.season).map(p => p.id));
  const roster = new Map(state.players.map(p => [p.id, p]));
  const departures = review.players.filter(row => retired.has(row.playerId))
    .sort((a,b) => (b.regular?.starts ?? 0) - (a.regular?.starts ?? 0) || b.before - a.before)
    .map(row => ({ player: roster.get(row.playerId)!, starts: row.regular?.starts ?? 0 }));
  return { review, departures };
}

export type SeasonProjection = ReturnType<typeof seasonProjection>;
