import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { balanceTravel, assignWeeks, buildPairings, generateSchedule } from "./schedule";
import { Rng } from "./rng";
import { GAMES_PER_TEAM, REGULAR_SEASON_WEEKS } from "./types";

const seeds = [1344531619, 12345, 54321, 98765, 42, ...Array.from({length:15},(_,i)=>i+1)];
type Scheduled = { week: number; homeId: number; awayId: number };
let schedules = 0;
for (const seed of seeds) {
  const s = newGame({ seed });
  for (const season of [2026, 2027, 2034]) {
    s.season = season;
    const rng = new Rng(s.rngState), pairings = buildPairings(s, rng), before = JSON.stringify(pairings);
    const checkpoint = rng.state;
    const assigned = assignWeeks(s, pairings, rng);
    assert.ok(assigned, `no schedule for ${seed}/${season}`);
    const replay = new Rng(checkpoint);
    assert.deepEqual(assignWeeks(s, pairings, replay), assigned);
    assert.equal(replay.state, rng.state);
    assert.equal(JSON.stringify(pairings), before, "placement must not alter the opponent inventory");
    const key = (g: {homeId:number;awayId:number}) => `${g.homeId}:${g.awayId}`;
    assert.deepEqual(assigned.map(key).sort(), pairings.map(key).sort(), "every home/away matchup is preserved");
    for (const week of [1, REGULAR_SEASON_WEEKS]) {
      const slate: Scheduled[] = assigned.filter(g=>g.week===week);
      assert.equal(slate.length, s.teams.length/2, `full boundary slate ${seed}/${season}/${week}`);
      assert.equal(new Set(slate.flatMap(g=>[g.homeId,g.awayId])).size,s.teams.length);
    }
    for (const team of s.teams) {
      const games: Scheduled[] = assigned.filter(g=>g.homeId===team.id||g.awayId===team.id);
      assert.equal(games.length,GAMES_PER_TEAM);
      const weeks = new Set(games.map(g=>g.week));
      assert.equal(weeks.size,GAMES_PER_TEAM);
      const homes = games.filter(g=>g.homeId===team.id).length;
      assert.ok(homes===8||homes===9);
      const byes=Array.from({length:REGULAR_SEASON_WEEKS},(_,i)=>i+1).filter(w=>!weeks.has(w));
      assert.equal(byes.length,1);assert.ok(byes[0]>1&&byes[0]<REGULAR_SEASON_WEEKS);
    }
    const balanced = assigned.map(g => ({ ...g }));
    balanceTravel(balanced);
    assert.deepEqual(balanced.map(key).sort(), pairings.map(key).sort());
    for (const team of s.teams) {
      const trips = balanced.filter(g => g.homeId === team.id || g.awayId === team.id)
        .sort((a,b) => a.week-b.week).map(g => g.homeId === team.id ? "H" : "A").join("");
      assert.doesNotMatch(trips, /H{5}|A{5}/, seed + "/" + season + " " + trips);
    }
    schedules++;
  }
}
const s = newGame({seed:12345});
const games = generateSchedule(s,new Rng(s.rngState));
for (const team of s.teams) {
  let previous: number | undefined;
  for (const g of games.filter(g=>g.homeId===team.id||g.awayId===team.id)) {
    assert.ok(g.conditions);
    assert.equal(g.homeId===team.id?g.conditions.homeRest:g.conditions.awayRest, previous===undefined?7:(g.week-previous)*7);
    previous=g.week;
  }
}
console.log(`SCHEDULE BOUNDARIES PASSED: ${schedules} deterministic schedules; full opening/final weeks, one interior bye, 17 games, 8/9 homes, unchanged opponent inventory and correct rest`);
