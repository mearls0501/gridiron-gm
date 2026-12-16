import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { preset } from "../core/difficulty";
import { Rng } from "../core/rng";
import { capHit, teamCap } from "../core/select";
import { expireContracts, extensionResponse, submitOfficeOffer, tagWindowCap } from "../core/offseason/contracts";
import { hireCoach, tickCoachContracts, runCoachCarousel } from "../core/coaches";
import { executeTrade, generateUserOffers, proposeFromUser, incomingOffersOnTheTable } from "../core/trades";
import { pickCeilingRead } from "./tradeRead";
import { planContractProposal } from "./contractProposal";

const id = 12;
const base = newGame({seed:2095580268,userTeamId:id,settings:{difficulty:preset(2)}});
assert.equal(base.teams[id].abbr,"DEN");
const s = structuredClone(base);
const room = teamCap(s,id).space;
const players = s.players.filter(p => p.teamId === id && p.contract).sort((a,b) => capHit(b.contract)-capHit(a.contract));
let signed = 0;
for (const p of players) {
  const response = extensionResponse(s,id,p);
  if (response === "market") continue;
  const old = p.contract!;
  const result = submitOfficeOffer(s,id,p.id,false,response === "counter");
  assert.ok(result.ok,result.message);
  const next = p.contract!;
  assert.equal(teamCap(s,id).space,room);
  assert.equal(next.signingBonus,old.signingBonus);
  assert.deepEqual(next.baseSalary.slice(0,old.yearsRemaining),old.baseSalary);
  assert.ok(next.yearsRemaining > old.yearsRemaining && next.guaranteedYears >= old.guaranteedYears);
  assert.equal(next.years - next.yearsRemaining,old.years - old.yearsRemaining);
  if (++signed === 8) break;
}
assert.equal(signed,8);
console.log("Eight extensions, room before and after",room,teamCap(s,id).space);
for (const phase of ["regular","playoffs","offseason-recap","offseason-tag","offseason-fa","offseason-final"] as const) {
  const st = structuredClone(base);
  st.phase = phase;
  st.week = 8;
  const player = st.players.find(p => p.id === players[0].id)!;
  const before = player.contract!;
  const plan = planContractProposal(st,"meet-asking",player.id);
  assert.ok(plan.ok && plan.state && plan.after,plan.message);
  assert.equal(plan.roomBefore,plan.roomAfter);
  assert.equal(plan.after.guaranteedYears,before.guaranteedYears);
  assert.equal(plan.state.teams[id].salaryPaidOut,st.teams[id].salaryPaidOut);
  const reload = JSON.parse(JSON.stringify(plan.state));
  const years = plan.after.yearsRemaining;
  if (phase === "offseason-tag") assert.equal(tagWindowCap(reload,id).space,plan.roomAfter);
  expireContracts(reload);
  const rolled = reload.players.find((p: {id:number}) => p.id === player.id).contract;
  assert.equal(rolled.yearsRemaining,years-1);
  assert.equal(rolled.baseSalary[0],before.baseSalary[1]);
}
{
  const st = structuredClone(base);
  st.phase = "offseason-recap";
  const team = st.teams[id];
  for (const role of ["stc","oc"] as const) {
    delete team.coaches![role];
    const coach = st.coachMarket!.find(c => c.role === role)!;
    assert.ok(hireCoach(st,id,coach.id,role).ok);
  }
  const coach = team.coaches!.stc!;
  const term = coach.yearsRemaining;
  const oc = team.coaches!.oc;
  tickCoachContracts(st);
  runCoachCarousel(st);
  assert.equal(coach.yearsRemaining,term);
  assert.equal(team.coaches!.oc,oc);
  st.season++;
  tickCoachContracts(st);
  assert.equal(coach.yearsRemaining,term-1);
}
{
  s.phase = "regular";
  s.week = 8;
  const [offer] = generateUserOffers(s,new Rng(12));
  const reverse = proposeFromUser(s,offer.fromTeamId,offer.get,offer.give);
  assert.ok(reverse.verdict.accept && executeTrade(s,reverse.offer).ok);
  assert.ok(!s.tradeOffers!.some(o => o.id === offer.id));
  s.tradeOffers = [offer];
  assert.equal(incomingOffersOnTheTable(s).length,0);
}
{
  const st = structuredClone(base);
  st.phase = "offseason-tag";
  const partner = st.teams.find(t => t.abbr === "CIN")!.id;
  const qb = st.players.find(p => p.teamId === id && p.lastName === "Epps")!;
  const ask = (round:number) => proposeFromUser(st,partner,[{kind:"player",playerId:qb.id}],
    [{kind:"pick",originalTeamId:partner,season:st.season,round}]);
  assert.ok(ask(7).verdict.accept && !ask(6).verdict.accept);
  assert.match(pickCeilingRead(st,ask(7).offer)!,/best round/);
}
console.log("Denver extension, staff and trade checks passed");
