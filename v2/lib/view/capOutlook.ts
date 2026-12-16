import { capCredit } from "../core/difficulty";
import { marketApy } from "../core/generate";
import { capCarryoverBank, isActiveRoster, startSeason } from "../core/select";
import { GameState, salaryCap, STARTERS } from "../core/types";
import { chargeSchedule } from "./contractProposal";
import { leagueYear } from "./leagueYear";
import { screenCap, screenCapHit, screenContract } from "./resignStep";

export function capOutlook(state: GameState) {
  const id = state.userTeamId;
  const team = state.teams[id];
  const year = leagueYear(state);
  const current = screenCap(state);
  const credit = capCredit(state,id);
  const first = startSeason(state);
  const signed = state.players.filter(p => p.teamId === id && !p.retired && !p.prospect);
  const allCharges = signed.reduce((sum,p) => sum + screenCapHit(state,p), current.dead + current.paidOut);
  const carry = capCarryoverBank(current.cap + current.carryover - allCharges, current.cap);
  const rows = signed.map(p => {
    const deal = screenContract(state,p);
    // The tag desk already rolled the deal into the displayed year.
    const charges = chargeSchedule(deal, {season:year, phase:"preseason"});
    return {p, charges};
  });
  const projections = [1,2].map(offset => {
    const season = year + offset;
    const cap = salaryCap(state.season + offset,first);
    let salaries = 0, dead = 0;
    const starters = [];
    for (const {p,charges} of rows) {
      const line = charges.find(c => c.season === season);
      if (line?.acceleration) dead += line.cap;
      else salaries += line?.cap ?? 0;
      if (line && !line.acceleration) continue;
      if (!charges.some(c => c.season === season - 1 && !c.acceleration)) continue;
      if (!isActiveRoster(p) || !team.depthChart[p.pos].slice(0, STARTERS[p.pos]).includes(p.id)) continue;
      starters.push({p, cost:marketApy(p.ovr,p.pos,p.age, state.season + offset,first)});
    }
    starters.sort((a,b) => b.cost - a.cost);
    return {season,cap,salaries,dead,starters,room:cap + credit + (offset === 1 && state.settings?.difficulty ? carry : 0) - salaries - dead};
  });
  return {current,year,carry,credit,allCharges,projections};
}
