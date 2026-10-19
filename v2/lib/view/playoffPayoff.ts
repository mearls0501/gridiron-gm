import { Game, GameState } from "../core/types";
import { computeRecords, recordString } from "../core/select";

/** Recorded box evidence only. Missing or inconsistent period totals tell no story. */
export function playoffGameFacts(game: Game, teamId: number): string[] {
  const box = game.boxScore;
  if (!box) return [];
  const home = game.homeId === teamId;
  const own = home ? box.quarters.home : box.quarters.away;
  const opp = home ? box.quarters.away : box.quarters.home;
  const score = home ? game.homeScore : game.awayScore;
  const against = home ? game.awayScore : game.homeScore;
  if (own.length < 4 || opp.length < 4 || own.reduce((a, b) => a + b, 0) !== score || opp.reduce((a, b) => a + b, 0) !== against) return [];
  const half = own[0] + own[1], otherHalf = opp[0] + opp[1];
  const facts = [half < otherHalf ? `Trailed ${otherHalf}–${half} at halftime.` : half > otherHalf ? `Led ${half}–${otherHalf} at halftime.` : `Tied ${half}–${otherHalf} at halftime.`];
  if (score > against && half < otherHalf) facts.push(`Outscored the opponent ${score - half}–${against - otherHalf} after halftime to win.`);
  if (own.slice(4).some((n) => n > 0) || opp.slice(4).some((n) => n > 0)) facts.push("Decided in overtime.");
  return facts;
}

export function playoffContributions(state: GameState, game: Game) {
  const lines = game.boxScore?.players.filter((p) => p.teamId === state.userTeamId) ?? [];
  const leaders = [
    [...lines].filter((p) => p.passAtt > 0).sort((a, b) => b.passYds - a.passYds)[0],
    [...lines].filter((p) => p.rushAtt > 0).sort((a, b) => b.rushYds - a.rushYds)[0],
    [...lines].filter((p) => p.rec > 0).sort((a, b) => b.recYds - a.recYds)[0],
  ];
  return leaders.flatMap((line, i) => {
    if (!line) return [];
    const player = state.players.find((p) => p.id === line.playerId);
    const text = i === 0 ? `${line.passCmp}/${line.passAtt} · ${line.passYds} passing yards · ${line.passTd} TD · ${line.passInt} INT` : i === 1 ? `${line.rushAtt} carries · ${line.rushYds} rushing yards · ${line.rushTd} TD` : `${line.rec} catches · ${line.recYds} receiving yards · ${line.recTd} TD`;
    return [{ key: i, player, playerId: line.playerId, text }];
  });
}

export function playoffRunContext(state: GameState, games: Game[]) {
  const rec = computeRecords(state, state.season).get(state.userTeamId);
  const wins = games.filter((g) => g.homeId === state.userTeamId ? g.homeScore > g.awayScore : g.awayScore > g.homeScore).length;
  const losses = games.length - wins;
  const roadWins = games.filter((g) => g.playoffRound !== "SB" && g.awayId === state.userTeamId && g.awayScore > g.homeScore).length;
  return { record: rec ? recordString(rec) : null, wins, losses, roadWins };
}
