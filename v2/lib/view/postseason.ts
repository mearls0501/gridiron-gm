import { GameState, PlayoffRound } from "../core/types";
export { projectedPlayoffGames } from "../core/season/playoffs";
import { projectedPlayoffGames, roundLabel } from "../core/season/playoffs";

export function postseasonView(state: GameState) {
  const ps = state.playoffs;
  if (!ps || (state.phase !== "playoffs" && !state.phase.startsWith("offseason-"))) return null;
  const id = state.userTeamId;
  const seed = ps.seeds.find((s) => s.teamId === id)?.seed;
  const games = state.games.filter((g) => g.season === state.season && g.playoffRound && g.played && (g.homeId === id || g.awayId === id)).sort((a, b) => a.week - b.week || a.id - b.id);
  const loss = games.find((g) => (g.homeId === id ? g.homeScore < g.awayScore : g.awayScore < g.homeScore));
  const next = projectedPlayoffGames(state).find((g) => g.homeId === id || g.awayId === id);
  const status = ps.complete && ps.championId === id ? "champion" : loss ? "eliminated" : seed === undefined ? "missed" : ps.round === "WC" && seed === 1 ? "bye" : "alive";
  const opponentId = loss ? (loss.homeId === id ? loss.awayId : loss.homeId) : null;
  const opponent = opponentId === null ? null : state.teams[opponentId];
  const title = status === "champion" ? `${state.season} champions` : status === "eliminated" ? `Eliminated in the ${roundLabel(loss!.playoffRound!)}` : status === "missed" ? "Your season is complete" : status === "bye" ? "First-round bye" : `${roundLabel(ps.round)} up next`;
  const detail = loss ? `${opponent!.city} ${opponent!.name} ended your run, ${loss.homeId === id ? loss.homeScore : loss.awayScore}–${loss.homeId === id ? loss.awayScore : loss.homeScore}.` : status === "champion" ? "You won the title. Review the final, then plan how to defend it." : status === "missed" ? "You did not qualify. Your regular season is complete; review the roster and the league bracket." : status === "bye" ? "Your #1 seed rests during Wild Card weekend. Your Divisional opponent is decided by the remaining seeds." : `Your #${seed} seed is still in contention.`;
  const storyOpponent = opponent ?? (next ? state.teams[next.homeId === id ? next.awayId : next.homeId] : null);
  const user = state.teams[id];
  const coach = storyOpponent?.coaches?.hc;
  const connection = storyOpponent && coach ? state.log.find((e) => e.season <= state.season &&
    e.text === `The ${storyOpponent.city} ${storyOpponent.name} hired ${coach.name} as head coach, poaching him from the ${user.city} ${user.name}.`) : null;
  const rivalry = connection ? `${storyOpponent!.city} is coached by your former coordinator ${coach!.name}, hired away after the ${connection.season} season.` : null;
  return { status, title, detail, next, loss, seed, games, rivalry, round: ps.round as PlayoffRound };
}
