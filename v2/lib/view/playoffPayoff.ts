import { Game, GameState, Player } from "../core/types";
import { computeRecords, recordString } from "../core/select";

/**
 * Halftime / comeback / overtime facts from the recorded box. Missing or
 * inconsistent period totals tell no story: if either side's quarters do not
 * sum to its final score, nothing is returned.
 */
export function playoffGameFacts(game: Game, teamId: number): string[] {
  const box = game.boxScore;
  if (!box) return [];
  const home = game.homeId === teamId;
  const own = home ? box.quarters.home : box.quarters.away;
  const opp = home ? box.quarters.away : box.quarters.home;
  const score = home ? game.homeScore : game.awayScore;
  const against = home ? game.awayScore : game.homeScore;
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  if (own.length < 4 || opp.length < 4 || sum(own) !== score || sum(opp) !== against) return [];
  const half = own[0] + own[1];
  const otherHalf = opp[0] + opp[1];
  const facts = [
    half < otherHalf ? `Trailed ${otherHalf}–${half} at halftime.`
      : half > otherHalf ? `Led ${half}–${otherHalf} at halftime.`
        : `Tied ${half}–${otherHalf} at halftime.`,
  ];
  if (score > against && half < otherHalf) facts.push(`Outscored the opponent ${score - half}–${against - otherHalf} after halftime to win.`);
  if (own.slice(4).some((n) => n > 0) || opp.slice(4).some((n) => n > 0)) facts.push("Decided in overtime.");
  return facts;
}

export interface PlayoffContribution {
  key: number;
  player: Player | undefined;
  playerId: number;
  text: string;
}

/** The user club's passing, rushing and receiving leaders from this game's own box. */
export function playoffContributions(state: GameState, game: Game): PlayoffContribution[] {
  const lines = game.boxScore?.players.filter((p) => p.teamId === state.userTeamId) ?? [];
  const leaders = [
    [...lines].filter((p) => p.passAtt > 0).sort((a, b) => b.passYds - a.passYds)[0],
    [...lines].filter((p) => p.rushAtt > 0).sort((a, b) => b.rushYds - a.rushYds)[0],
    [...lines].filter((p) => p.rec > 0).sort((a, b) => b.recYds - a.recYds)[0],
  ];
  return leaders.flatMap((line, i) => {
    if (!line) return [];
    const player = state.players.find((p) => p.id === line.playerId);
    const text = i === 0
      ? `${line.passCmp}/${line.passAtt} · ${line.passYds} passing yards · ${line.passTd} TD · ${line.passInt} INT`
      : i === 1
        ? `${line.rushAtt} carries · ${line.rushYds} rushing yards · ${line.rushTd} TD`
        : `${line.rec} catches · ${line.recYds} receiving yards · ${line.recTd} TD`;
    return [{ key: i, player, playerId: line.playerId, text }];
  });
}

/** Regular-season record plus postseason W–L and road wins. The neutral-site final is never a road win. */
export function playoffRunContext(state: GameState, games: Game[]) {
  const id = state.userTeamId;
  const rec = computeRecords(state, state.season).get(id);
  const wins = games.filter((g) => (g.homeId === id ? g.homeScore > g.awayScore : g.awayScore > g.homeScore)).length;
  const losses = games.length - wins;
  const roadWins = games.filter((g) => g.playoffRound !== "SB" && g.awayId === id && g.awayScore > g.homeScore).length;
  return { record: rec ? recordString(rec) : null, wins, losses, roadWins };
}
