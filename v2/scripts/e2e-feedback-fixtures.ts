import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startRegularSeason } from "../lib/core/season/engine";
import { runRecap } from "../lib/core/offseason";
import { newGame } from "../lib/core/newGame";
import { makeContract } from "../lib/core/generate";
import { simulateGame } from "../lib/core/sim/game";
import { encodeSave } from "../lib/store/codec";
import { generateUserOffers } from "../lib/core/trades";
import { Rng } from "../lib/core/rng";
import { buildRoundGames, survivors } from "../lib/core/season/playoffs";
import { blankSeasonLine } from "../lib/core/season/stats";
import { GameState, PlayoffRound } from "../lib/core/types";
const dir = process.argv[2];
function save(name: string, state: GameState) { state.name = `Feedback ${name}`; writeFileSync(join(dir, name + ".json"), JSON.stringify(encodeSave(state))); }
const desk = newGame({ seed: 161026 }); startRegularSeason(desk); desk.phase = "regular"; desk.week = 9;
const p = desk.players.find((p) => p.teamId === desk.userTeamId && p.pos === "QB")!;
p.contract = makeContract(new Rng(p.id), 1000000, 3, desk.season, 0);
p.psychology = { holdout: true, teamId: desk.userTeamId, filedSeason: desk.season, filedWeek: 9 };
delete desk.teams[desk.userTeamId].coaches!.oc;
generateUserOffers(desk, new Rng(2)); save("decisions", desk);
const closed = JSON.parse(JSON.stringify(desk)) as GameState; closed.week = 13; save("closed", closed);
const annual = newGame({ seed: 161026 }); annual.phase = "offseason-recap"; annual.settings!.firingEnabled = false;
const focus = annual.players.find((p) => p.teamId === annual.userTeamId && p.pos === "QB")!;
annual.teams[annual.userTeamId].devFocus = [focus.id]; focus.injuryWeeks = 3;
focus.stats.push({ ...blankSeasonLine(annual.season, annual.userTeamId), games: 14, gamesStarted: 14, snaps: 800, passAtt: 400, passYds: 3000, passTd: 20 });
save("annual", annual);
const fired = JSON.parse(JSON.stringify(annual)) as GameState;
fired.settings!.firingEnabled = true;
runRecap(fired);
if (!fired.forcedMove || fired.forcedMove.resolved) throw new Error("Firing fixture did not produce a real owner dismissal");
save("fired", fired);

const legacy = JSON.parse(JSON.stringify(annual)) as GameState; legacy.history.push({ season: legacy.season, championId: 1, runnerUpId: 2, standings: [], awards: { mvp: null, opoy: null, dpoy: null, roy: null }, leaders: { passYds: null, rushYds: null, recYds: null, sacks: null } }); legacy.phase = "offseason-tag"; save("legacy", legacy);
const bracket = newGame({ seed: 5 }); bracket.phase = "playoffs"; bracket.week = 19;
bracket.playoffs = { round: "WC", complete: false, championId: null, seeds: ["AFC", "NFC"].flatMap((c) => bracket.teams.filter((t) => t.conference === c).slice(0, 7).map((t, i) => ({ teamId: t.id, conference: t.conference, seed: i + 1 }))) };
bracket.userTeamId = bracket.playoffs.seeds[0].teamId; save("bye", bracket);
const missed = JSON.parse(JSON.stringify(bracket)) as GameState;
missed.userTeamId = missed.teams.find((t) => !missed.playoffs!.seeds.some((s) => s.teamId === t.id))!.id;
save("missed", missed);
for (const round of ["WC", "DIV", "CONF", "SB"] as PlayoffRound[]) {
 bracket.playoffs.round = round; bracket.week = 19 + ["WC", "DIV", "CONF", "SB"].indexOf(round);
 if (round === "DIV") save("divisional", bracket);
 if (round === "SB") { bracket.userTeamId = survivors(bracket, "AFC")[0]; save("championship", bracket); }
 const games = buildRoundGames(bracket);
 for (const g of games) {
  const rng = new Rng(g.id + 777);
  let result = simulateGame(bracket, g, rng);
  while (result.homeScore === result.awayScore) result = simulateGame(bracket, g, rng);
  Object.assign(g, { played: true, homeScore: result.homeScore, awayScore: result.awayScore, boxScore: result.box });
 }
 bracket.games.push(...games);
 if (round === "CONF") {
  const lost = JSON.parse(JSON.stringify(bracket)) as GameState;
  const winner = games[0].homeScore > games[0].awayScore ? games[0].homeId : games[0].awayId;
  lost.userTeamId = games[0].homeScore > games[0].awayScore ? games[0].awayId : games[0].homeId; lost.playoffs!.round = "SB"; lost.week = 22;
  const coach = lost.teams[winner].coaches!.hc!;
  const rival = lost.teams[winner], user = lost.teams[lost.userTeamId];
  lost.log.push({ season: lost.season, week: 0, kind: "transaction", text: `The ${rival.city} ${rival.name} hired ${coach.name} as head coach, poaching him from the ${user.city} ${user.name}.` });
  save("eliminated", lost);
 }
}
bracket.playoffs.complete = true; const final = bracket.games.at(-1)!; bracket.playoffs.championId = final.homeScore > final.awayScore ? final.homeId : final.awayId; bracket.phase = "offseason-recap"; bracket.userTeamId = bracket.playoffs.championId; save("champion", bracket);
writeFileSync(join(dir, "ids.json"), JSON.stringify({ focus: focus.id, holdout: p.id }));
