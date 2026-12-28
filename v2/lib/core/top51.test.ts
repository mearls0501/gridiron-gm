/**
 * The NFL top-51 rule, CPU rookie hold in free agency, and the full count at
 * the cutdown (`docs/nfl-reference.md` §4 "Top-51 rule").
 *
 * - From free agency through camp, `teamCap` counts the 51 largest hits plus
 *   all dead money, for every club including the user's. Outside those phases,
 *   and with `fullCount`, every hit counts.
 * - Carryover capture reads the full count.
 * - CPU free agency holds back the club's own projected rookie bill: a club
 *   that signs in a wave still has room for its draft class.
 * - After the cutdown no CPU club is over the cap on the full count.
 * - In season the CPU cap cover prices the base already paid: a release
 *   that only adds dead money is not "room", so it does not churn the roster
 *   (the spiral that left clubs $15-25M over at season's end).
 *
 * Run: npx tsx lib/core/top51.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { Rng } from "./rng";
import { finalizeOffseason, openFaBidding, runFaWave, runFreeAgencyOpen, FA_ROUNDS } from "./offseason";
import { promoteFromPracticeSquad } from "./rosterStatus";
import { expireContracts, restructurePreview, applyRestructure, addVoidYearsPreview, applyVoidYears, coverCpuCapInSeason, fillCampRosters, projectedRookieBill, rookieBillsByTeam } from "./offseason/contracts";
import { kickoffSpace, capHit, captureCapCarryover, capCarryoverBank, rosterCount, rosterIssues, TOP_51, teamCap, top51Applies } from "./select";
import { screenCap } from "../view/resignStep";
import { GameState, ROSTER_LIMIT } from "./types";

function ok(label: string) { console.log("ok   ", label); }

function hits(st: GameState, teamId: number): number[] {
  return st.players
    .filter((p) => p.teamId === teamId && !p.retired && !p.prospect)
    .map((p) => capHit(p.contract))
    .sort((a, b) => b - a);
}

function sum(a: number[]): number { return a.reduce((x, y) => x + y, 0); }

// (1) The meter: top 51 plus dead money in FA, draft and camp; full count otherwise.
{
  const st = newGame({ seed: 5101 });
  st.phase = "offseason-final";
  const rng = new Rng(st.rngState);
  fillCampRosters(st, rng);
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  st.teams[cpu].deadCap = 3_000_000;
  const all = hits(st, cpu);
  assert.ok(all.length > TOP_51, `camp roster (${all.length}) is past 51`);
  const top = sum(all.slice(0, TOP_51));
  const full = sum(all);
  for (const phase of ["offseason-fa", "offseason-draft", "offseason-final"] as const) {
    st.phase = phase;
    assert.equal(top51Applies(phase), true);
    assert.equal(teamCap(st, cpu).committed, top + 3_000_000, `${phase}: 51 largest hits + dead`);
    assert.equal(teamCap(st, cpu, true).committed, full + 3_000_000, `${phase}: fullCount reads every hit`);
  }
  for (const phase of ["preseason", "regular", "playoffs", "offseason-recap", "offseason-tag"] as const) {
    st.phase = phase;
    assert.equal(top51Applies(phase), false);
    assert.equal(teamCap(st, cpu).committed, full + 3_000_000, `${phase}: full count`);
  }
  ok("teamCap counts the 51 largest hits plus dead money from FA through camp");
}

// (2) The user's club reads the same meter (header and gate), and carryover is a full count.
{
  const st = newGame({ seed: 5102 });
  st.phase = "offseason-final";
  const u = st.userTeamId;
  const bodies = st.players.filter((p) => p.teamId === null && !p.retired && !p.prospect && p.contract == null).slice(0, 30);
  for (const p of bodies) {
    p.teamId = u;
    p.contract = { years: 1, yearsRemaining: 1, baseSalary: [900_000], signingBonus: 0, bonusProrationYears: 0, signedSeason: st.season, guaranteedYears: 0 };
  }
  const all = hits(st, u);
  assert.ok(all.length > TOP_51);
  const below = sum(all.slice(TOP_51));
  assert.ok(below > 0);
  const top = teamCap(st, u);
  const full = teamCap(st, u, true);
  assert.equal(screenCap(st, u).space, top.space, "the header reads the top-51 meter in camp");
  assert.equal(top.space - full.space, below, "the hits below the 51st do not count in camp");
  // Over on the full count, legal in camp: camp does not block on the cap.
  st.teams[u].deadCap = (st.teams[u].deadCap ?? 0) + top.space - Math.round(below / 2);
  assert.ok(teamCap(st, u).space >= 0 && teamCap(st, u, true).space < 0);
  assert.ok(!rosterIssues(st, u).some((i) => i.kind === "overCap"), "legal on the camp meter");
  st.phase = "preseason";
  assert.ok(rosterIssues(st, u).some((i) => i.kind === "overCap"), "over once every contract counts");
  // Carryover banks only room the full count leaves.
  st.phase = "offseason-final";
  st.teams[u].deadCap = 0;
  const banked = captureCapCarryover(st)[u];
  assert.equal(banked, capCarryoverBank(Math.max(0, Math.round(teamCap(st, u, true).space)), teamCap(st, u).cap));
  ok("the user's camp meter is top-51; preseason and carryover are the full count");
}

// (3) CPU free agency keeps room for its own draft class.
{
  const st = newGame({ seed: 5103 });
  runFreeAgencyOpen(st);
  const bills = rookieBillsByTeam(st);
  for (const t of st.teams) {
    assert.equal(bills.get(t.id) ?? 0, projectedRookieBill(st, t.id).bill, `${t.abbr} bill`);
  }
  openFaBidding(st);
  for (let r = 1; r <= FA_ROUNDS && !st.fa!.complete; r++) {
    const out = runFaWave(st, r);
    const signed = new Set(out.signings.map((s) => s.teamId));
    for (const id of signed) {
      if (id === st.userTeamId) continue;
      const bill = bills.get(id) ?? 0;
      assert.ok(
        teamCap(st, id).space >= bill,
        `${st.teams[id].abbr} signed in wave ${r} and left ${teamCap(st, id).space} for a ${bill} rookie bill`,
      );
    }
  }
  ok("a CPU club that signs in free agency keeps room for its projected rookie bill");
}

// (4) The cutdown: every CPU club is a legal 53 on the full count.
{
  const st = newGame({ seed: 5104 });
  st.phase = "offseason-final";
  const rng = new Rng(st.rngState);
  fillCampRosters(st, rng);
  st.rngState = rng.state;
  // Squeeze a few clubs so the camp meter is legal and the full count is not.
  let squeezed = 0;
  for (const t of st.teams) {
    if (t.id === st.userTeamId || squeezed >= 4) continue;
    const full = teamCap(st, t.id, true).space;
    const camp = teamCap(st, t.id).space;
    if (camp - full < 4_000_000) continue;
    st.teams[t.id].deadCap = (st.teams[t.id].deadCap ?? 0) + Math.max(0, full) + 2_000_000;
    assert.ok(teamCap(st, t.id).space >= 0 && teamCap(st, t.id, true).space < 0);
    squeezed++;
  }
  assert.ok(squeezed > 0);
  finalizeOffseason(st);
  assert.equal(st.phase, "preseason");
  for (const t of st.teams) {
    if (t.id === st.userTeamId) continue;
    assert.ok(teamCap(st, t.id, true).space >= 0, `${t.abbr} starts the season ${teamCap(st, t.id, true).space} over`);
    assert.equal(rosterCount(st, t.id), ROSTER_LIMIT, `${t.abbr} is a legal 53`);
  }
  ok("no CPU club leaves the cutdown over the cap on the full count");
}

// (5) Playoffs: every base dollar is paid, so a release saves nothing and the
//     cover must not cut. It used to read capHit − deadMoney as room and cut
//     until its guard ran out, each cut adding dead money.
{
  const st = newGame({ seed: 5105 });
  st.phase = "playoffs";
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  st.teams[cpu].deadCap = (st.teams[cpu].deadCap ?? 0) + teamCap(st, cpu).space + 2_000_000;
  const before = teamCap(st, cpu);
  assert.ok(before.space < 0);
  const roster = st.players.filter((p) => p.teamId === cpu).length;
  coverCpuCapInSeason(st, new Rng(7));
  const after = teamCap(st, cpu);
  assert.equal(st.players.filter((p) => p.teamId === cpu).length, roster, "no release in the playoffs");
  assert.ok(after.committed <= before.committed, `the book did not grow (${before.committed} → ${after.committed})`);
  ok("the playoff cap cover does not cut for room that is already paid");
}

{
  const st = newGame({seed: 42, economyVersion: 2});
  const id = st.userTeamId;
  st.phase = "offseason-tag";
  const club = st.teams[id];
  club.deadCap += teamCap(st,id).space + 503000;
  assert.equal(teamCap(st,id).space,-503000);
  assert.ok(screenCap(st,id).space > 0);
  assert.equal(rosterIssues(st,id).some(i=>i.kind==="overCap"),false);
  assert.equal(kickoffSpace(st),screenCap(st).space);
  club.retirementDeadPending = (club.retirementDeadPending ?? 0) + screenCap(st).space + 1000000;
  assert.ok(rosterIssues(st,id).find(i=>i.kind==="overCap")?.message.includes("$1.00M"));
  st.phase="offseason-final";
  club.deadCap += teamCap(st,id,true).space + 323000;
  assert.ok(screenCap(st).space > 0);
  assert.equal(kickoffSpace(st),-323000);
}

{
  const st = newGame({seed: 5101, economyVersion: 2});
  st.phase = "offseason-final";
  const vets = st.players.filter(p => p.teamId===null && p.yearsPro>0 && !p.retired && !p.prospect);
  const before = rosterCount(st,st.userTeamId);
  fillCampRosters(st,new Rng(st.rngState));
  const left = vets.filter(p => p.teamId===null);
  assert.ok(left.length && left.length < vets.length, "veterans compete for camp slots and some remain unsigned");
  assert.ok(new Set(left.map(p=>p.pos)).size > 1);
  assert.equal(rosterCount(st,st.userTeamId),before);
  for (const t of st.teams) if (t.id!==st.userTeamId) {
    const count = rosterCount(st,t.id);
    assert.ok(count>=53 && count<=90);
  }
}

// Current economy. The 52nd base is partly exempt, its bonuses are never exempt.
{
  const id = 12;
  const st = newGame({seed:777,userTeamId:id,economyVersion:2});
  st.phase = "offseason-final";
  const club = st.players.filter(p=>p.teamId===id && !p.retired && !p.prospect);
  assert.equal(club.length,53);
  for (const [i,p] of club.entries()) {
    p.yearsPro = 4;
    const base = i<50 ? 3000000 : i===50 ? 2200000 : i===51 ? 1800000 : 1100000;
    p.contract = {years:3,yearsRemaining:3,baseSalary:[base,base,base],signingBonus:i===52 ? 200000 : 0,
      bonusProrationYears:2,signedSeason:st.season,guaranteedYears:0,apy:base};
  }
  const below = club[52];
  below.yearsPro=0;
  below.draftedRound=null;
  const discount = () => teamCap(st,id,true).committed-teamCap(st,id).committed;
  assert.equal(discount(),1800000+795000);
  below.draftedRound=7;
  assert.equal(discount(),1800000+1100000);
  below.contract!.baseSalary[0]=1650000;
  assert.equal(discount(),1800000+1590000);
  below.contract!.baseSalary[0]=1100000;
  const before = teamCap(st,id).space;
  for (const [preview,apply] of [[restructurePreview,applyRestructure],[addVoidYearsPreview,applyVoidYears]] as const) {
    const copy = structuredClone(st);
    const p = club[50];
    const offer = preview(st,id,p);
    assert.ok(offer.ok && offer.newHit<1800000);
    assert.equal(offer.savings,preview===restructurePreview ? 64167 : 198500);
    assert.ok(apply(copy,id,p.id).ok);
    assert.equal(teamCap(copy,id).space-before,offer.savings);
    assert.equal(apply(copy,id,p.id).ok,false);
    assert.equal(teamCap(copy,id).space-before,offer.savings);
    assert.equal(preview(st,id,club[51]).ok,false,"no relief below cutoff");
  }
  st.teams[id].juneHolds=[{playerId:-1,hit:1500000,bonus:500000,deferred:500000}];
  assert.equal(teamCap(st,id).space,before-500000);
  st.teams[id].juneHolds[0].exempt=795000;
  assert.equal(teamCap(st,id).space,before-705000);
  st.phase="regular";
  assert.equal(discount(),0);
  ok("camp counts bonus and excess base, preserves holds and quotes net room once");
}

{
  const st = newGame({seed:2026,userTeamId:12,economyVersion:2});
  const p = st.players.find(x=>x.teamId===12 && x.contract)!;
  st.phase="playoffs";
  p.status="ps";
  p.contract={years:1,yearsRemaining:1,baseSalary:[225000],signingBonus:0,bonusProrationYears:0,
    guaranteedYears:0,signedSeason:st.season,apy:225000,weeksBefore:14};
  const before = teamCap(st,12).committed;
  assert.equal(capHit(p.contract),50000);
  promoteFromPracticeSquad(st,p);
  delete p.status;
  assert.equal(teamCap(st,12).committed,before,"four squad weeks paid exactly once");
  assert.equal(capHit(p.contract),0);
  st.phase="offseason-tag";
  expireContracts(st);
  assert.equal(capHit(p.contract),795000,"no settled squad weeks on next year's active salary");
  ok("playoff elevation settles the squad deal and charges the new year in full");
}
