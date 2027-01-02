import { draftFinishCap } from "./rookieBill";
import { coachAsk, coachingCash, fireCoach } from "../core/coaches";
import { developPlayer } from "../core/offseason/progression";
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { preset } from "../core/difficulty";
import { Rng } from "../core/rng";
import { advance } from "../core/season/engine";
import { advanceOffseason, isOffseason, openFaBidding, runFaWave, runRecap } from "../core/offseason";
import { capHit, captureCapCarryover, teamCap } from "../core/select";
import { chargeSchedule } from "./contractProposal";
import { contractForBid, placeUserBid, previewUserBid, userBids } from "../core/offseason/freeAgency";
import { openJuneWindow, expireContracts, askingPrice, fifthYearOptionSalary, officeExtensionTerms, applyFranchiseTag, applyTagExtension, extensionResponse, optionRoom, tagWindowCap } from "../core/offseason/contracts";
import { presentedOvr } from "../core/ratings";
import { ownerSeasonGoal, stampSeasonExpectedWins } from "../core/owner";
import { capOutlook } from "./capOutlook";

const id = 12;
const s = newGame({seed:2095580268,userTeamId:id,settings:{difficulty:preset(2),firingEnabled:false}});
advance(s);
for (let i=0;i<55 && s.phase!=="offseason-recap";i++) advance(s);
assert.equal(String(s.phase),"offseason-recap");
const bank = captureCapCarryover(s);
assert.ok(bank[id] > 0 && bank[id] < teamCap(s,id).cap * 0.08);
const tag = structuredClone(s);
runRecap(tag);
assert.deepEqual(tag.teams.map(t=>t.capCarryover),bank);
assert.equal(tagWindowCap(tag,id).carryover,bank[id]);
const year = tag.season;
for (const season of [year-2,year]) {
  const row = structuredClone(tag.history[0]);
  row.season = season;
  row.standings.find(r=>r.teamId===id)!.w = 12;
  tag.history = tag.history.filter(h=>h.season!==season).concat(row);
}
assert.equal(ownerSeasonGoal(tag,id).expectedWins,11);
tag.phase = "preseason";
tag.season++;
stampSeasonExpectedWins(tag);
assert.equal(tag.teams[id].seasonExpectedWins,11);

const desk = structuredClone(s);
desk.phase = "offseason-tag";
const roster = desk.players.filter(p=>p.teamId===id && p.contract);
for (const p of roster) {
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = p.contract!.baseSalary.slice(-1);
}
const walk = roster.find(p=>extensionResponse(desk,id,p)==="market")!;
assert.ok(walk);
assert.ok(applyFranchiseTag(desk,id,walk.id,new Rng(7),"comingYear").ok);
desk.phase = "offseason-final";
assert.equal(desk.franchiseTags!.at(-1)!.testingMarket,true);
walk.ovr = 65;
const saved = JSON.stringify(desk);
const refusal = applyTagExtension(desk,id,walk.id,new Rng(8));
assert.equal(refusal.ok,false);
assert.match(refusal.reason!,/free agency/);
assert.equal(JSON.stringify(desk),saved);

advanceOffseason(s);
const locked = s.teams.map(t=>t.capCarryover);
let checkedMarket = false, checkedCamp = false;
for (let i=0;i<25 && isOffseason(s.phase);i++) {
  if (s.phase==="offseason-fa") {
    openFaBidding(s);
    const stars = s.players.filter(p=>!p.retired && !p.prospect && p.teamId===null && presentedOvr(p.pos,p.ovr)>=85);
    assert.ok(stars.length);
    const counts = stars.map(p=>{
      const bids = s.fa!.bids.filter(b=>b.playerId===p.id);
      assert.equal(new Set(bids.map(b=>b.teamId)).size,bids.length);
      return bids.length;
    });
    assert.ok(counts.some(n=>n>=2));
    console.log("Denver opening rival counts",counts);
    // Isolate a late wave where the opening bidders initially offered asking price.
    const late = structuredClone(s);
    const target = stars.find(p=>p.pos==="WR") ?? stars[0];
    const ask = askingPrice(late,target);
    const bidders = late.fa!.bids.filter(b=>b.playerId===target.id);
    late.fa!.round = 3;
    late.fa!.bids = bidders.map(b=>({...previewUserBid(late,target,b.years,ask),teamId:b.teamId}));
    const price = Math.round(ask*1.10);
    assert.ok(placeUserBid(late,target.id,3,price).ok);
    const bidPlan = capOutlook(late);
    const schedule = chargeSchedule(contractForBid(late, userBids(late)[0]),late);
    assert.equal(bidPlan.bidCount,1);
    assert.equal(bidPlan.pending,schedule[0].cap);
    assert.deepEqual(bidPlan.projections.map(r => r.bidCost), [schedule[1].cap,schedule[2].cap,0,0,0,0]);
    assert.equal(bidPlan.year,late.season+1);
    assert.equal(bidPlan.projections[0].season,late.season+2);
    late.rngState = 1;
    const result = runFaWave(late,3).lost[0];
    assert.ok(result && result.apy > ask && bidders.some(b=>b.teamId===result.teamId));
    checkedMarket = true;
  }
  if (s.phase==="offseason-final") {
    assert.equal(optionRoom(s,id),capOutlook(s).projections[0].room);
    const rookie = s.players.find(p=>p.teamId===id && p.pos==="OT" && p.contract)!;
    assert.ok(fifthYearOptionSalary(s,rookie) <= officeExtensionTerms(s,id,rookie).apy);
    checkedCamp = true;
  }
  const finish = s.phase==="offseason-draft" ? draftFinishCap(s) : null;
  advanceOffseason(s);
  if (finish) assert.equal(teamCap(s,id).space,finish.roomAfter);
  assert.deepEqual(s.teams.map(t=>t.capCarryover),locked);
}
assert.equal(s.phase,"preseason");
assert.ok(checkedMarket && checkedCamp);
console.log("All 32 carryover balances unchanged from tags through kickoff",locked[id]);

// Denver's expiring LB refused before progression. Neither his decline nor
// reloading the save should create a second negotiation in July.
const den = newGame({seed:2095580268,userTeamId:id,settings:{difficulty:preset(2),firingEnabled:false}});
const lb = den.players.find(p=>p.lastName==="Coffey" && p.pos==="LB" && p.firstName.startsWith("G"))!;
lb.teamId=id;
lb.contract={years:1,yearsRemaining:1,baseSalary:[3400000],guaranteedYears:1,bonusProrationYears:0,signingBonus:0,signedSeason:den.season};
for(let i=0;i<55 && den.phase!=="offseason-recap";i++) advance(den);
// Keep the tag candidate below retirement age even after recap. This test
// needs a live negotiation regardless of the season's retirement draws.
lb.age=26;
assert.equal(extensionResponse(den,id,lb),"market");
runRecap(den);
assert.ok(!lb.retired && lb.teamId===id);
// Force a decline large enough to remove his original market leverage.
lb.ovr=60;
const uncommitted=structuredClone(lb);
delete uncommitted.contract!.marketRefusal;
assert.notEqual(extensionResponse(den,id,uncommitted),"market");
assert.equal(extensionResponse(den,id,lb),"market");
const willing = structuredClone(den);
const open = willing.players.find(p=>p.teamId===id && p.contract?.yearsRemaining===1 && extensionResponse(willing,id,p)!=="market")!;
assert.ok(applyFranchiseTag(willing,id,open.id,new Rng(1),"comingYear").ok);
expireContracts(willing);
willing.phase="offseason-final";
const tender = capHit(open.contract);
assert.ok(applyTagExtension(willing,id,open.id,new Rng(2)).ok);
assert.equal(capHit(open.contract),tender);
assert.ok(open.contract!.yearsRemaining>1 && open.contract!.guaranteedYears>=1);
assert.ok(applyFranchiseTag(den,id,lb.id,new Rng(1),"comingYear").ok);
expireContracts(den);
den.phase="offseason-final";
const reload = JSON.parse(JSON.stringify(den));
assert.ok(!applyTagExtension(reload,id,lb.id,new Rng(1)).ok);
assert.deepEqual(reload,JSON.parse(JSON.stringify(den)));

const staffGame = newGame({seed:42,userTeamId:id,settings:{difficulty:preset(2)}});
const boss = staffGame.teams[id].coaches!.hc!;
boss.yearsRemaining=3;
const before = teamCap(staffGame,id);
assert.ok(coachAsk({...boss,offense:95,salary:1200000},"hc")>=15000000);
const payroll = coachingCash(staffGame);
assert.ok(fireCoach(staffGame,id,"hc").ok);
assert.equal(coachingCash(staffGame).severance,boss.salary);
assert.equal(coachingCash(staffGame).room,payroll.room);
assert.deepEqual(teamCap(staffGame,id),before);
staffGame.season+=3;
assert.equal(coachingCash(staffGame).severance,0);

const past = structuredClone(den);
delete past.settings!.difficulty;
let oldExtremes=0, newExtremes=0;
for(const [i,p] of den.players.entries()){
  if(p.teamId===null || p.retired || p.prospect) continue;
  const a=developPlayer(past,past.players[i],new Rng(i+1));
  const b=developPlayer(den,p,new Rng(i+1));
  if(a>=8 || a<=-6) oldExtremes++;
  if(b>=8 || b<=-6) newExtremes++;
}
console.log("Extreme changes before/after",oldExtremes,newExtremes);
assert.ok(newExtremes<oldExtremes);

// Accounting regressions from the historical review. Exercise real office writers.
import { makeContract } from "../core/generate";
import { rookieContract, rookieSlotApy, udfaContract } from "../core/offseason/draft";
import { applyOfficeExtension, applyRestructure, applyVoidYears, isOfficeExtensionEligible, reconcileRoster } from "../core/offseason/contracts";
import { deadMoney, remainingBonusProration, teamRoster } from "../core/select";

{
  const game = newGame({ seed: 42, userTeamId: id, settings: { difficulty: preset(2) } });
  const rng = new Rng(11);
  const p = teamRoster(game, id)[0];
  for (let years = 1; years <= 6; years++) {
    for (let price = 795000; price <= 3000000; price += 5000) {
      const c = makeContract(rng, price, years, game.season);
      assert.ok(c.baseSalary.every(b => b >= 795000));
      assert.equal(c.baseSalary.reduce((a,b) => a+b, c.signingBonus), years * price);
    }
  }
  for (let pick = 1; pick <= 224; pick++) {
    const round = Math.ceil(pick / 32);
    const c = rookieContract(game, round, rng, pick);
    assert.equal(c.apy, rookieSlotApy(game,pick,round));
    assert.equal(c.baseSalary.reduce((a,b) => a+b, c.signingBonus), c.years * c.apy!);
  }
  for (const drafted of [true,false]) {
    p.contract = drafted ? rookieContract(game,1,rng,1) : udfaContract(game,rng);
    p.draftedRound = drafted ? 1 : null;
    p.draftClassSeason = game.season;
    p.yearsPro = 0;
    const before = JSON.stringify(game);
    assert.equal(isOfficeExtensionEligible(game,p),false);
    assert.equal(applyOfficeExtension(game,id,p.id,50000000).ok,false);
    assert.equal(applyRestructure(game,id,p.id).ok,false);
    assert.equal(applyVoidYears(game,id,p.id).ok,false);
    assert.equal(JSON.stringify(game),before);
    p.yearsPro = drafted ? 2 : 1;
    assert.equal(isOfficeExtensionEligible(game,p),false);
    game.phase = "playoffs";
    assert.ok(isOfficeExtensionEligible(game,p));
    game.phase = "preseason";
  }
  p.draftClassSeason = null;
  p.contract = {years:4,yearsRemaining:4,baseSalary:Array(4).fill(2000000),guaranteedYears:2,
    signingBonus:20000000,bonusProrationYears:4,signedSeason:game.season};
  assert.ok(applyVoidYears(game,id,p.id,4).ok);
  assert.equal(p.contract.signingBonus,20000000);
  assert.equal(p.contract.bonusProrationYears,4);
  assert.equal(p.contract.voidYears,1);
  assert.equal(remainingBonusProration(p.contract),21205000);
  assert.deepEqual(chargeSchedule(JSON.parse(JSON.stringify(p.contract)),game).map(r=>r.cap),
    [6036000,7241000,7241000,7241000,241000]);
  assert.equal(applyVoidYears(game,id,p.id).ok,false);

  const club = teamRoster(game,0);
  for (const x of club) x.contract = {years:2,yearsRemaining:2,baseSalary:[4500000,4500000],
    signingBonus:0,bonusProrationYears:0,guaranteedYears:2,signedSeason:game.season,apy:4500000};
  game.teams[0].deadCap = teamCap(game,0).cap - club.length * 4500000 + 1;
  const promised = () => club.reduce((n,x)=>n+deadMoney(x.contract),0);
  const opening = promised();
  reconcileRoster(game,0,rng);
  assert.equal(promised(),opening);
  assert.ok(teamCap(game,0).space >= 0);
  assert.ok(club.every(x => x.contract?.apy === 4500000 && x.contract.years === 2));
}

import { bookError, validateAccounting } from "../core/accounting";
import { executeTrade } from "../core/trades";
import { startRegularSeason } from "../core/season/engine";
import { cutPlayer } from "../core/offseason/contracts";
import { clearDeadCap, departingPaidOut } from "../core/select";
import { chargeRetirementAcceleration, reapplyRetirementDead, retirementDeadMoney } from "../core/offseason/progression";
import { exportSaveText, readSaveFile } from "../store/save";

{
  const game = newGame({ seed:42, userTeamId:id, settings:{difficulty:preset(2)} });
  game.phase = "regular";
  game.week = 5;
  const p = teamRoster(game,id)[0];
  const other = teamRoster(game,0).find(x => x.pos === p.pos)!;
  p.contract = makeContract(new Rng(1), 4000001, 3, game.season, 3);
  other.contract = makeContract(new Rng(1), 795000, 1, game.season);
  const original = deadMoney(p.contract);
  const earned = departingPaidOut(game,p.contract);
  assert.ok(earned > 0);
  assert.ok(applyRestructure(game,id,p.id).ok);
  assert.equal(departingPaidOut(game,p.contract),earned);
  assert.equal(deadMoney(p.contract),original);
  const after = JSON.stringify(game);
  assert.equal(applyRestructure(game,id,p.id).ok,false);
  assert.equal(JSON.stringify(game),after);
  const balance = remainingBonusProration(p.contract);
  const sender = game.teams[id];
  const beforeDead = sender.deadCap;
  const trade = executeTrade(game,{id:1,fromTeamId:id,toTeamId:0,
    give:[{kind:"player",playerId:p.id}],get:[{kind:"player",playerId:other.id}],
    season:game.season,week:game.week,rationale:"fixture"});
  assert.ok(trade.ok, trade.reason ?? "trade");
  assert.equal(sender.deadCap-beforeDead,balance);
  assert.equal(sender.salaryPaidOut,earned);
  assert.equal(remainingBonusProration(p.contract),0);
  assert.equal(deadMoney(p.contract)+earned+balance,original);
  assert.equal(bookError(sender),null);
  const restored = readSaveFile(exportSaveText(game));
  assert.deepEqual(restored.teams[id].book,sender.book);
  restored.teams[id].deadCap++;
  assert.throws(()=>validateAccounting(restored),/journal/);

  game.phase = "offseason-recap";
  const retiring = teamRoster(game,id)[1];
  retiring.contract = makeContract(new Rng(3), 5000000, 3, game.season, 3);
  const due = retirementDeadMoney(retiring.contract);
  assert.equal(chargeRetirementAcceleration(game,retiring),due);
  assert.equal(sender.retirementDeadPending,due);
  assert.equal(sender.deadCap,beforeDead+balance);
  clearDeadCap(game);
  reapplyRetirementDead(game);
  reapplyRetirementDead(game);
  assert.equal(sender.deadCap,due);
  assert.equal(sender.book?.prior?.paid,earned);
  assert.equal(bookError(sender),null);
}

{
  const game = newGame({ seed:42, userTeamId:id, settings:{difficulty:preset(2)} });
  const club = teamRoster(game,0);
  for (const p of club) p.contract = makeContract(new Rng(1),795000,1,game.season,1);
  game.teams[0].deadCap = teamCap(game,0).cap - club.length * 795000 + 1;
  reconcileRoster(game,0,new Rng(5));
  const before = JSON.stringify(game);
  assert.match(startRegularSeason(game) ?? "",/\$1 over the cap/);
  assert.equal(JSON.stringify(game),before);
  const p = teamRoster(game,id)[0];
  p.contract = makeContract(new Rng(3), 3000001, 3, game.season);
  assert.ok(applyVoidYears(game,id,p.id).ok);
  const pending = remainingBonusProration(p.contract);
  const dead = game.teams[id].deadCap;
  assert.ok(cutPlayer(game,p.id).ok);
  assert.equal(game.teams[id].deadCap-dead,pending);
  assert.equal(remainingBonusProration(p.contract),0);
  assert.equal(bookError(game.teams[id]),null);
}

import { enterCampAfterDraft } from "../core/offseason";
{
  // Two $5M salaries above a $4M replacement line. Neither conversion
  // alone clears $1.5M once the next man replaces him in the top 51.
  const game = newGame({seed:42,userTeamId:id,settings:{difficulty:preset(2)}});
  game.phase = "offseason-draft";
  const roster = teamRoster(game,0);
  for (const [i,p] of roster.entries()) {
    const salary = i < 2 ? 5000000 : 4000000;
    p.contract = {years:2, yearsRemaining:2, baseSalary:[salary,salary], guaranteedYears:2,
      signingBonus:0,bonusProrationYears:0,signedSeason:game.season,apy:salary};
  }
  game.teams[0].deadCap = teamCap(game,0).cap - 206000000 + 1500000;
  assert.equal(teamCap(game,0).space,-1500000);
  const before = roster.map(p=>deadMoney(p.contract));
  const mine = JSON.stringify(teamRoster(game,id).map(p=>p.contract));
  enterCampAfterDraft(game,new Rng(41));
  assert.equal(teamCap(game,0).space,500000);
  assert.equal(roster.filter(p=>p.contract?.conversions?.length).length,2);
  assert.deepEqual(roster.map(p=>deadMoney(p.contract)),before);
  assert.equal(JSON.stringify(teamRoster(game,id).map(p=>p.contract)),mine);
}

import { cashStatus, closeCashYear } from "../core/cash";
import { applyCapCarryover, departureBonus, unusedCapSpace } from "../core/select";
import { juneDesignation, marketTerm, projectedRookieBill } from "../core/offseason/contracts";

const financialGame = () => newGame({seed:42,userTeamId:id,economyVersion:2,settings:{difficulty:preset(2)}});
{
  const game = financialGame();
  const t = game.teams[id];
  t.capCarryover = 100_000_000;
  const bank = captureCapCarryover(game);
  assert.equal(bank[id],unusedCapSpace(game,id));
  assert.ok(bank[id] > teamCap(game,id).cap * 0.08);
  game.closingRoom = {season:game.season,amounts:bank};
  t.deadCap += 1000;
  assert.deepEqual(captureCapCarryover(game),bank);
  applyCapCarryover(game,bank);
  applyCapCarryover(game,bank);
  assert.equal(t.capCarryover,bank[id]);
}
{
  const game = financialGame();
  game.phase = "offseason-fa";
  const t = game.teams[id];
  const players = teamRoster(game,id).slice(0,3);
  for (const p of players) p.contract = {years:3,yearsRemaining:3,baseSalary:[4e6,4e6,4e6],
    signingBonus:9e6,bonusProrationYears:3,guaranteedYears:0,signedSeason:game.season,apy:7e6};
  const room = teamCap(game,id).space;
  const dead = t.deadCap;
  for (const p of players.slice(0,2)) {
    assert.equal(juneDesignation(game,p)?.deferred,6e6);
    assert.ok(cutPlayer(game,p.id,true).ok);
    assert.equal(teamCap(game,id).space,room);
  }
  assert.equal(cutPlayer(game,players[2].id,true).ok,false);
  const saved = readSaveFile(exportSaveText(game));
  assert.deepEqual(saved.teams[id].juneHolds,t.juneHolds);
  openJuneWindow(saved);
  openJuneWindow(saved);
  assert.equal(saved.teams[id].deadCap-dead,6e6);
  assert.equal(saved.teams[id].rolloverDeadPending,12e6);
  assert.equal(bookError(saved.teams[id]),null);
  saved.phase = "regular";
  assert.equal(departureBonus(saved,players[2].contract).deferred,6e6);
  saved.season = 2030;
  assert.equal(departureBonus(saved,players[2].contract).deferred,0);
}
{
  const game = financialGame();
  const t = game.teams[id];
  for (const p of teamRoster(game,id)) p.contract = makeContract(new Rng(1),795000,1,2027,1);
  for (game.season=2027;game.season<=2030;game.season++) {
    const room = teamCap(game,id).space;
    const expected = cashStatus(game,id);
    assert.ok(expected.shortfall>0);
    closeCashYear(game);
    closeCashYear(game);
    assert.equal(t.cashPeriod?.distribution,game.season===2030 ? expected.shortfall : 0);
    assert.equal(t.cashPeriod?.paid,expected.paid);
    assert.equal(teamCap(game,id).space,room);
  }
  assert.equal(cashStatus(game,id).start,2031);
}
{
  const game = financialGame();
  game.phase = "offseason-fa";
  openFaBidding(game);
  const bill = projectedRookieBill(game,id).bill;
  assert.ok(bill>0);
  const p = game.players.find(x=>x.teamId===null && !x.retired && !x.prospect)!;
  game.teams[id].deadCap += teamCap(game,id).space - bill;
  assert.match(placeUserBid(game,p.id,1,50e6).reason ?? "",/draft class/);
  p.yearsPro = 6;
  const rng = game.rngState;
  assert.equal(marketTerm(game,id,p,900000,4),marketTerm(game,id,p,900000,4));
  assert.equal(game.rngState,rng);
}

import { settleWaivers, submitWaiverClaim } from "../core/waivers";
{
  const game = financialGame();
  game.phase = "offseason-fa";
  const p = teamRoster(game,0)[0];
  p.contract = makeContract(new Rng(1),1e6,1,game.season);
  assert.ok(cutPlayer(game,p.id).ok);
  const opening = teamRoster(game,id)[0];
  opening.contract = null;
  opening.teamId = null;
  assert.ok(submitWaiverClaim(game,p.id).ok);
  const bill = projectedRookieBill(game,id).bill;
  game.teams[id].deadCap += teamCap(game,id).space - bill;
  assert.ok(teamCap(game,id).space > capHit(p.contract));
  settleWaivers(game);
  assert.notEqual(p.teamId,id);
  assert.equal(teamCap(game,id).space,bill);
}

import { fundDraftClasses } from "../core/offseason";
import { practiceSquadContract } from "../core/rosterStatus";
import { isActiveRoster, rosterCount } from "../core/select";
import { runCpuFaRound, liveBids, bidCapHit } from "../core/offseason/freeAgency";
{
  const game = financialGame();
  game.phase = "offseason-tag";
  const p = teamRoster(game,0)[0];
  p.status = "ps";
  p.draftClassSeason = game.season-1;
  p.draftedRound = 6;
  p.contract = practiceSquadContract(game,p);
  expireContracts(game);
  game.phase = "offseason-fa";
  assert.equal(p.status,"future");
  assert.equal(isActiveRoster(p),false);
  assert.equal(capHit(p.contract),795000);
  const saved = readSaveFile(exportSaveText(game));
  const before = rosterCount(saved,0);
  const charge = teamCap(saved,0,true).committed;
  saved.teams[0].capCarryover = 100e6;
  fundDraftClasses(saved);
  fundDraftClasses(saved);
  assert.equal(rosterCount(saved,0),before+1);
  assert.equal(teamCap(saved,0,true).committed,charge);
  assert.ok(isActiveRoster(saved.players.find(x=>x.id===p.id)!));
}
{
  const game = financialGame();
  game.phase = "offseason-fa";
  // Everyone has room for bids. A single expensive starter should fill
  // the position on the projected depth chart for the rest of this wave.
  for (const t of game.teams) {
    t.capCarryover = 90e6;
    for (const p of teamRoster(game,t.id).slice(0,6)) p.status = "ir";
  }
  for (const p of game.players.filter(p=>p.teamId===null && !p.prospect && !p.retired).slice(0,12)) {
    p.pos="TE"; p.age=25; p.ovr=94; p.pot=94;
  }
  const before = JSON.stringify(teamRoster(game,id));
  openFaBidding(game);
  const bids = liveBids(game);
  assert.ok(bids.some(b=>game.players.find(x=>x.id===b.playerId)?.pos==="TE"));
  assert.ok(!bids.some(b=>b.teamId===id));
  for (const t of game.teams) {
    const offers = bids.filter(b=>b.teamId===t.id);
    assert.ok(offers.length+rosterCount(game,t.id)<=53);
    const hit = offers.reduce((sum,b)=>sum+bidCapHit(game,b),0);
    assert.ok(hit + projectedRookieBill(game,t.id).bill <= teamCap(game,t.id).space);
    assert.ok(offers.filter(b=>game.players.find(x=>x.id===b.playerId)?.pos==="TE" && b.apy>10e6).length<=1);
  }
  const replay = readSaveFile(exportSaveText(game));
  const sign = (g:typeof game) => runCpuFaRound(g,new Rng(g.rngState),1).map(x=>[x.player.id,x.teamId,x.apy]);
  assert.deepEqual(sign(game),sign(replay));
  assert.equal(JSON.stringify(teamRoster(game,id)),before);
}

import { resolveWaivers, waiverPriority } from "../core/waivers";
import { POSITION_MIN } from "../core/types";
{
  const game = financialGame();
  game.phase = "playoffs";
  game.week = 19;
  const club = waiverPriority(game).find(x=>x!==id)!;
  const roster = teamRoster(game,club).filter(isActiveRoster);
  const out = roster.find(p=>p.pos!=="QB" && roster.filter(q=>q.pos===p.pos).length>POSITION_MIN[p.pos])!;
  out.ovr=40; out.pot=40;
  out.contract = {years:1,yearsRemaining:1,baseSalary:[2120000],guaranteedYears:0,
    signedSeason:game.season,signingBonus:0,bonusProrationYears:0,apy:2120000};
  const incoming = teamRoster(game,id)[0];
  incoming.pos=out.pos;
  incoming.ovr=99; incoming.pot=99;
  game.phase="regular";
  game.week=18;
  incoming.contract={...out.contract,baseSalary:[16342500],apy:16342500};
  assert.ok(cutPlayer(game,incoming.id).ok);
  game.phase="playoffs";
  game.week=19;
  assert.equal(capHit(incoming.contract),907917);
  game.teams[club].deadCap += teamCap(game,club).space-191579;
  const funded = structuredClone(game);
  funded.teams[club].capCarryover = (funded.teams[club].capCarryover ?? 0)+716338;
  resolveWaivers(game);
  assert.equal(out.teamId,club);
  assert.notEqual(incoming.teamId,club);
  assert.equal(teamCap(game,club).space,191579);
  resolveWaivers(funded);
  assert.equal(funded.players.find(p=>p.id===incoming.id)?.teamId,club);
  assert.equal(teamCap(funded,club).space,0);
}

import { openGameSim, simulateGame } from "../core/sim/game";
import { rotation } from "../core/sim/rotation";
import { draftCapitalHold } from "../core/offseason/contracts";
import { computeCompensatoryAwards } from "../core/offseason/draft";
import { blankSeasonLine } from "../core/season/stats";
import { cpuDevelopmentFocus } from "../core/staff";
import { Position, Player, STARTERS } from "../core/types";

{
  const game = financialGame();
  advance(game);
  const match = game.games.find(g=>g.homeId===id || g.awayId===id)!;
  const live = openGameSim(structuredClone(game),structuredClone(match),new Rng(42));
  let step = live.next();
  assert.ok(!step.done);
  while (!step.done) step = live.next("auto");
  const fast = simulateGame(game,match,new Rng(42));
  assert.deepEqual(step.value.box,fast.box);
  const box = fast.box;
  const plays = box.home.plays + box.away.plays;
  for (const teamId of [match.homeId,match.awayId]) {
    const lines = box.players.filter(p=>p.teamId===teamId);
    assert.equal(lines.reduce((n,p)=>n+p.snaps-p.fga-p.xpa-p.punts,0),11*plays);
    assert.ok(lines.every(p=>p.snaps>=p.targets && p.snaps>=p.rushAtt));
  }
}

{
  const game = financialGame();
  const team = game.teams[0];
  const roster = teamRoster(game,0).filter(isActiveRoster);
  const offense:Position[] = ["QB","RB","WR","TE","OT","OG","C"];
  const defense:Position[] = ["EDGE","DT","LB","CB","S"];
  const starters = {} as Record<Position,Player[]>;
  for (const pos of [...offense,...defense]) {
    starters[pos] = roster.filter(p=>p.pos===pos);
    team.depthChart[pos] = starters[pos].map(p=>p.id);
  }
  const out = new Set<number>();
  const next = rotation({team,roster,out,starters},1);
  const seen = new Set<number>();
  for (let i=0;i<80;i++) {
    if (i===40) out.add(starters.WR[0].id);
    const heavy = i%4===1;
    for (const positions of [offense,defense]) {
      const attack = positions===offense;
      const unit = next(attack,positions,heavy,i>=75,.65);
      const players = positions.flatMap(pos=>unit[pos]);
      assert.equal(players.length,11);
      assert.equal(new Set(players.map(p=>p.id)).size,11);
      for (const p of players) {
        assert.ok(!out.has(p.id));
        seen.add(p.id);
      }
      assert.equal(attack ? unit.TE.length : unit.LB.length,(attack ? 1 : 2)+Number(heavy));
      if (attack && i>=75) assert.equal(unit.QB[0],starters.QB[1]);
    }
  }
  for (const pos of ["TE","OT","EDGE"] as const) {
    assert.ok(starters[pos].slice(STARTERS[pos]).some(p=>seen.has(p.id)));
  }
  const p = starters.OT[0];
  p.draftClassSeason = game.season;
  const holds = [1,2,3,4,5,6,7].map(round=>{
    p.draftedRound = round;
    return draftCapitalHold(p,game.season,2);
  });
  assert.ok(holds.every((h,i)=>h>0 && (!i || h<holds[i-1])));
  assert.equal(draftCapitalHold(p,game.season+3,2),0);

  for (const q of roster) {q.pot=q.ovr; q.peakAge=35;}
  const [blocked,open,reserve] = [starters.QB[1],starters.C[0],starters.OT[0]];
  for (const q of [blocked,open,reserve]) {q.age=22;q.ovr=70;q.pot=85;}
  for (const q of starters.C.slice(1)) q.ovr=60;
  starters.QB[0].ovr=88;
  reserve.status="ir";
  const focus = cpuDevelopmentFocus(game,team.id);
  assert.equal(focus[0],open.id);
  assert.ok(!focus.includes(reserve.id));
}

{
  const game = financialGame();
  for (let team=0;team<10;team++) {
    for (const p of teamRoster(game,team).slice(0,5)) {
      p.stats = [{...blankSeasonLine(game.season,team),games:16}];
      p.teamId = 31;
      p.yearsPro = 4;
      p.draftClassSeason = game.season-4;
      p.contract = makeContract(new Rng(1),15_000_000,4,game.season,2);
    }
  }
  const awards = computeCompensatoryAwards(game);
  assert.equal(awards.length,32);
  for (const t of game.teams) assert.ok(awards.filter(a=>a.teamId===t.id).length<=4);
}

import { depthList, markDepthManual } from "../core/generate";
import { veteranContinuity } from "../core/offseason/contracts";

{
  const game = financialGame();
  for (const team of [game.teams[0],game.teams[id]]) {
    const room = teamRoster(game,team.id).filter(p=>p.pos==="WR");
    for (const p of room) {
      Object.assign(p,{age:29,ovr:60,pot:60,status:undefined,injuryWeeks:0});
    }
    const [one,two,three,older,prospect] = room;
    one.ovr=85; two.ovr=81; three.ovr=78; older.ovr=72;
    Object.assign(prospect,{age:22,yearsPro:0,ovr:69,pot:81,peakAge:27});
    const order = depthList(game,team,"WR");
    assert.deepEqual(order.slice(0,3),[one,two,three]);
    assert.equal(order[3],team.id===id ? older : prospect);
    prospect.injuryWeeks=1;
    assert.equal(depthList(game,team,"WR")[3],older);
    prospect.injuryWeeks=0;
    prospect.ovr=65;
    assert.equal(depthList(game,team,"WR")[3],older);
    prospect.ovr=69;
    team.depthChart.WR=room.map(p=>p.id);
    markDepthManual(team,"WR");
    assert.deepEqual(depthList(game,team,"WR"),room);
  }
}

{
  const game = financialGame();
  const team = game.teams[0];
  const roster = teamRoster(game,team.id).filter(isActiveRoster);
  const starters = {} as Record<Position,Player[]>;
  for (const pos of ["S","OT","OG","C"] as const) {
    const room = roster.filter(p=>p.pos===pos);
    starters[pos]=room;
    team.depthChart[pos]=room.map(p=>p.id);
    for (const p of room) Object.assign(p,{age:29,ovr:78,pot:78,injuryWeeks:0});
  }
  const safety = starters.S[2], tackle = starters.OT[2];
  const seasonWork = (age:number) => {
    for (const p of [safety,tackle]) Object.assign(p,{age,peakAge:28,ovr:74,pot:84,yearsPro:0});
    let coverage=0, protection=0;
    for (let i=0;i<17;i++) {
      const next = rotation({team,roster,starters,out:new Set()},i);
      for (let j=0;j<62;j++) {
        const ol = next(true,["OT","OG","C"],false,false,.65);
        const defense = next(false,["S"],false,false,0);
        if (defense.S.includes(safety)) coverage++;
        if (ol.OT.includes(tackle)) protection++;
        const backups = (["OT","OG","C"] as const).flatMap(pos=>
          ol[pos].filter(p=>starters[pos].indexOf(p)>=STARTERS[pos]));
        assert.ok(backups.length<=1);
      }
    }
    return [coverage,protection];
  };
  const normal = seasonWork(29), earned = seasonWork(22);
  for (const [i,snaps] of earned.entries()) {
    assert.ok(snaps>=300 && snaps<700 && snaps>normal[i]);
  }
}

{
  const game = financialGame();
  const [vet,young] = teamRoster(game,0).filter(p=>p.pos==="TE" && isActiveRoster(p));
  Object.assign(vet,{age:30,ovr:78,injuryWeeks:0,stats:[{...blankSeasonLine(game.season,0),snaps:820}]});
  Object.assign(young,{age:23,ovr:74,injuryWeeks:0,stats:[{...blankSeasonLine(game.season,0),snaps:380}]});
  const keep = () => veteranContinuity(vet,[young],game.season,"contend");
  assert.ok(keep()<1);
  young.stats[0].snaps=80;
  assert.equal(keep(),1);
  young.stats[0].snaps=380;
  young.injuryWeeks=3;
  assert.equal(keep(),1);
  young.injuryWeeks=0;
  young.contract=null;
  assert.equal(keep(),1);
  assert.equal(veteranContinuity(vet,[],game.season,"rebuild"),1);
}


{
  const club = newGame({seed:42, userTeamId:0, economyVersion:2, settings:{difficulty:preset(0)}});
  const baseline = capOutlook(club);
  assert.equal(baseline.projections.length,6);
  assert.equal(baseline.recurring + baseline.credit + baseline.current.carryover, baseline.current.space);
  assert.equal(baseline.credit,25_000_000);
  const deals = club.players.filter(p=>p.teamId===0 && p.contract);
  const contract = deals[0].contract!;
  contract.years = contract.yearsRemaining = 3;
  contract.baseSalary = [1_000_000,300_000_000,400_000_000];
  club.closingRoom = {season:club.season, amounts:club.teams.map(()=>100_000_000)};
  const before = JSON.stringify(club);
  const [first,second,third] = capOutlook(club).projections;
  assert.equal(first.carryIn,100_000_000);
  assert.ok(first.baseRoom < 0);
  assert.equal(first.available,first.baseRoom+125_000_000);
  assert.equal(second.carryIn,Math.max(0,100_000_000+first.baseRoom));
  assert.ok(second.available < 0);
  assert.equal(third.carryIn,0);
  assert.equal(JSON.stringify(club),before);
  console.log("PASS projected shortfalls, locked carryover, assistance and read-only forecast");
}

{
  const june = newGame({seed:42,userTeamId:0,economyVersion:2,settings:{difficulty:preset(2)}});
  june.phase = "offseason-fa";
  june.teams[0].juneHolds = [{playerId:12345,hit:7_000_000,bonus:1_000_000,deferred:3_000_000}];
  const held = capOutlook(june);
  openJuneWindow(june);
  const released = capOutlook(june);
  assert.equal(held.allCharges-released.allCharges,6_000_000);
  assert.equal(held.projections[0].carryIn,released.projections[0].carryIn);
  assert.equal(held.projections[0].dead,released.projections[0].dead);
  assert.equal(held.projections[0].available,released.projections[0].available);
  console.log("PASS June hold relief and deferred dead money line up across release");
}

import { faPool } from "../core/offseason/freeAgency";
import { userVeteranView } from "../core/scouting";
import { retentionTest, spendingPace } from "./rosterHorizon";
import { compareTerms, lowRoomWarning, manualTerms, plannedBids, roomReport, termGuidance } from "./marketReview";
import { bidStanding, carryPlan, previewCarryBids } from "./carryPlan";
{
  const game = financialGame();
  assert.equal(carryPlan(game),null);
  for (let i=0; i<55 && game.phase !== "offseason-recap"; i++) advance(game);
  assert.equal(game.phase,"offseason-recap");
  advanceOffseason(game);
  advanceOffseason(game);
  const team = game.teams[game.userTeamId];
  team.capCarryover = 0;
  assert.equal(carryPlan(game),null);
  team.capCarryover = 300_000_000;
  const before = JSON.stringify(game);
  assert.equal(carryPlan({...game,economyVersion:1}),null);
  assert.equal(carryPlan({...game,economyVersion:undefined}),null);
  const plan = carryPlan(game)!;
  assert.ok(plan.offers.length && plan.offers.length <= 6);
  assert.ok(plan.spent <= plan.budget && plan.budget <= team.capCarryover);
  assert.equal(JSON.stringify(game),before);
  const bids = userBids(plan.state);
  assert.equal(bids.length, plan.offers.length);
  for (const {player,apy,rivals} of plan.offers) {
    const ask = askingPrice(game,player);
    assert.ok(apy >= ask && apy <= Math.round(ask * 1.20));
    if (!rivals) assert.equal(apy,ask);
  }
  const expanded = structuredClone(game);
  expanded.teams[id].capCarryover = 1;
  for (const p of teamRoster(expanded,id)) if (p.pos === "QB") p.ovr = 50;
  const available = carryPlan(expanded,"flexible","available")!;
  assert.ok(available.budget > available.carryBudget && available.spent <= available.budget);
  assert.equal(available.offers[0].player.pos,"QB");
  assert.equal(available.priorityId,available.offers[0].player.id);
  const bestQB = Math.max(...faPool(expanded)
    .filter(p=>p.pos==="QB" && p.age<=34 && askingPrice(expanded,p)<=available.budget)
    .map(p=>userVeteranView(expanded,p).ovr));
  assert.equal(userVeteranView(expanded,available.offers[0].player).ovr,bestQB);
  const ordinary = carryPlan(expanded,"flexible","available",false)!;
  assert.equal(ordinary.priorityId,available.priorityId);
  for (const o of available.offers) if (o.preferredOver) {
    assert.notEqual(o.player.pos,"QB");
    assert.equal(o.player.pos,o.preferredOver.pos);
    assert.ok(userVeteranView(expanded,o.player).ovr>=userVeteranView(expanded,o.preferredOver).ovr-3);
    assert.ok(o.player.age<=o.preferredOver.age+2);
    assert.doesNotMatch(bidStanding(expanded,o.player,o.years,o.apy),/^Trails/);
  }
  expanded.teams[id].capCarryover = 0;
  assert.ok(carryPlan(expanded,"flexible","available")!.offers.length);
  assert.equal(carryPlan(expanded),null);
  assert.equal(userBids(expanded).length,0);
  const priority = available.offers[0];
  assert.ok(placeUserBid(expanded,priority.player.id,1,priority.apy).ok);
  expanded.teams[id].capCarryover = 300_000_000;
  const remaining = carryPlan(expanded,"flexible","available")!;
  assert.equal(remaining.priorityId,null);
  assert.ok(remaining.offers.every(o => o.player.pos !== "QB"));
  assert.equal(remaining.carryBudget,Math.min(remaining.available,300_000_000-capOutlook(expanded).pending));
  // A repeated surplus expands the review only for this GM at this club.
  const rebuild = structuredClone(game);
  const close = rebuild.history.at(-1)!;
  assert.equal(typeof close.gmUnusedShare,"number");
  close.gmUnusedShare = .25;
  const previous = {...close,season:close.season-1};
  rebuild.history.unshift(previous);
  for (const p of teamRoster(rebuild,id)) if (p.pos==="WR") p.ovr=55;
  const receivers = rebuild.players.filter(p=>p.teamId===null && !p.retired && !p.prospect && p.pos==="WR").slice(0,4);
  for (const p of receivers) { p.ovr=94; p.age=26; }
  const original = JSON.stringify(rebuild);
  const broad = carryPlan(rebuild,"oneYear","available")!;
  assert.equal(broad.streak,2);
  assert.ok(broad.persistent && broad.offers.length>6);
  assert.equal(broad.offers.filter(o=>o.player.pos==="WR").length,3);
  assert.equal(new Set(broad.offers.map(o=>o.player.pos+o.slot)).size,broad.offers.length);
  assert.ok(broad.spent<=broad.budget && broad.offers.every(o=>o.years===1));
  const ids = broad.offers.flatMap(o=>o.alternative ? [o.player.id,o.alternative.player.id] : [o.player.id]);
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(previewCarryBids(rebuild,broad.offers.map(o=>o.alternative ?? o)));
  assert.equal(JSON.stringify(rebuild),original);
  const wr = broad.offers.find(o=>o.player.pos==="WR")!;
  const partial = previewCarryBids(rebuild,[wr])!;
  const more = carryPlan(partial,"oneYear","available")!;
  assert.equal(more.offers.filter(o=>o.player.pos==="WR").length,2);
  assert.ok(more.offers.every(o=>o.player.id!==wr.player.id && o.alternative?.player.id!==wr.player.id));
  assert.deepEqual(userBids(more.state).find(b=>b.playerId===wr.player.id),userBids(partial)[0]);
  const row = {key:0,name:"Won",pos:"WR" as const,ovr:"80",team:"BOS",years:1,apy:wr.apy};
  rebuild.fa!.results = [{round:1,signings:[],won:[row],lost:[{...row,name:"Missed"}]}];
  const late = structuredClone(rebuild);
  late.fa!.round=2;
  late.fa!.bids=[];
  for(const p of teamRoster(late,id)) p.ovr=94;
  for(const p of teamRoster(late,id).filter(p=>p.pos==="RB").slice(1)) p.ovr=50;
  for(const p of late.players) if(p.teamId===null && p.pos==="RB") {p.age=26;p.ovr=72;}
  const help = carryPlan(late,"oneYear","available")!;
  const depth = help.offers.filter(o=>o.rotation);
  assert.ok(depth.length<=2 && depth.some(o=>o.player.pos==="RB" && o.slot===2));
  assert.ok(depth.every(o=>o.years===1 && !o.rivals && o.apy===askingPrice(late,o.player)));
  assert.ok(help.spent+help.cushion<=help.budget);
  late.fa!.round=1;
  assert.ok(!carryPlan(late,"oneYear","available")?.offers.some(o=>o.rotation));
  const recovery = carryPlan(rebuild,"oneYear","available")!;
  assert.equal(recovery.offers.filter(o=>o.missed==="Missed").length,1);
  assert.equal(carryPlan(rebuild,"oneYear","carry")!.wide,true);
  previous.gmTeamId = (id+1)%32;
  assert.equal(carryPlan(rebuild,"oneYear","available")!.streak,1);
  delete close.gmUnusedShare;
  assert.equal(carryPlan(rebuild,"oneYear","available")!.streak,0);
  const mixed = carryPlan(game,"flexible")!;
  assert.ok(mixed.offers.some(o=>o.years>1));
  // No recurring room next year. The old three/two-year attempts must
  // disappear completely before retrying an affordable one-year deal.
  const tightFuture = structuredClone(game);
  const book = tightFuture.teams[id];
  book.rolloverDeadPending = (book.rolloverDeadPending ?? 0) + capOutlook(tightFuture).projections[0].baseRoom;
  assert.equal(capOutlook(tightFuture).projections[0].baseRoom,0);
  const reduced = carryPlan(tightFuture,"flexible")!;
  assert.ok(reduced.offers.every(o=>o.years===1));
  assert.ok(mixed.offers.some(o=>o.years>1 && reduced.offers.some(r=>r.player.id===o.player.id)));
  assert.deepEqual(userBids(reduced.state),userBids(previewCarryBids(tightFuture,reduced.offers)!));
  assert.equal(userBids(reduced.state).length,reduced.offers.length);
  assert.equal(userBids(tightFuture).length,0);
  const blockedTerms = compareTerms(tightFuture,reduced.offers[0],reduced.offers,reduced.budget,reduced.cushion);
  assert.equal(blockedTerms[0].reason,null);
  assert.ok(blockedTerms.slice(1).every(q=>q.reason));
  const market = carryPlan(game,"flexible","available")!;
  const signed = plannedBids(game,market.offers,market.budget,market.cushion)!;
  assert.deepEqual(userBids(signed),userBids(market.state));
  const room = roomReport(signed);
  assert.equal(room.afterBids,room.base+room.bank+room.credit);
  assert.equal(room.pending,market.spent);
  assert.equal(roomReport(rebuild).missed,1);
  assert.equal(roomReport(rebuild).won,1);
  assert.equal(plannedBids(game,market.offers,market.spent-1,market.cushion),null);
  for (const target of market.offers) {
    const {player,apy,years} = target;
    const rows = compareTerms(game,target,market.offers,market.budget,market.cushion);
    assert.equal(rows[years-1].reason,null);
    const manual = manualTerms(game,player,apy);
    for (const row of rows) {
      assert.equal(row.total,apy*row.years);
      assert.equal(row.standing,bidStanding(game,player,row.years,apy));
      assert.equal(row.guaranteed,manual[row.years-1].guaranteed);
      if (!row.reason) {
        const trial = previewCarryBids(game,market.offers.map(o=>o===target ? {...o,...row} : o))!;
        const actual = userBids(trial).find(b=>b.playerId===player.id)!;
        assert.equal(actual.years,row.years);
        assert.equal(bidCapHit(trial,actual),row.hit);
      }
    }
  }
  assert.equal(JSON.stringify(game),before);
  console.log("PASS competitive term previews, full-basket limits and room accounting");
  const checked = carryPlan(game,"oneYear","available")!;
  assert.ok(checked.offers.every(o=>o.years===1));
  let testedOverride = false;
  for (const offer of checked.offers) {
    const quotes = compareTerms(game,offer,checked.offers,checked.budget,checked.cushion);
    const hint = termGuidance(game,offer,checked.offers,checked.budget,checked.cushion);
    const winner = quotes[0].standing.startsWith("Trails ") && quotes.find(q=>!q.reason && q.standing==="Leading");
    assert.equal(hint?.years,winner ? winner.years : undefined);
    assert.equal(termGuidance(game,offer,[],checked.budget,checked.cushion),null);
    if (winner && hint) {
      testedOverride = true;
      for (const quote of quotes.slice(1)) {
        assert.equal(quote.reason,null);
        const offers = checked.offers.map(o=>o===offer ? {...o,years:quote.years,hit:quote.hit} : o);
        const board = plannedBids(game,offers,checked.budget,checked.cushion)!;
        assert.deepEqual(userBids(board).filter(b=>b.years>1).map(b=>[b.playerId,b.years]),
          [[offer.player.id,quote.years]]);
        const underfunded = checked.spent-offer.hit+quote.hit-1;
        assert.equal(plannedBids(game,offers,underfunded,checked.cushion),null);
        assert.ok(compareTerms(game,offer,checked.offers,underfunded,checked.cushion)[quote.years-1].reason);
        assert.equal(plannedBids(tightFuture,offers,checked.budget,checked.cushion),null);
      }
      assert.equal(termGuidance(game,offer,checked.offers,0,checked.cushion),null);
      assert.equal(termGuidance(tightFuture,offer,checked.offers,checked.budget,checked.cushion),null);
      const trial = previewCarryBids(game,checked.offers.map(o=>o===offer ? {...o,...winner} : o))!;
      assert.equal(hint.room,capOutlook(trial).projections[0].baseRoom);
      assert.equal(hint.extra,winner.guaranteed-quotes[0].guaranteed);
    }
  }
  assert.ok(testedOverride, "a trailing one-year bid can take the lead with a longer term");

  const tight = structuredClone(checked.state);
  const {current,credit,allCharges,pending,fill} = capOutlook(tight);
  const cap = current.cap;
  assert.ok(pending>0 && fill>0);
  assert.equal(lowRoomWarning(tight),null);
  tight.teams[id].deadCap += cap + current.carryover + credit - allCharges - pending - fill - cap*.05;
  assert.equal(lowRoomWarning(tight),null);
  tight.teams[id].deadCap++;
  const remainingRoom = cap*.05-1;
  assert.deepEqual(lowRoomWarning(tight),{room:remainingRoom,cap,pct:100*remainingRoom/cap});
  console.log("PASS selective term overrides and low-room threshold");
  const mixedBids = userBids(mixed.state);
  assert.equal(mixed.spent,mixedBids.reduce((sum,b)=>sum+bidCapHit(game,b),0));
  assert.deepEqual(previewCarryBids(game,mixed.offers)?.fa.bids,mixed.state.fa!.bids);
  assert.equal(previewCarryBids(mixed.state,mixed.offers),null);
  const forecast = capOutlook(mixed.state);
  for (const [i,r] of forecast.projections.entries()) {
    for (const group of r.positions) {
      const baseline = capOutlook(game).projections[i].positions.find(g=>g.pos===group.pos)!;
      assert.equal(group.signed-baseline.signed,mixed.offers.filter(o=>o.player.pos===group.pos && o.years>i+1).length);
    }
  }
  const scenarios = retentionTest(forecast);
  assert.equal(scenarios.length,3);
  assert.ok(scenarios.every((r,i)=>r.left<=forecast.projections[i].available));
  const example = forecast.projections[0];
  const test = retentionTest({...forecast,credit:0,projections:[0,1,2].map(i=>({...example,
    vacancies:1,baseRoom:2_000_000,carryIn:5_000_000,
    starters:i===0?[{p:game.players[0],cost:5_795_000}]:[],
  }))});
  assert.deepEqual(test.map(r=>r.left),[2_000_000,-1_000_000,-3_000_000]);
  const pace = spendingPace({...forecast,current:{...forecast.current,carryover:5_000_000},
    allCharges:forecast.current.cap,pending:3_000_000,fill:1_000_000});
  assert.deepEqual(pace,{base:-4_000_000,draw:4_000_000});
  assert.equal(JSON.stringify(game),before);
  console.log("PASS contract guidance, positional coverage, carryover draw and three-year retention");
  const longest = Math.max(...mixed.offers.map(o=>o.years));
  assert.ok(forecast.projections.every((r,i)=>r.available>=mixed.cushion && (i>=longest-1 || r.baseRoom>=mixed.cushion)));
  const swaps = mixed.offers.map(o=>o.alternative ?? o);
  assert.ok(mixed.offers.some(o=>o.alternative));
  const alternate = previewCarryBids(game,swaps)!;
  assert.equal(userBids(alternate).length,swaps.length);
  assert.ok(capOutlook(alternate).pending <= mixed.spent);
  for (const o of mixed.offers) {
    if (!o.alternative) continue;
    assert.equal(o.player.pos,o.alternative.player.pos);
    assert.ok(o.alternative.hit<=o.hit && o.alternative.rivals<=o.rivals);
  }
  assert.equal(JSON.stringify(game),before);
  const next = structuredClone(mixed.state);
  runFaWave(next,next.fa!.round);
  const lost = next.fa!.results!.at(-1)!.lost;
  const follow = carryPlan(next,"flexible");
  assert.ok(follow?.offers.some(o=>lost.some(l=>l.name===o.missed && l.pos===o.player.pos)));
  console.log("PASS mixed terms, fallback swaps and next-wave recovery");
  const inflated = structuredClone(game);
  for(const b of inflated.fa!.bids) { b.apy *= 2; b.totalValue *= 2; }
  assert.deepEqual(carryPlan(inflated)!.offers,plan.offers,"same competition and jobs, no matching a hidden clearing price");
  assert.equal(bids.reduce((a,b)=>a+b.apy,0),plan.spent);
  assert.ok(bids.every(b=>b.years===1));
  assert.ok(capOutlook(plan.state).projections.every(row=>row.available>=plan.cushion));
  for(const {player,apy} of plan.offers) assert.ok(placeUserBid(game,player.id,1,apy).ok);
  assert.deepEqual(game.fa!.bids,plan.state.fa!.bids);
  const extra = carryPlan(game);
  if(extra) for(const bid of bids) assert.deepEqual(userBids(extra.state).find(b=>b.playerId===bid.playerId),bid);
  team.deadCap += 1_000_000_000;
  assert.equal(carryPlan(game),null);
  game.fa!.complete = true;
  assert.equal(carryPlan(game),null);
  console.log("PASS optional carryover plan, preserved bids, one-year limits and reserves");
}

import { renewalBudget, renewalDecision } from "./renewalBudget";
import { LEAGUE_MINIMUM, ROSTER_LIMIT } from "../core/types";
{
  const game = financialGame();
  game.phase = "offseason-tag";
  const roster = teamRoster(game,id).filter(isActiveRoster);
  for (const p of roster) p.contract = makeContract(new Rng(1),LEAGUE_MINIMUM,1,game.season,0);
  const first = renewalBudget(game);
  assert.equal(first.signed,0);
  assert.ok(first.picks > 0);
  assert.equal(first.open,ROSTER_LIMIT-first.picks);
  assert.equal(first.kickoff,tagWindowCap(game,id).space-first.bill-first.open*LEAGUE_MINIMUM);
  roster[0].contract!.startsNextLeagueYear = true;
  const next = renewalBudget(game);
  const rb = roster.filter(p=>p.pos==="RB");
  for (const p of rb.slice(0,2)) p.contract = makeContract(new Rng(2),LEAGUE_MINIMUM,1,game.season,0);
  rb[0].ovr=90;
  rb[1].ovr=73;
  rb[0].contract!.startsNextLeagueYear=true;
  rb[1].contract=makeContract(new Rng(2),12_000_000,1,game.season,0);
  rb[1].contract.startsNextLeagueYear=true;
  const prior = structuredClone(game);
  delete prior.players.find(p=>p.id===rb[1].id)!.contract!.startsNextLeagueYear;
  assert.equal(renewalDecision(prior,game,rb[1].id).reason,"depth");
  rb[1].ovr=94;
  assert.ok(renewalDecision(prior,game,rb[1].id).recommend);
  game.teams[id].rolloverDeadPending = (game.teams[id].rolloverDeadPending ?? 0) + renewalBudget(game).remaining + 1;
  prior.teams[id].rolloverDeadPending = game.teams[id].rolloverDeadPending;
  assert.equal(renewalDecision(prior,game,rb[1].id).reason,"reserve");
  assert.equal(next.signed,1);
  assert.equal(next.fill,first.fill-LEAGUE_MINIMUM);
  assert.equal(next.remaining,next.kickoff-Math.round(tagWindowCap(game,id).cap*.05));
}
