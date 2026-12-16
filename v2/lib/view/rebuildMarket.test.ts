import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { preset } from "../core/difficulty";
import { makeContract } from "../core/generate";
import { Rng } from "../core/rng";
import { teamCap } from "../core/select";
import { stampSeasonExpectedWins } from "../core/owner";
import { runFreeAgencyOpen } from "../core/offseason";
import {
  applyFifthYearOption, counterApy, extensionResponse, fifthYearOptionSalary,
  officeExtensionTerms, optionRoom, submitOfficeOffer,
} from "../core/offseason/contracts";
import { generateUserOffers, picksOwnedBy, proposeFromUser } from "../core/trades";
import { planContractProposal } from "./contractProposal";

const base = newGame({ seed: 2078743881, userTeamId: 4, settings: { difficulty: preset(2) } });
const id = base.userTeamId;
{
  const s = structuredClone(base);
  s.phase = "offseason-final";
  const p = s.players.find(x => x.teamId === id && x.pos === "OT")!;
  p.draftClassSeason = s.season - 2;
  p.draftedRound = 1;
  p.draftedPick = 5;
  p.contract = makeContract(new Rng(1), 5_000_000, 4, p.draftClassSeason, 2);
  p.contract.yearsRemaining = 1;
  p.contract.baseSalary = p.contract.baseSalary.slice(-1);
  s.teams[id].deadCap += teamCap(s,id).space - 300_000;
  const before = teamCap(s,id).space;
  const future = optionRoom(s,id);
  const tender = fifthYearOptionSalary(s,p);
  assert.ok(before < tender && tender < future);
  const tight = structuredClone(s);
  const other = tight.players.find(x => x.teamId === id && x.id !== p.id && x.contract!.yearsRemaining > 1)!;
  other.contract!.baseSalary[1] += future - tender + 1;
  assert.equal(optionRoom(tight,id), tender - 1);
  assert.equal(applyFifthYearOption(tight,id,p.id).ok, false);
  assert.equal(applyFifthYearOption(s,id,p.id).ok, true);
  assert.equal(teamCap(s,id).space, before);
  assert.equal(optionRoom(s,id), future - tender);
  assert.equal(p.contract.guaranteedYears, 2);
}

{
  const s = structuredClone(base);
  s.phase = "offseason-fa";
  const q = s.players.find(p => p.teamId === id && p.pos === "QB")!;
  q.age = 32;
  q.ovr = q.pot = 69;
  q.contract = makeContract(new Rng(1), 1_500_000, 1, s.season, 0);
  let legal = 0;
  for (const t of s.teams) {
    if (t.id === id) continue;
    for (const k of picksOwnedBy(s, t.id).filter(k => k.round <= 2)) {
      const result = proposeFromUser(s,t.id,[{ kind:"player", playerId:q.id }],[{ ...k, kind:"pick" }]);
      if (result.check.ok) legal++;
      assert.equal(result.verdict.accept, false);
    }
  }
  assert.ok(legal > 0);
  const offers = generateUserOffers(s, new Rng(51), 2);
  assert.ok(offers.length > 0);
  for (const o of offers) assert.ok(proposeFromUser(s,o.fromTeamId,o.get,o.give).verdict.accept);
  console.log("Rejected premium picks for the backup in", legal, "legal proposals.");
}

{
  const s = structuredClone(base);
  s.phase = "offseason-tag";
  s.season += 1;
  const players = s.players.filter(p => p.teamId === id);
  for (const p of players) {
    p.contract!.yearsRemaining = 1;
    p.contract!.baseSalary = p.contract!.baseSalary.slice(-1);
  }
  const counter = players.find(p => extensionResponse(s,id,p) === "counter" &&
    counterApy(s,id,p) > officeExtensionTerms(s,id,p).apy)!;
  const walk = players.find(p => extensionResponse(s,id,p) === "market")!;
  assert.ok(counter && walk);
  const before = JSON.stringify(s);
  assert.equal(planContractProposal(s,"offer",counter.id).ok, false);
  assert.equal(submitOfficeOffer(s,id,walk.id,true).ok, false);
  assert.equal(JSON.stringify(s), before);
  const accepted = planContractProposal(s,"counter",counter.id);
  assert.ok(accepted.ok && accepted.state);
  assert.equal(accepted.after!.apy, counterApy(s,id,counter));
  const locked = proposeFromUser(accepted.state,0,[{ kind:"player",playerId:counter.id }],[]);
  assert.match(locked.check.reason ?? "", /just extended/);
  const restored = JSON.parse(before);
  assert.equal(extensionResponse(restored,id,walk),"market");
  assert.ok(submitOfficeOffer(s,id,players.find(p => extensionResponse(s,id,p) === "accept")!.id,false).ok);
}

{
  const s = structuredClone(base);
  s.phase = "offseason-tag";
  const stars = s.teams.filter(t => t.id !== id).map(t => {
    const p = s.players.find(x => x.teamId === t.id && x.pos === "WR")!;
    p.age = 25;
    p.ovr = p.pot = 95;
    p.stats = [];
    p.contract!.yearsRemaining = 1;
    p.contract!.baseSalary = p.contract!.baseSalary.slice(-1);
    return { p, team: t.id };
  });
  runFreeAgencyOpen(s);
  const kept = stars.filter(({p,team}) => p.teamId === team);
  assert.ok(kept.length > stars.length / 2 && kept.length < stars.length);
  for (const {team} of kept) assert.ok(teamCap(s,team).space >= 0);
  console.log("Retained", kept.length, "of", stars.length, "synthetic star receivers with no stat line.");
}
{
  const s = structuredClone(base);
  s.history.push({ season: s.season - 1, championId: id, standings: [{ teamId:id, w: 10, l: 7, t: 0 }] } as typeof s.history[number]);
  stampSeasonExpectedWins(s);
  assert.equal(s.teams[id].seasonExpectedWins,10);
}
console.log("All-Pro rebuild market and option accounting passed.");
