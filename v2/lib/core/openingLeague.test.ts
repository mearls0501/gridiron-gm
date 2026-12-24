import assert from "node:assert/strict";
import { openingMaxAge } from "./openingRoster";
import { openingVeteranDeal, veteranMinimum } from "./openingLeague";
import { comingBar } from "../view/jobSecurity";
import { ownerJobView } from "./owner";
import { openingRookieTarget, createNewGame, depthList, marketApy, positionalCeiling } from "./generate";
import { newGame } from "./newGame";
import { simulatePriorSeason } from "./priorSeason";
import { preset } from "./difficulty";
import { bookError, validateAccounting } from "./accounting";
import { capHit, rosterIssues, teamCap } from "./select";
import { applyFifthYearOption, cutPlayer, fifthYearOptionPlayers, rookieLock } from "./offseason/contracts";
import { POSITIONS, ROSTER_LIMIT, STARTERS } from "./types";
import { generateSchedule } from "./schedule";
import { Rng } from "./rng";
import { clubPreview, openingLineup } from "../view/clubPlan";

// The same incoming grade should survive the club modifier in either direction.
assert.equal(openingRookieTarget(75, 1), openingRookieTarget(69, -1));
assert.equal(openingRookieTarget(72, 0), 72);
assert.equal(openingRookieTarget(78, -1), 78);
assert.equal(openingRookieTarget(47, 1), 47);

// Seed 1697034193 needs more than a single improving week swap.
for (const seed of [1697034193, 777]) {
  const state = newGame({seed, economyVersion: 2});
  assert.ok(state.settings);
  for (const balanceTravel of [true, false]) {
    state.settings.balanceTravel = balanceTravel;
    const games = generateSchedule(state, new Rng(state.rngState));
    for (const {id} of state.teams) {
      const slate = games.filter(g => g.homeId === id || g.awayId === id).sort((a,b) => a.week-b.week);
      assert.equal(new Set(slate.map(g => g.week)).size, 17);
      const opponents = slate.map(g => g.homeId === id ? g.awayId : g.homeId);
      assert.ok(opponents.every((opp,i) => opp !== opponents[i-1]));
    }
  }
}

for (const seed of [0, 42, 777, 2095580268, 2147483646]) {
  const options = {seed, economyVersion: 2 as const, userTeamId:12};
  const s = newGame(options);
  const actual = newGame({...options,settings:{difficulty:preset(2),balanceTravel:true}});
  // Market placement can sign free agents and move reserves. It must
  // preserve developing players and the generated position mix.
  const unplaced = createNewGame(options);
  const assigned = new Map(s.players.map(p=>[p.id,p]));
  for (const p of unplaced.players) {
    if (p.teamId === null || p.pos === "QB") continue;
    if (p.yearsPro < 4) assert.notEqual(assigned.get(p.id)!.teamId,null);
    if (p.pos === "K" || p.pos === "P") assert.equal(assigned.get(p.id)!.teamId,p.teamId);
  }
  for (const t of s.teams) {
    const positions = (players: typeof s.players) =>
      players.filter(p=>p.teamId===t.id).map(p=>p.pos).sort();
    assert.deepEqual(positions(s.players),positions(unplaced.players));
  }
  validateAccounting(s);
  assert.equal(comingBar(actual,12)?.bar,ownerJobView(actual,12)?.bar);
  const unsigned = s.players.filter(p=>p.pos==="QB" && !p.prospect && p.teamId===null);
  const bestFree = Math.max(...unsigned.map(p=>p.ovr));
  const slots = new Set<string>(), mixes = new Set<string>(), names = new Set<string>();
  for (const t of s.teams) {
    assert.deepEqual(clubPreview(s,t.id), clubPreview(actual,t.id));
    const roster = s.players.filter(p => p.teamId === t.id);
    assert.equal(roster.length,ROSTER_LIMIT);
    const room = roster.filter(p=>p.pos==="QB").sort((a,b)=>b.ovr-a.ovr);
    assert.ok(bestFree <= room[0].ovr && bestFree < room[1].ovr + 4);
    assert.equal(rosterIssues(s,t.id).length,0);
    assert.ok(teamCap(s,t.id,true).space >= 0);
    assert.equal(t.book?.rows.reduce((sum,row)=>sum+row.amount,0),t.deadCap);
    assert.equal(bookError(t),null);
    assert.ok(t.deadCap <= teamCap(s,t.id).cap * .16);
    const preview = clubPreview(s,t.id);
    assert.equal(preview.finalYear, roster.filter(p => p.contract?.yearsRemaining === 1).length);
    assert.ok(preview.expiring <= preview.finalYear);
    assert.equal(t.depthChart.P.length,1);
    mixes.add(POSITIONS.map(pos=>t.depthChart[pos].length).join(","));
    for (const p of roster) {
      const name = p.firstName+" "+p.lastName;
      assert.ok(!names.has(name));
      names.add(name);
      const c = p.contract!;
      assert.ok(p.age<=openingMaxAge[p.pos]);
      if (!p.yearsPro) assert.ok(p.pot > p.ovr && p.ceiling > p.ovr);
      if (p.age>=p.peakAge) assert.equal(p.pot,p.ovr);
      if (!c.rookieOrigin) {
        assert.ok(c.baseSalary.every(base=>base>=veteranMinimum(p.yearsPro)));
        if (p.age>=32 || p.ovr<65) assert.ok(c.yearsRemaining<=2);
        if (p.ovr<58) assert.equal(c.yearsRemaining,1);
        const ageAtSigning = p.age - (c.years - c.yearsRemaining);
        const individual = marketApy(p.ovr,p.pos,ageAtSigning,s.season,s.season);
        assert.ok(c.apy! <= individual * 1.25 + 1500000);
        // The signed terms must match the quote even under a different
        // club's cap situation, including any players moved to fit.
        assert.deepEqual(c,openingVeteranDeal(s,{...p,teamId:(t.id+1)%s.teams.length,contract:null}));
      }
      const used = c.years-c.yearsRemaining;
      assert.ok(used>=0 && used<=p.yearsPro);
      assert.equal(c.cashYear,s.season-used);
      assert.equal(c.yearsRemaining,c.baseSalary.length);
      assert.equal(p.draftClassSeason,s.season-p.yearsPro-1);
      if (p.yearsPro <= 3 && p.draftedRound === 1) assert.ok(p.age-p.yearsPro <= 23);
      if (p.yearsPro <= 3 && p.draftedRound) {
        assert.ok(s.players.filter(q=>q.teamId===p.teamId && q.yearsPro===p.yearsPro && q.draftedRound===p.draftedRound).length<=2);
      }
      if (p.draftedPick !== null) {
        if (p.pos === "K" || p.pos === "P") assert.ok(p.draftedPick >= (p.yearsPro ? 70 : 99));
        const key = p.draftClassSeason+"/"+p.draftedPick;
        assert.ok(!slots.has(key));
        slots.add(key);
        assert.equal(Math.ceil(p.draftedPick/32),p.draftedRound);
      }
      if (!c.rookieOrigin) assert.ok(c.apy! <= positionalCeiling(p.pos,p.age,teamCap(s,t.id).cap));
      if (c.rookieOrigin) {
        if (p.draftedRound === 1) assert.equal(c.guaranteedYears,c.yearsRemaining);
        if (p.draftedRound === 2 && !p.yearsPro && p.draftedPick! <= 48) assert.equal(c.guaranteedYears,4);
        if (c.partialGuarantee) {
          assert.ok(c.partialGuarantee > 0 && c.partialGuarantee < c.baseSalary[c.guaranteedYears]);
        }
        assert.equal(c.signedSeason,p.draftClassSeason);
        assert.equal(c.years,p.draftedRound ? 4 : 3);
        assert.equal(used,p.yearsPro);
        assert.equal(!!rookieLock(s,p),p.yearsPro<c.years-1);
      }
    }
  }
  assert.ok(mixes.size>1);
  if (seed === 2095580268) {
    // A lower current grade can still carry premium quarterback pedigree.
    const early = s.players.filter(p => p.yearsPro === 0 && p.pos === "QB" &&
      p.draftedPick != null && p.draftedPick <= 10);
    assert.ok(early.some(p => p.ovr < 75));
  }
  if (seed === 777) {
    const cle = s.teams.find(t => t.abbr === "CLE")!;
    // Previously two weak starters while RB and TE alone consumed 18%.
    const club = s.players.filter(p => p.teamId === cle.id);
    const backfield = club.filter(p => p.pos === "RB" || p.pos === "TE");
    assert.ok(backfield.reduce((n,p) => n + capHit(p.contract),0) < teamCap(s,cle.id).cap * .15);
    const weak = club.filter(p => p.ovr < 65 && !["QB","K","P"].includes(p.pos) &&
      cle.depthChart[p.pos].slice(0,STARTERS[p.pos]).includes(p.id));
    assert.ok(weak.length < 2);
    const local = newGame({...options,userTeamId:cle.id});
    const team = local.teams[cle.id];
    const lineup = openingLineup(local,team.id);
    assert.deepEqual(lineup,openingLineup(s,cle.id));
    assert.ok(lineup.rank >= 1 && lineup.rank <= local.teams.length);
    assert.ok(lineup.weakest.delta <= lineup.strongest.delta);
    assert.ok(lineup.average > 0 && lineup.average <= 99);
    const edge = () => depthList(local,team,"EDGE").map(p => p.id);
    assert.deepEqual(edge().slice(0,2),cle.depthChart.EDGE.slice(0,2));
    assert.deepEqual(local.players.filter(p=>p.teamId!==null).map(p=>[p.id,p.teamId,p.contract]),
      s.players.filter(p=>p.teamId!==null).map(p=>[p.id,p.teamId,p.contract]));
    // Pin a real tie at the starter boundary even when an affordable
    // veteran now displaces both previously tied players.
    const [a,b] = depthList(local,team,"EDGE").slice(1,3).sort((x,y)=>x.id-y.id);
    Object.assign(a,{ovr:74,age:26,yearsPro:3,pot:74,peakAge:28});
    Object.assign(b,{ovr:74,age:24,yearsPro:1,pot:82,peakAge:28});
    const order = edge();
    assert.equal(order[1],b.id);
    for (const _week of simulatePriorSeason(local)) { /* complete the isolated season */ }
    const rushers = depthList(local,team,"EDGE");
    const starter = rushers[1], backup = rushers[2];
    assert.equal(starter.ovr,backup.ovr);
    assert.ok(starter.priorSeason!.gamesStarted > backup.priorSeason!.gamesStarted);
    local.phase = "regular";
    assert.deepEqual(edge(),order);
  }
  if (seed !== 42) continue;
  const original = JSON.stringify(s);
  assert.equal([...simulatePriorSeason(s)].length,18);
  const vets = s.players.filter(p => p.teamId!==null && p.yearsPro);
  assert.ok(vets.some(p=>p.priorSeason!.passYds>0));
  assert.ok(vets.some(p=>p.priorSeason!.injuryAbsences));
  assert.ok(vets.some(p=>p.pos==="LB" && p.priorSeason!.sacks>0));
  assert.ok(vets.every(p=>p.priorSeason!.sacks<=p.priorSeason!.tackles));
  assert.ok(vets.every(p=>p.priorSeason!.games+(p.priorSeason!.injuryAbsences ?? 0)<=17));
  assert.ok(vets.every(p=>p.priorSeason!.passDef>=p.priorSeason!.ints));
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

// At takeover, high-rated depth must not substitute for vacant starting
// roles. No preset or selected team changes these football assessments.
{
  const s = newGame({seed:42,economyVersion:2});
  const id = s.userTeamId;
  const roster = s.players.filter(p => p.teamId === id);
  for (const p of roster) p.ovr = 71;
  assert.equal(clubPreview(s,id).posture,"rebuild");
  for (const p of roster) if (p.pos === "RB") p.ovr = 79;
  assert.notEqual(clubPreview(s,id).posture,"contend");
  for (const p of roster) p.ovr = 80;
  assert.equal(clubPreview(s,id).posture,"contend");
  s.teams[id].forcedRebuildUntil = s.season;
  assert.equal(clubPreview(s,id).posture,"rebuild");
}

// Both veterans originally sat in Cincinnati at 20.47% and 17.24% of
// the base cap. The second passer has an available starting job.
{
  const s = newGame({seed:1281505947, economyVersion:2});
  const pair = [319,320].map(id=>s.players.find(p=>p.id===id)!);
  assert.notEqual(pair[0].teamId,pair[1].teamId);
  for (const qb of pair) {
    assert.equal(qb.pos,"QB");
    assert.equal(s.teams[qb.teamId!].depthChart.QB[0],qb.id);
    assert.deepEqual(qb.contract,openingVeteranDeal(s,qb));
    assert.ok(qb.contract!.apy! > .17 * teamCap(s,qb.teamId!).cap);
  }
  validateAccounting(s);
}
