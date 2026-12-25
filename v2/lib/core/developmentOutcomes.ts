import { AvailabilityObservation, DevelopmentReview, DevelopmentReviewRow, Game, GameState } from "./types";
import { eligibleFocus } from "./staff";
import { capHit } from "./select";
import { isHoldoutInactive } from "./psychology";

/**
 * Annual development outcomes and kickoff availability for the user's club.
 *
 * Observation only. Nothing here takes an Rng, reads `state.rngState`, or
 * writes anything but the three observation fields on GameState
 * (`developmentReview`, `developmentHistory`, `availabilityHistory`). A save
 * replayed with and without these calls must match on every other byte.
 *
 * Rating gains are recorded next to the inputs (priority, usage, absences,
 * commitments) as evidence. They do not establish which decision caused them.
 */

/** Seasons of annual observations kept on the save. */
export const OUTCOME_HISTORY_LIMIT = 10;

/**
 * Count this call's user kickoffs once per game id. Byes and rounds after
 * elimination have no user game and add nothing. A replayed round (the same
 * game ids) is not counted twice.
 */
export function observeUserAvailability(state: GameState, games: readonly Game[]): void {
  const user = state.userTeamId;
  const ids = games
    .filter((g) => !g.played && g.season === state.season && (g.homeId === user || g.awayId === user))
    .map((g) => g.id);
  if (!ids.length) return;
  const history = state.availabilityHistory ?? [];
  let row = history.find((r) => r.season === state.season && r.teamId === user);
  const fresh = ids.filter((id) => !row?.gameIds.includes(id));
  if (!fresh.length) return;
  if (!row) {
    row = { season: state.season, teamId: user, gameIds: [], players: [] };
    history.push(row);
  }
  row.gameIds.push(...fresh);
  for (const p of state.players) {
    if (p.teamId !== user || p.prospect || p.retired || p.status === "ps") continue;
    let count = row.players.find((r) => r.playerId === p.id);
    if (!count) {
      count = { playerId: p.id, observedGames: 0, injuryGames: 0, irGames: 0, holdoutGames: 0 };
      row.players.push(count);
    }
    count.observedGames += fresh.length;
    if (p.injuryWeeks > 0) count.injuryGames += fresh.length;
    if (p.status === "ir") count.irGames += fresh.length;
    if (isHoldoutInactive(state, p)) count.holdoutGames += fresh.length;
  }
  state.availabilityHistory = history.slice(-OUTCOME_HISTORY_LIMIT);
}

/**
 * Read-only "before" snapshot of the user's roster at season close, taken just
 * before annual progression. `after` is filled by `recordDevelopmentReview`.
 */
export function snapshotDevelopmentBefore(state: GameState): DevelopmentReviewRow[] {
  const user = state.userTeamId;
  const focus = eligibleFocus(state, state.teams[user]);
  const availability = state.availabilityHistory?.find((r) => r.season === state.season && r.teamId === user);
  const postseasonLines = state.games
    .filter((g) => g.season === state.season && g.playoffRound && g.played && g.boxScore)
    .flatMap((g) => g.boxScore!.players)
    .filter((l) => l.teamId === user);
  return state.players
    .filter((p) => p.teamId === user && !p.retired && !p.prospect)
    .map((p) => {
      const l = p.stats.find((s) => s.season === state.season && s.teamId === user);
      const post = postseasonLines.filter((s) => s.playerId === p.id);
      const seen = availability?.players.find((r) => r.playerId === p.id);
      const row: DevelopmentReviewRow = {
        playerId: p.id,
        before: p.ovr,
        after: p.ovr,
        focus: focus.includes(p.id),
        injuryWeeks: p.injuryWeeks,
        capHit: capHit(p.contract),
        contractYears: p.contract?.yearsRemaining ?? 0,
        regular: { games: l?.games ?? 0, starts: l?.gamesStarted ?? 0, snaps: l?.snaps ?? 0 },
      };
      if (post.length) {
        row.postseason = {
          games: post.length,
          starts: post.filter((s) => s.started).length,
          snaps: post.reduce((n, s) => n + s.snaps, 0),
        };
      }
      if (seen) row.availability = { ...seen };
      return row;
    });
}

/** Close the snapshot with post-progression OVR and keep the last ten seasons. */
export function recordDevelopmentReview(state: GameState, rows: DevelopmentReviewRow[]): void {
  const byId = new Map(state.players.map((p) => [p.id, p]));
  for (const row of rows) row.after = byId.get(row.playerId)?.ovr ?? row.after;
  const staff = state.teams[state.userTeamId].staff;
  const review: DevelopmentReview = {
    season: state.season,
    teamId: state.userTeamId,
    ...(staff ? { budget: { ...staff } } : {}),
    players: rows,
  };
  const previous = state.developmentReview;
  const history = [...(state.developmentHistory ?? [])];
  if (previous && !history.some((r) => r.season === previous.season && r.teamId === previous.teamId)) history.push(previous);
  state.developmentReview = review;
  // Last ten seasons, latest included. A rerun of the same season replaces it.
  state.developmentHistory = [
    ...history.filter((r) => r.season !== review.season || r.teamId !== review.teamId),
    review,
  ].slice(-OUTCOME_HISTORY_LIMIT);
}

/** Every retained review for a club, newest first: latest plus history. */
export function outcomeReports(state: GameState, teamId = state.userTeamId): DevelopmentReview[] {
  const rows = [...(state.developmentHistory ?? [])];
  const latest = state.developmentReview;
  if (latest && !rows.some((r) => r.season === latest.season && r.teamId === latest.teamId)) rows.push(latest);
  return rows.filter((r) => r.teamId === teamId).sort((a, b) => b.season - a.season);
}
