import assert from "node:assert/strict";
import { positionalCeiling } from "./generate";
import { newGame } from "./newGame";
import { simulatePriorSeason } from "./priorSeason";
import { preset } from "./difficulty";
import { bookError, validateAccounting } from "./accounting";
import { rosterIssues, teamCap } from "./select";
import { applyFifthYearOption, cutPlayer, fifthYearOptionPlayers, rookieLock } from "./offseason/contracts";
import { POSITIONS, ROSTER_LIMIT } from "./types";
import { clubPreview } from "../view/clubPlan";

for (const seed of [0, 42, 2095580268, 2147483646]) {
  const options = {seed, economyVersion: 2 as const, userTeamId:12};
  const s = newGame(options);
  const actual = newGame({...options,settings:{difficulty:preset(2),balanceTravel:true}});
  validateAccounting(s);
  const slots = new Set<string>(), mixes = new Set<string>(), names = new Set<string>();
  for (const t of s.teams) {
    assert.deepEqual(clubPreview(s,t.id), clubPreview(actual,t.id));
    const roster = s.players.filter(p => p.teamId === t.id);
    assert.equal(roster.length,ROSTER_LIMIT);
    assert.equal(rosterIssues(s,t.id).length,0);
    assert.ok(teamCap(s,t.id,true).space >= 0);
    assert.equal(t.book?.rows[0].amount,t.deadCap);
    assert.equal(bookError(t),null);
    assert.equal(t.depthChart.P.length,1);
    mixes.add(POSITIONS.map(pos=>t.depthChart[pos].length).join(","));
    for (const p of roster) {
      const name = p.firstName+" "+p.lastName;
      assert.ok(!names.has(name));
      names.add(name);
      const c = p.contract!;
      const used = c.years-c.yearsRemaining;
      assert.ok(used>=0 && used<=p.yearsPro);
      assert.equal(c.cashYear,s.season-used);
      assert.equal(c.yearsRemaining,c.baseSalary.length);
      assert.equal(p.draftClassSeason,s.season-p.yearsPro-1);
      if (p.draftedPick !== null) {
        const key = p.draftClassSeason+"/"+p.draftedPick;
        assert.ok(!slots.has(key));
        slots.add(key);
        assert.equal(Math.ceil(p.draftedPick/32),p.draftedRound);
      }
      if (!c.rookieOrigin) assert.ok(c.apy! <= positionalCeiling(p.pos,p.age,teamCap(s,t.id).cap));
      if (c.rookieOrigin) {
        assert.equal(c.signedSeason,p.draftClassSeason);
        assert.equal(c.years,p.draftedRound ? 4 : 3);
        assert.equal(used,p.yearsPro);
        assert.equal(!!rookieLock(s,p),p.yearsPro<c.years-1);
      }
    }
  }
  assert.ok(mixes.size>1);
  if (seed !== 42) continue;
  const original = JSON.stringify(s);
  assert.equal([...simulatePriorSeason(s)].length,18);
  const vets = s.players.filter(p => p.teamId!==null && p.yearsPro);
  assert.ok(vets.some(p=>p.priorSeason!.passYds>0));
  for (const p of s.players) {
    if (p.prospect || !p.yearsPro) assert.equal(p.priorSeason,undefined);
    else {
      assert.equal(p.priorSeason?.season,s.season-1);
      assert.ok(p.priorSeason!.gamesStarted<=p.priorSeason!.games && p.priorSeason!.games<=17);
    }
    delete p.priorSeason;
  }
  assert.equal(JSON.stringify(s),original);
  const player = s.players.find(p=>p.teamId===12 && p.contract?.yearsRemaining===1)!;
  assert.ok(cutPlayer(s,player.id).ok);
  const after = teamCap(s,12,true);
  assert.ok(!cutPlayer(s,player.id).ok);
  assert.deepEqual(teamCap(s,12,true),after);
  validateAccounting(s);
  const eligible = actual.teams.flatMap(t=>fifthYearOptionPlayers(actual,t.id));
  assert.ok(eligible.length>0);
  const pick = eligible.find(p=>applyFifthYearOption(actual,p.teamId!,p.id).ok)!;
  assert.equal(pick.yearsPro,3);
  assert.equal(pick.contract!.years,5);
  assert.ok(!applyFifthYearOption(actual,pick.teamId!,pick.id).ok);
}
console.log("PASS opening rosters, contracts, journal, previews, history isolation, repeat cuts and options");
