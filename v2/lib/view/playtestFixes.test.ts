import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { preset } from "../core/difficulty";
import { campQuarterbacks, chooseReserve, playPreseasonWeek } from "../core/preseason";
import { ensureCoaches, runCoachCarousel, staffReviewYear } from "../core/coaches";
import { extensionResponse, optionRoom, securityTerms } from "../core/offseason/contracts";
import { capOutlook } from "./capOutlook";
import { contractTotals, planContractProposal } from "./contractProposal";
import { userDeparture } from "./coachingCarousel";

const base = newGame({seed:42,settings:{difficulty:preset(2)}});
const id = base.userTeamId;
{
  const s = structuredClone(base);
  s.phase = "offseason-final";
  const room = campQuarterbacks(s);
  while (room.length < 4) {
    const player = s.players.find(p => p.teamId !== id && p.pos === "QB" && !p.prospect && !p.retired)!;
    player.teamId = id;
    s.teams[id].depthChart.QB.push(player.id);
    room.push(player);
  }
  const custom = structuredClone(s);
  const order = campQuarterbacks(s);
  chooseReserve(custom,order[3].id);
  for (const club of [s,custom]) {
    assert.equal(capOutlook(club).projections[0].room,optionRoom(club,id));
    playPreseasonWeek(club);
    const snaps = order.map(p => club.preseason!.camp[p.id]?.snaps ?? 0);
    console.log("QB snaps",snaps);
    assert.ok(snaps[1] > 0 && snaps[club === s ? 2 : 3] > 0);
    assert.equal(club.preseason?.firstReserveId,undefined);
    assert.equal(club.rngState,base.rngState);
  }
}
{
  const s = structuredClone(base);
  s.phase = "offseason-recap";
  assert.equal(staffReviewYear(s),s.season);
  s.phase = "offseason-tag";
  assert.equal(staffReviewYear(s),s.season+1);
  ensureCoaches(s);
  const oc = s.teams[id].coaches!.oc!;
  oc.offense = 84;
  oc.hiredSeason = s.season;
  for (const team of s.teams) if (team.id !== id) delete team.coaches!.hc;
  let promotions = 0;
  for (let seed=1; seed<=12; seed++) {
    const league = structuredClone(s);
    league.seed = seed;
    const event = runCoachCarousel(league).find(e => e.kind === "poach");
    if (event) {
      promotions++;
      assert.ok(userDeparture(league).includes(league.teams[event.teamId].city));
    }
    assert.equal(league.rngState,s.rngState);
  }
  assert.ok(promotions > 0 && promotions < 12);
  console.log("First-year OC promotions across 12 vacancy stress tests",promotions);
}
{
  const s = structuredClone(base);
  s.phase = "offseason-tag";
  const counts = {accept:0,counter:0,market:0};
  let verified = false;
  for (const t of s.teams) {
    s.userTeamId = t.id;
    for (const p of s.players.filter(p => p.teamId === t.id && p.contract?.yearsRemaining === 1)) {
      const response = extensionResponse(s,t.id,p);
      counts[response]++;
      if (response === "market") assert.equal(securityTerms(s,t.id,p),null);
      if (verified || !securityTerms(s,t.id,p)) continue;
      const secured = planContractProposal(s,"security",p.id);
      const counter = planContractProposal(s,"counter",p.id);
      if (!secured.ok || !counter.ok) continue;
      assert.ok(contractTotals(secured.after)!.guaranteed > contractTotals(counter.after)!.guaranteed);
      assert.equal(secured.after!.guaranteedYears,Math.max(2,counter.after!.guaranteedYears+1));
      assert.equal(p.contract!.yearsRemaining,1);
      verified = true;
    }
  }
  assert.ok(verified && counts.market && counts.counter && counts.accept);
  console.log("Expiring contracts, 32 clubs",counts);
}
