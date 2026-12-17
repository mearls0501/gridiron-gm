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
import { placeUserBid, previewUserBid } from "../core/offseason/freeAgency";
import { expireContracts, askingPrice, fifthYearOptionSalary, officeExtensionTerms, applyFranchiseTag, applyTagExtension, extensionResponse, optionRoom, tagWindowCap } from "../core/offseason/contracts";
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
assert.equal(extensionResponse(den,id,lb),"market");
runRecap(den);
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
