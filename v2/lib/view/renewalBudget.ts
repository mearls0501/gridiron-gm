import { currentCap, isActiveRoster, teamRoster } from "../core/select";
import { projectedRookieBill, transactionContract } from "../core/offseason/contracts";
import { capOutlook } from "./capOutlook";
import { STARTERS, LEAGUE_MINIMUM, ROSTER_LIMIT, type GameState } from "../core/types";

// At re-signing the live roster still includes players about to walk.
// Charge every pick once and only reserve minimums for the remaining jobs.
export function renewalBudget(state: GameState) {
  const id = state.userTeamId;
  const cap = currentCap(state,id);
  const signed = teamRoster(state,id).filter(p => isActiveRoster(p) && transactionContract(state,p)).length;
  const {picks,bill} = projectedRookieBill(state,id);
  const open = Math.max(0,ROSTER_LIMIT - signed - picks);
  const fill = open * LEAGUE_MINIMUM;
  const cushion = Math.round(cap.cap * .05);
  const kickoff = cap.space - bill - fill;
  return {signed,picks,bill,open,fill,cushion,kickoff,remaining:kickoff-cushion};
}

// Compare the exact proposal against letting the contract expire. A low
// balance that the move improves is not a reason to reject the move.
export function renewalDecision(before: GameState, after: GameState, playerId: number) {
  const prior = renewalBudget(before);
  const budget = renewalBudget(after);
  const cost = prior.kickoff - budget.kickoff;
  const player = after.players.find(p=>p.id===playerId);
  const ahead = player ? teamRoster(after,after.userTeamId).filter(p=>
    p.id!==playerId && p.pos===player.pos && isActiveRoster(p) && transactionContract(after,p) &&
    p.ovr>=player.ovr).length : 0;
  const depth = !!player && ahead >= STARTERS[player.pos];
  const base = capOutlook(before).projections;
  const risk = capOutlook(after).projections.find((r,i)=>
    r.baseRoom < 0 && r.baseRoom < (base[i]?.baseRoom ?? 0) && r.available < .05*r.cap);
  const reason = cost>0 && budget.remaining<0 ? "reserve" :
    risk ? "future" : depth && cost>budget.cushion/2 ? "depth" : null;
  return {budget,prior,cost,depth,risk,reason,recommend:reason===null};
}
