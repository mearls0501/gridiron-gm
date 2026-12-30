import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { applyGameStats, blankPlayerGameStat } from "./season/stats";
import { franchiseCareerRecords } from "./season/records";
import { canRetireUserNumber, clubJersey } from "./jersey";
import { decodeSave, encodeSave } from "../store/codec";
import { presentDecisionOutcomes } from "../view/ledger";
import { headlines } from "../view/headlines";
import type { Game } from "./types";

const state = newGame({ seed: 42, userTeamId: 0 });
const p = state.players.find(x => x.teamId === 0 && x.pos === "WR")!;
const year = state.season;
for (const [week,teamId,number,recYds] of [[1,0,0,80],[2,1,17,120],[3,0,0,5]]) {
  p.teamId = teamId;
  p.number = number;
  const row = { ...blankPlayerGameStat(p.id,teamId,true), recYds };
  const game = { season:year, week, playoffRound:null, boxScore:{players:[row]} } as Game;
  applyGameStats(state,game);
}
p.teamId = 1;
p.number = 17;
state.userTeamId = 1;
state.ledger = [{club:0,k:"draft",s:year,w:1,ph:0,p:[p.id],n:[1,2]}];
const loaded = decodeSave(JSON.parse(JSON.stringify(encodeSave(state))));
const player = loaded.players.find(x => x.id === p.id)!;
assert.equal(player.stats[0].recYds,205);
assert.equal(franchiseCareerRecords(loaded,0,"recYds")[0].value,85);
assert.equal(franchiseCareerRecords(loaded,1,"recYds")[0].value,120);
assert.equal(clubJersey(player,0),0);
assert.match(presentDecisionOutcomes(loaded,year)[0].outcome,/2 GP · 2 GS/);
loaded.userTeamId = 0;
delete player.worn;
assert.equal(canRetireUserNumber(loaded,p.id).ok,false);
// Two division games in one week must produce distinct headline cards.
const rivals = loaded.teams.filter(t => t.division === loaded.teams[0].division);
loaded.games = [0,2].map(i => ({
  id: i, week: 1, season: year, played: true, homeId: rivals[i].id, awayId: rivals[i+1].id,
  homeScore: 20, awayScore: 17, playoffRound: null, boxScore: null,
}));
const before = JSON.stringify(loaded);
const stories = headlines(loaded);
assert.equal(new Set(stories.map(s => s.label)).size,stories.length);
assert.equal(JSON.stringify(loaded),before);
console.log("Immersion checks passed");
