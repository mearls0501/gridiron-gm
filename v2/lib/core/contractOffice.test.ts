/**
 * Regression: /finances is a desk — extend and restructure own-roster
 * deals. Street asks use the club's veteran belief; 2-arg rostered asks
 * stay on true OVR so trades / CPU parent streams do not move.
 *
 * Run: npx tsx lib/core/contractOffice.test.ts
 */
import assert from "node:assert/strict";
import { preset } from "./difficulty";
import { plantDemand, runPsychology } from "./psychology";
import { newGame } from "./newGame";
import { makeContract, marketApy } from "./generate";
import { Rng } from "./rng";
import { capHit, startSeason, teamCap } from "./select";
import { LEAGUE_MINIMUM, MAX_CONTRACT_SHARE, Player } from "./types";
import {
  extensionResponse, officeDeal, applyFranchiseTag, applyOfficeExtension, applyRestructure, askingPrice,
  beliefNegotiatedApy, expireContracts, extensionAskingApy, isOfficeExtensionEligible,
  isTagExtensionEligible, negotiatedApy, officeExtensionTerms, restructurePreview,
} from "./offseason/contracts";
import { cpuVeteranView } from "./scouting";

function clubActive(st: ReturnType<typeof newGame>, teamId: number) {
  return st.players.filter((p) => p.teamId === teamId && !p.retired && !p.prospect && p.contract);
}

function leftoverBonus(c: NonNullable<Player["contract"]>): number {
  const elapsed = Math.max(0, c.years - c.yearsRemaining);
  const left = Math.max(0, Math.min(c.bonusProrationYears - elapsed, c.yearsRemaining));
  const annual = c.bonusProrationYears > 0 ? c.signingBonus / c.bonusProrationYears : 0;
  return annual * left;
}

function remainingMoney(c: NonNullable<Player["contract"]>): number {
  return leftoverBonus(c) + c.baseSalary.reduce((s, v) => s + v, 0);
}

function plantMultiYear(st: ReturnType<typeof newGame>, teamId: number): Player {
  const p = clubActive(st, teamId).slice().sort((a, b) => b.ovr - a.ovr)[0];
  assert.ok(p && p.contract, "need a rostered player");
  p.age = 26;
  p.retired = false;
  p.prospect = false;
  const rng = new Rng(1);
  p.contract = makeContract(rng, 8_000_000, 4, st.season, 2);
  return p;
}

function ok(label: string) { console.log("ok   ", label); }

// (1) Extend own-roster: years grow, he stays, parent stream does not move.
{
  const st = newGame({ seed: 11 });
  const p = plantMultiYear(st, st.userTeamId);
  const beforeRng = st.rngState;
  const beforeYears = p.contract!.yearsRemaining;
  assert.equal(isOfficeExtensionEligible(st, p), true);
  const terms = officeExtensionTerms(st, st.userTeamId, p);
  assert.ok(terms.years > beforeYears, "extension must add years");
  const ask = extensionAskingApy(st, st.userTeamId, p);
  assert.ok(ask >= terms.apy, "Meet asking pays at least the club number");
  const low = applyOfficeExtension(st, st.userTeamId, p.id, terms.apy - 1);
  assert.equal(low.ok, false, "under the club number still refuses");
  assert.match(low.reason ?? "", /turned down/i);
  assert.equal(p.contract!.yearsRemaining, beforeYears, "a refused offer does not re-sign");
  const flexible = structuredClone(st);
  const signed = applyOfficeExtension(flexible, st.userTeamId, p.id, ask, true);
  assert.ok(signed.ok, signed.reason ?? "flat extension");
  const flat = flexible.players.find((x) => x.id === p.id)!.contract!;
  assert.equal(flat.signingBonus, 0);
  assert.equal(flat.guaranteedYears, 1);
  assert.deepEqual(flat.baseSalary, Array(terms.years).fill(ask));
  assert.equal(flexible.rngState, beforeRng);
  const clubOffer = applyOfficeExtension(st, st.userTeamId, p.id, terms.apy);
  assert.equal(clubOffer.ok, true, clubOffer.reason ?? "club market offer");
  assert.ok(p.contract);
  assert.equal(p.contract.years, terms.years);
  assert.equal(p.contract.yearsRemaining, terms.years);
  assert.equal(p.teamId, st.userTeamId);
  assert.equal(st.rngState, beforeRng, "office must not touch the parent stream");
  ok("extend own-roster; parent stream still");
}

// (2) Restructure: this-year hit drops; remaining money is conserved.
{
  const st = newGame({ seed: 12 });
  const p = plantMultiYear(st, st.userTeamId);
  const beforeRng = st.rngState;
  const before = remainingMoney(p.contract!);
  const oldHit = capHit(p.contract);
  const preview = restructurePreview(st, st.userTeamId, p);
  assert.equal(preview.ok, true, preview.reason ?? "preview");
  assert.ok(preview.savings > 0, "restructure must free cap this year");
  const r = applyRestructure(st, st.userTeamId, p.id);
  assert.equal(r.ok, true, r.reason ?? "restructure");
  assert.ok(p.contract);
  const newHit = capHit(p.contract);
  assert.ok(newHit < oldHit, "this-year hit must fall");
  assert.equal(newHit, preview.newHit);
  assert.ok(Math.abs(remainingMoney(p.contract) - before) < 2, "remaining money conserved");
  assert.equal(st.rngState, beforeRng, "restructure must not touch the parent stream");
  ok("restructure saves this year; money conserved");
}

// (3) One-year deal cannot be restructured.
{
  const st = newGame({ seed: 13 });
  const p = plantMultiYear(st, st.userTeamId);
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const preview = restructurePreview(st, st.userTeamId, p);
  assert.equal(preview.ok, false);
  assert.match(preview.reason ?? "", /two years/i);
  const r = applyRestructure(st, st.userTeamId, p.id);
  assert.equal(r.ok, false);
  ok("one-year deal is not restructureable");
}

// (4) Tagged tender is not on this desk.
{
  const st = newGame({ seed: 14 });
  const p = plantMultiYear(st, st.userTeamId);
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const rng = new Rng(st.rngState);
  assert.equal(applyFranchiseTag(st, st.userTeamId, p.id, rng).ok, true);
  st.rngState = rng.state;
  expireContracts(st);
  assert.equal(isTagExtensionEligible(st, p), true);
  assert.equal(isOfficeExtensionEligible(st, p), false);
  const ext = applyOfficeExtension(st, st.userTeamId, p.id);
  assert.equal(ext.ok, false);
  assert.match(ext.reason ?? "", /tagged/i);
  ok("tagged tender stays on the Hub desk");
}

// (5) Cap block on an extension that does not fit.
{
  const st = newGame({ seed: 15 });
  const p = plantMultiYear(st, st.userTeamId);
  st.teams[st.userTeamId].deadCap = teamCap(st, st.userTeamId).cap;
  const r = applyOfficeExtension(st, st.userTeamId, p.id, extensionAskingApy(st, st.userTeamId, p));
  assert.equal(r.ok, false);
  assert.match(r.reason ?? "", /cap/i);
  ok("extension blocked when it does not fit");
}

// (6) Belief ask: street FA 2-arg is user belief (not invertible truth);
//     two clubs disagree; own-roster 2-arg stays on truth; CPU negotiatedApy
//     stays on truth.
{
  const st = newGame({ seed: 16 });
  const own = clubActive(st, st.userTeamId)[0];
  assert.ok(own);
  const truthOwn = marketApy(own.ovr, own.pos, own.age, st.season, startSeason(st));
  assert.equal(askingPrice(st, own), truthOwn, "own-roster 2-arg stays on truth");
  assert.equal(askingPrice(st, own, st.userTeamId), truthOwn, "own-roster 3-arg is known");

  const fa = st.players.find((p) => p.teamId === null && !p.retired && !p.prospect && p.ovr >= 70);
  assert.ok(fa, "need a street veteran");
  const truthFa = marketApy(fa.ovr, fa.pos, fa.age, st.season, startSeason(st));
  const userAsk = askingPrice(st, fa);
  const userAsk3 = askingPrice(st, fa, st.userTeamId);
  assert.equal(userAsk, userAsk3, "2-arg street ask is the user's belief");
  const believed = cpuVeteranView(st, st.userTeamId, fa).ovr;
  assert.equal(
    userAsk,
    marketApy(believed, fa.pos, fa.age, st.season, startSeason(st)),
    "street ask is marketApy of the belief, not truth"
  );
  if (Math.abs(believed - fa.ovr) >= 0.05) {
    assert.notEqual(userAsk, truthFa, "belief ask must not equal the true-OVR invert");
  }

  const a = askingPrice(st, fa, 0);
  const b = askingPrice(st, fa, 1);
  const va = cpuVeteranView(st, 0, fa).ovr;
  const vb = cpuVeteranView(st, 1, fa).ovr;
  if (Math.abs(va - vb) >= 0.05) {
    assert.notEqual(a, b, "two clubs must disagree on the ask");
  }

  const ceiling = Math.round(teamCap(st, st.userTeamId).cap * MAX_CONTRACT_SHARE);
  assert.equal(
    negotiatedApy(st, st.userTeamId, fa, 1),
    Math.max(LEAGUE_MINIMUM, Math.min(Math.round(truthFa), ceiling)),
    "negotiatedApy stays on true OVR"
  );
  assert.equal(
    beliefNegotiatedApy(st, st.userTeamId, fa, 1),
    Math.max(LEAGUE_MINIMUM, Math.min(Math.round(userAsk), ceiling)),
    "beliefNegotiatedApy follows the club ask"
  );
  ok("belief ask on street; truth on own-roster and negotiatedApy");
}

// (7) Old save shape: a contract with only the original fields still
//     extends and restructures after a JSON round-trip.
{
  const st = newGame({ seed: 17 });
  const p = plantMultiYear(st, st.userTeamId);
  const raw = JSON.parse(JSON.stringify(p.contract));
  assert.equal("restructures" in raw, false);
  p.contract = raw;
  const before = capHit(p.contract);
  const rest = applyRestructure(st, st.userTeamId, p.id);
  assert.equal(rest.ok, true, rest.reason ?? "old contract restructure");
  assert.ok(capHit(p.contract) < before);
  const q = clubActive(st, st.userTeamId).find((x) => x.id !== p.id);
  assert.ok(q && q.contract);
  q.contract = JSON.parse(JSON.stringify(q.contract));
  const ext = applyOfficeExtension(st, st.userTeamId, q.id, extensionAskingApy(st, st.userTeamId, q));
  assert.equal(ext.ok, true, ext.reason ?? "old contract extend");
  ok("old contract fields load and act");
}

{
  const s = newGame({seed:42, economyVersion:2, settings:{difficulty:preset(2)}});
  const id = s.userTeamId;
  s.phase = "offseason-tag";
  const p = clubActive(s,id).find(p => p.pos==="TE")!;
  p.contract = makeContract(new Rng(4), 4000000, 1, s.season);
  const premium = officeDeal(s,p,3,21300000,true);
  assert.equal(premium.guaranteedYears,2);
  assert.equal(premium.signingBonus,0);
  assert.equal(officeDeal(s,p,3,4000000,true).guaranteedYears,1);
  const team = s.teams[id];
  team.depthChartManual=true;
  team.depthChartManualAt=["TE"];
  team.depthChart.TE=[...team.depthChart.TE.filter(x=>x!==p.id),p.id];
  plantDemand(s,p.id,"tradeRequest","role");
  assert.equal(extensionResponse(s,id,p),"market");
  assert.match(applyOfficeExtension(s,id,p.id).reason ?? "",/starting role/);
  team.depthChart.TE=[p.id,...team.depthChart.TE.filter(x=>x!==p.id)];
  assert.match(applyOfficeExtension(s,id,p.id).reason ?? "",/starting role/);
  s.phase="regular";
  runPsychology(s);
  assert.ok(!p.psychology?.tradeRequest || p.psychology.rolePending === false);
  const added = officeDeal(s,p,2,21300000,true);
  assert.equal(added.guaranteedYears,2);
  assert.equal(added.baseSalary[0],p.contract.baseSalary[0]);
}

// A discounted extension used to guarantee all four outstanding years
// just to secure one new season. Price the incremental exposure instead.
{
  const s = newGame({seed:777,economyVersion:2});
  const p = clubActive(s,s.userTeamId)[0];
  p.contract = {...p.contract!,years:4,yearsRemaining:4,guaranteedYears:0,
    baseSalary:[7000000,7000000,7000000,7000000]};
  for (const flat of [false,true]) {
    const c = officeDeal(s,p,2,8000000,flat);
    assert.equal(c.guaranteedYears,1);
    assert.deepEqual(c.baseSalary.slice(0,4),p.contract.baseSalary);
    p.contract.guaranteedYears = 3;
    assert.equal(officeDeal(s,p,1,1000000,flat).guaranteedYears,3);
    p.contract.guaranteedYears = 0;
  }
}

{
  const s = newGame({seed:777,economyVersion:2,settings:{difficulty:preset(2)}});
  const id = s.userTeamId;
  const p = clubActive(s,id).find(p=>p.pos==="QB")!;
  p.contract = {...p.contract!,years:4,yearsRemaining:4,baseSalary:Array(4).fill(8000000),guaranteedYears:0};
  p.age=27;
  p.ovr=81;
  const terms = officeExtensionTerms(s,id,p);
  const ask = extensionAskingApy(s,id,p);
  assert.ok(terms.apy < ask && ask < teamCap(s,id).cap * .22);
  p.age=31;
  assert.ok(extensionAskingApy(s,id,p) < ask);
  for (const salary of [1000000,4000000,12000000,18000000]) {
    for (const years of [1,2,3,4]) {
      const club = officeDeal(s,p,years,salary,false);
      const flat = officeDeal(s,p,years,Math.round(salary*1.08),true);
      assert.ok(club.guaranteedYears<=flat.guaranteedYears);
    }
  }
}

// Term limits apply when the new pay starts, after existing seasons.
{
  const s = newGame({seed:42,economyVersion:2});
  const id = s.userTeamId;
  const p = clubActive(s,id).find(p => p.pos==="RB")!;
  p.contract = {...p.contract!,years:2,yearsRemaining:2,baseSalary:[8000000,8000000]};
  p.ovr=82;
  p.age=29;
  assert.equal(officeExtensionTerms(s,id,p).years,1);
  p.age=24;
  assert.equal(officeExtensionTerms(s,id,p).years,3);
  p.ovr=55;
  assert.equal(officeExtensionTerms(s,id,p).years,1);
  const k = clubActive(s,id).find(p => p.pos==="K")!;
  k.contract = {...p.contract!};
  k.ovr=78; // Displayed 66 after the specialist roster adjustment.
  k.age=30;
  assert.equal(officeExtensionTerms(s,id,k).years,2);
  k.ovr=90; // Displayed 78.

  assert.equal(officeExtensionTerms(s,id,k).years,4);
  k.age=36;
  assert.equal(officeExtensionTerms(s,id,k).years,1);
}

import { deadMoney } from "./select";
import { rolledContract } from "./offseason/contracts";
{
  const state = newGame({seed:777,economyVersion:2});
  const p = clubActive(state,state.userTeamId)[0];
  p.contract = {...p.contract!,years:1,yearsRemaining:1,baseSalary:[7000000],guaranteedYears:0,
    signingBonus:0,bonusProrationYears:0,partialGuarantee:500000};
  const deal = officeDeal(state,p,1,8000000,true);
  assert.equal(deal.partialGuarantee,4100000);
  assert.equal(deadMoney(deal),4100000);
  assert.equal(deadMoney(rolledContract(deal)),0);
  const longer = officeDeal(state,p,2,8000000,true);
  assert.equal(longer.guaranteedYears,1);
  assert.equal(deadMoney(rolledContract(longer)),700000);
  assert.equal(p.contract.partialGuarantee,500000);
}

import { positionalCeiling, veteranMinimum } from "./generate";
import { salaryCap } from "./types";
{
  const s = newGame({seed:777,economyVersion:2,settings:{difficulty:preset(2)}});
  const id = s.userTeamId;
  for (const p of clubActive(s,id).filter(p=>p.pos==="K" || p.pos==="P")) {
    p.yearsPro=8;
    p.age=26;
    p.ovr=95;
    p.contract=makeContract(new Rng(7),7000000,2,s.season-1);
    const cap=salaryCap(s.season+2,startSeason(s));
    assert.ok(extensionAskingApy(s,id,p)<=Math.round(positionalCeiling(p.pos,28,cap)));
    const preview=restructurePreview(s,id,p);
    assert.ok(preview.ok);
    assert.ok(applyRestructure(s,id,p.id).ok);
    assert.equal(p.contract.baseSalary[0],veteranMinimum(8));
    assert.equal(capHit(p.contract),preview.newHit);
  }
}

import { renewalPriority } from "./offseason/contracts";
{
  const s = newGame({seed:777,economyVersion:2});
  const rb = clubActive(s,0).find(p=>p.pos==="RB")!;
  const ot = clubActive(s,0).find(p=>p.pos==="OT")!;
  const successor = {...rb,id:-1,ovr:79};
  assert.ok(renewalPriority({...ot,ovr:77},[successor],"contend",1) >
    renewalPriority({...rb,ovr:80},[successor],"contend",1));
  const young = {...rb,age:23};
  assert.ok(renewalPriority(young,[],"rebuild",1)>renewalPriority(young,[],"contend",1));
}

import { counterApy, extensionLeverage } from "./offseason/contracts";
{
  const s = newGame({seed:777,economyVersion:2});
  const id=s.userTeamId;
  const p=clubActive(s,id).find(p=>p.id===s.teams[id].depthChart.OT[0])!;
  p.age=25;
  p.contract=makeContract(new Rng(17),10000000,1,s.season);
  const strong=extensionLeverage(s,id,p);
  const offer=officeExtensionTerms(s,id,p).apy;
  const ask=extensionAskingApy(s,id,p);
  const counter=counterApy(s,id,p);
  assert.ok(offer < counter && counter < ask);
  assert.equal(counterApy(structuredClone(s),id,p),counter);
  p.contract=makeContract(new Rng(17),10000000,3,s.season);
  assert.ok(extensionLeverage(s,id,p).spread < strong.spread);
  s.teams[id].depthChart.OT=[];
  assert.ok(extensionLeverage(s,id,p).counterShare < strong.counterShare);
}

{
  const s = newGame({seed:2095580268,userTeamId:5,economyVersion:2,settings:{difficulty:preset(2)}});
  const id = s.userTeamId;
  const players = clubActive(s,id).filter(p => p.contract?.yearsRemaining === 1 && isOfficeExtensionEligible(s,p));
  const expected = players.map(p => extensionResponse(s,id,p));
  assert.ok(expected.includes("market") && expected.includes("counter"));
  for (const name of ["Burke","Horton"]) {
    const p = players.find(p => p.lastName === name)!;
    assert.equal(extensionResponse(s,id,p),"accept");
  }
  s.userTeamId = 4;
  assert.deepEqual(players.map(p => extensionResponse(s,id,p)),expected);
  const rejects = players[expected.indexOf("market")];
  assert.equal(applyOfficeExtension(s,id,rejects.id,extensionAskingApy(s,id,rejects)).ok,false);
  const p = players[expected.indexOf("counter")];
  assert.equal(applyOfficeExtension(s,id,p.id).ok,false);
  assert.equal(applyOfficeExtension(s,id,p.id,counterApy(s,id,p)).ok,true);
  ok("agents enforce the same neutral-market response for CPU and user clubs");
}

{
  const s = newGame({seed:42,economyVersion:2});
  const id = s.userTeamId;
  const p = clubActive(s,id).find(p=>p.pos==="OT")!;
  p.contract = makeContract(new Rng(7),8_000_000,1,s.season);
  p.ovr = 79;
  p.age = 31;
  assert.equal(officeExtensionTerms(s,id,p).years,3);
  p.age = 33;
  assert.equal(officeExtensionTerms(s,id,p).years,2);
  p.ovr = 70;
  assert.equal(officeExtensionTerms(s,id,p).years,1);
  ok("veteran protection reflects quality and age at first new season");
}

import { blankSeasonLine } from "./season/stats";

for (const pos of ["QB", "WR", "TE"] as const) {
  const s = newGame({seed:395, economyVersion:2});
  const id = s.userTeamId;
  const p = clubActive(s,id).find(p=>p.pos===pos)!;
  p.contract = makeContract(new Rng(395), 6_000_000, 1, s.season-1);
  p.ovr = 74;
  p.age = 27;
  p.stats = [];
  s.phase = "regular";
  s.week = 9;
  const quote = () => officeExtensionTerms(s,id,p).apy;
  const original = quote();
  const strong = {...blankSeasonLine(s.season,id),passAtt:520,passYds:4100,targets:140,recYds:1250};
  p.stats = [strong];
  assert.equal(quote(),original,"partial regular season excluded");
  p.priorSeason = {...strong,season:s.season-1};
  const proven = quote();
  if (pos === "TE") assert.equal(proven,original);
  else assert.ok(proven>original);
  assert.ok(extensionAskingApy(s,id,p)<=Math.round(teamCap(s,id).cap*MAX_CONTRACT_SHARE));
  p.stats.push({...blankSeasonLine(s.season-1,id),passAtt:170,passYds:1300,targets:55,recYds:580});
  assert.equal(quote(),original,"low volume prior season overrides reconstructed stats");
  s.phase = "playoffs";
  assert.equal(quote(),proven,"completed season replaces previous year");
  const old = JSON.stringify(s);
  assert.equal(quote(),proven);
  assert.equal(JSON.stringify(s),old);
  s.economyVersion = 1;
  const legacy = quote();
  p.stats = [];
  assert.equal(quote(),legacy);
}
ok("completed QB and WR production informs new extension years only in the current economy");

{
  const s = newGame({seed:395, economyVersion:2});
  const id = s.userTeamId;
  const p = clubActive(s,id).find(p=>p.pos==="QB")!;
  p.contract = makeContract(new Rng(395), 6_000_000, 1, s.season-1);
  p.ovr = 78;
  p.stats = [{...blankSeasonLine(s.season-1,id),passAtt:520,passYds:4100}];
  const cap = teamCap(s,id).cap;
  p.age = 32;
  const earlier = extensionAskingApy(s,id,p);
  p.age = 33;
  const later = extensionAskingApy(s,id,p);
  assert.ok(later <= earlier && earlier-later < .02*cap);
  assert.ok(later <= MAX_CONTRACT_SHARE*cap);
  p.stats = [];
  assert.ok(extensionAskingApy(s,id,p) < later);
  ok("a productive veteran QB avoids the age cliff without bypassing the contract cap");
}

import { retainCpuStarters } from "./offseason/contracts";
import { BACKUP_QB_APY_SHARE } from "./qbPlan";

{
  const original = newGame({seed:396, economyVersion:2, userTeamId:0});
  const id = original.teams.find(t=>t.id!==0 && t.depthChart.QB.length>=2)!.id;
  function renewal(backup:boolean, grade:number, attempts:number, returning=true, successor=50) {
    const s = structuredClone(original);
    const chart = s.teams[id].depthChart.QB;
    const players = clubActive(s,id);
    const qb = players.find(p=>p.id===chart[Number(backup)])!;
    const other = players.find(p=>p.id===chart[Number(!backup)])!;
    const rng = new Rng(396);
    for (const p of players) {
      p.contract = makeContract(rng,LEAGUE_MINIMUM,2,s.season-1);
      if (p.pos==="QB") p.ovr = 50;
    }
    qb.age = backup ? 27 : 35;
    qb.ovr = grade;
    qb.yearsPro = 6;
    qb.contract = makeContract(rng,3_000_000,1,s.season-1);
    other.ovr = backup ? 86 : successor;
    if (!returning) other.contract = makeContract(rng,LEAGUE_MINIMUM,1,s.season-1);
    qb.stats = [{...blankSeasonLine(s.season-1,id),gamesStarted:backup?1:17,
      passAtt:attempts,passYds:attempts*8}];
    const current = capHit(qb.contract);
    let outcome = "";
    retainCpuStarters(s,id,(p,reason)=>{if(p.id===qb.id)outcome=reason;});
    assert.equal(capHit(qb.contract),current);
    if (outcome==="signed" && backup)
      assert.ok(qb.contract.apy!<=teamCap(s,id).cap * BACKUP_QB_APY_SHARE);
    return outcome;
  }
  assert.equal(renewal(false,80,500),"signed");
  assert.equal(renewal(false,80,250),"age");
  assert.equal(renewal(false,80,500,true,84),"QB plan");
  assert.equal(renewal(true,65,35),"signed");
  assert.equal(renewal(true,65,35,false),"not established starter");
  assert.equal(renewal(true,65,0),"not established starter");
  assert.equal(renewal(true,78,35),"QB plan");
  ok("older starting QBs and affordable QB2s must fit the returning room and its budget");
}

import { applyTagExtension, runCpuTagExtensions, applyVoidYears, cpuRenewalQuotes, extensionLock, submitOfficeOffer } from "./offseason/contracts";
import { runFreeAgencyOpen } from "./offseason";

{
  const s = newGame({seed:777,userTeamId:12,economyVersion:2,settings:{difficulty:preset(2)}});
  const id = s.userTeamId;
  const p = clubActive(s,id).find(q => q.id === s.teams[id].depthChart.QB[0])!;
  p.contract = makeContract(new Rng(7),10_000_000,2,s.season);
  p.age = 32; // Leave a fifth slot for a separate void-year conversion trial.
  p.yearsPro = 5;
  p.priorSeason = {...blankSeasonLine(s.season-1,id),games:17,gamesStarted:17};
  assert.match(extensionLeverage(s,id,p).factors,/Established starter/);
  const line = {...blankSeasonLine(s.season,id),games:3,gamesStarted:0};
  p.stats.push(line);
  assert.match(extensionLeverage(s,id,p).factors,/Established starter/);
  line.games++;
  assert.match(extensionLeverage(s,id,p).factors,/Reserve usage/);
  p.stats.pop();
  const quote = () => [extensionAskingApy(s,id,p),counterApy(s,id,p),officeExtensionTerms(s,id,p)];
  const before = quote();
  s.teams[id].depthChart.QB.reverse();
  assert.deepEqual(quote(),before);
  const signed = submitOfficeOffer(s,id,p.id,true);
  assert.ok(signed.ok,signed.message);
  assert.ok(p.contract.yearsRemaining < 6);
  const copy = structuredClone(s);
  const player = copy.players.find(q=>q.id === p.id)!;
  assert.equal(isOfficeExtensionEligible(copy,player),false);
  assert.match(submitOfficeOffer(copy,id,p.id,true).message,/Already extended/);
  assert.deepEqual(player.contract,p.contract);
  assert.ok(restructurePreview(copy,id,player).ok);
  assert.ok(applyRestructure(copy,id,player.id).ok);
  assert.match(submitOfficeOffer(copy,id,player.id,true).message,/Already extended/);
  assert.ok(applyVoidYears(s,id,p.id,1).ok);
  assert.match(submitOfficeOffer(s,id,p.id,true).message,/Already extended/);
  copy.phase = "offseason-tag";
  assert.equal(extensionLock(copy,player),null);
  ok("demotion leaves terms intact and the extension lock survives reload without blocking restructuring");
}

{
  const s = newGame({seed:42,userTeamId:12,economyVersion:2,settings:{difficulty:preset(2)}});
  s.phase = "offseason-tag";
  const quotes = cpuRenewalQuotes(s)!;
  const pool = s.players.filter(p=>p.teamId !== null && p.teamId !== s.userTeamId &&
    p.contract?.yearsRemaining === 1 && isOfficeExtensionEligible(s,p));
  const refused = pool.filter(p=>extensionResponse(s,p.teamId!,p)==="market");
  const counters = pool.filter(p=>extensionResponse(s,p.teamId!,p)==="counter");
  assert.ok(refused.length && counters.length);
  for (const p of refused) assert.ok(!quotes.has(p.id));
  for (const p of counters) assert.equal(quotes.get(p.id)?.apy,counterApy(s,p.teamId!,p));
  runFreeAgencyOpen(s);
  for (const p of refused) assert.equal(p.teamId,null);
  const retained = counters.filter(p=>p.contract);
  assert.ok(retained.length);
  for (const p of retained) {
    assert.ok(p.contract!.apy! >= quotes.get(p.id)!.apy);
    assert.equal(p.contract!.yearsRemaining,quotes.get(p.id)!.years);
    assert.match(extensionLock(s,p)!,/Already extended/);
    s.season++;
    s.phase = "regular";
    assert.ok(extensionLock(s,p));
    s.phase = "offseason-tag";
    assert.equal(extensionLock(s,p),null);
    s.season--;
  }
  ok("expiry honors refusals, counter prices, terms and the new league year");
}

for (const managed of [false,true]) {
  const s = newGame({seed:2026,userTeamId:12,economyVersion:2,settings:{difficulty:preset(2)}});
  s.phase = "offseason-tag";
  const id = managed ? s.userTeamId : 10;
  const p = clubActive(s,id).find(q=>q.pos==="TE")!;
  p.contract = makeContract(new Rng(8),3_000_000,1,s.season);
  p.contract.marketRefusal = {season:s.season,teamId:id};
  const rng = new Rng(1);
  const tag = applyFranchiseTag(s,id,p.id,rng,"comingYear");
  assert.ok(tag.ok,tag.reason ?? "tag should fit");
  assert.ok(s.franchiseTags?.some(t=>t.playerId===p.id && t.testingMarket));
  expireContracts(s);
  s.phase = "offseason-final";
  p.ovr = 55; // Without the recorded refusal the new tender would be accepted.
  const tender = structuredClone(p.contract);
  assert.match(applyTagExtension(s,id,p.id,rng).reason ?? "",/test free agency/);
  runCpuTagExtensions(s,rng);
  assert.deepEqual(p.contract,tender);
  ok("a refusal survives the " + (managed ? "user" : "CPU") + " tag and July extension desk");
}
