import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { preset } from "../core/difficulty";
import { Rng } from "../core/rng";
import { advance } from "../core/season/engine";
import { advanceOffseason, isOffseason, openFaBidding, runFaWave, runRecap } from "../core/offseason";
import { captureCapCarryover, teamCap } from "../core/select";
import { placeUserBid, previewUserBid } from "../core/offseason/freeAgency";
import { askingPrice, fifthYearOptionSalary, officeExtensionTerms, applyFranchiseTag, applyTagExtension, extensionResponse, optionRoom, tagWindowCap } from "../core/offseason/contracts";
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
  advanceOffseason(s);
  assert.deepEqual(s.teams.map(t=>t.capCarryover),locked);
}
assert.equal(s.phase,"preseason");
assert.ok(checkedMarket && checkedCamp);
console.log("All 32 carryover balances unchanged from tags through kickoff",locked[id]);
