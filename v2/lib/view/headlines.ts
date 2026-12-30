import { GameState } from "../core/types";
import { divisionName } from "../core/names";
import { recordString } from "../core/select";
import { divisionStandings } from "../core/season/standings";
import { byClub } from "../core/season/stats";

interface Story { label: string; text: string; href: string }

/** Select stories from completed games only. Never draw from simulation RNG. */
export function headlines(state: GameState): Story[] {
  const stories: Story[] = [];
  const team = state.teams[state.userTeamId];
  const games = state.games.filter(g => g.season === state.season && g.played);
  const week = Math.max(0, ...games.map(g => g.week));
  const slate = games.filter(g => g.week === week);
  const abbr = (id: number) => state.teams[id].abbr;
  const history = state.history.at(-1);
  if (!slate.length && history) stories.push({
    label: `${history.season} champions`,
    text: `${state.teams[history.championId].city} ${state.teams[history.championId].name} beat ${abbr(history.runnerUpId)} for the title`,
    href: "/league#champions",
  });
  if (!slate.length) return stories;
  const mine = slate.find(g => g.homeId === team.id || g.awayId === team.id);
  const margin = (g: typeof slate[number]) => Math.abs(g.homeScore - g.awayScore);
  const closest = slate.filter(g => g !== mine).sort((a,b) => margin(a) - margin(b))[0];
  for (const g of [mine, closest]) {
    if (!g) continue;
    const rivalry = state.teams[g.homeId].division === state.teams[g.awayId].division;
    const stage = g.playoffRound === "SB" ? "Championship" : g.playoffRound || `Week ${week}`;
    const label = g === mine
      ? rivalry ? "Your division game" : "Your game"
      : rivalry ? "Division matchup" : "League scoreboard";
    stories.push({ label: `${stage} · ${label}`,
      text: `${abbr(g.awayId)} ${g.awayScore} at ${abbr(g.homeId)} ${g.homeScore}`, href: `/game/${g.id}` });
  }
  if (!slate[0].playoffRound) {
    const [a,b] = divisionStandings(state, team.division);
    if (a && b) stories.push({label: divisionName(team.division), href: "/standings",
      text: `Top two · ${abbr(a.teamId)} ${recordString(a)} and ${abbr(b.teamId)} ${recordString(b)}`});
  }
  const players = new Map(state.players.map(p => [p.id,p]));
  const lines = slate.flatMap(g => (g.boxScore?.players ?? []).map(row => ({g,row})));
  const yards = ({row}: typeof lines[number]) => row.recYds + row.rushYds;
  const best = lines.sort((a,b) => yards(b) - yards(a));
  const alum = best.find(({row}) => row.teamId !== team.id && row.recYds + row.rushYds > 0 &&
    players.get(row.playerId)?.stats.some(l => byClub(players.get(row.playerId)!, l).some(s => s.teamId === team.id && s.games > 0)));
  for (const item of [best.find(x => x !== alum), alum]) {
    if (!item || yards(item) <= 0) continue;
    const p = players.get(item.row.playerId);
    if (!p) continue;
    stories.push({label: item === alum ? `Former ${team.abbr} player` : "In the spotlight",
      text: `${p.firstName} ${p.lastName} · ${yards(item)} yards from scrimmage for ${abbr(item.row.teamId)}`,
      href: `/game/${item.g.id}`});
  }
  return stories;
}
