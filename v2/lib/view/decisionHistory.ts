import { GameState, Player } from "../core/types";

export function outcomeReports(state: GameState) {
  const rows = [...(state.developmentHistory ?? [])];
  const latest = state.developmentReview;
  if (latest && !rows.some((r) => r.season === latest.season && r.teamId === latest.teamId)) rows.push(latest);
  return rows.filter((r) => r.teamId === state.userTeamId).sort((a, b) => b.season - a.season);
}

/** Old logs remain evidence, not reconstructed user decisions or ratings. */
export function retainedClubNotes(state: GameState, season?: number) {
  const abbr = state.teams[state.userTeamId].abbr;
  const token = new RegExp(`\\b${abbr}\\b`);
  return state.log.filter((e) => (season === undefined || e.season === season) &&
    (e.kind === "transaction" || e.kind === "injury" || e.kind === "draft") && token.test(e.text));
}

export function playerDecisionNotes(state: GameState, p: Player, season: number): string[] {
  const records = (state.decisionHistory ?? []).filter((e) => e.teamId === state.userTeamId && e.season <= season && e.playerIds.includes(p.id));
  if (records.length) return records.slice(-3).map((e) => `${e.season} W${e.week}: ${e.summary}`);
  // A text-only match is safe only when the name identifies exactly one player.
  const full = `${p.firstName} ${p.lastName}`;
  if (state.players.filter((x) => `${x.firstName} ${x.lastName}` === full).length !== 1) return [];
  const escaped = full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mentioned = new RegExp(`${escaped}(?: \\(| —|,|$)`);
  return retainedClubNotes(state).filter((e) => e.season <= season && mentioned.test(e.text)).slice(-3).map((e) => `${e.season}: retained note — ${e.text}`);
}
