import { askingPrice, projectedRoomAfterRookies } from "../core/offseason/contracts";
import { faPool, liveBids, placeUserBid, userBids } from "../core/offseason/freeAgency";
import { isActiveRoster, teamRoster } from "../core/select";
import { userVeteranView } from "../core/scouting";
import { STARTERS, type GameState, type Player } from "../core/types";
import { capOutlook } from "./capOutlook";


// A one-wave proposal only. Cash settlements, difficulty credits and the
// underlying rollover rules are independent of the GM's spending decisions.
export function carryPlan(state: GameState) {
  if (state.economyVersion !== 2 || state.phase !== "offseason-fa" || !state.fa?.round || state.fa.complete) return null;
  const o = capOutlook(state);
  const rookie = projectedRoomAfterRookies(state);
  // Keep both draft and depth reserves, plus 5% for in-season replacements.
  // Do not consume bank needed for already scheduled future charges.
  const cushion = Math.round(o.current.cap * .05);
  const budget = Math.max(0, Math.min(o.current.carryover,
    rookie.roomAfter - o.pending - o.fill - cushion,
    o.current.cap + o.current.carryover - o.allCharges - o.pending - o.fill - rookie.bill - cushion,
    ...o.projections.map(r => r.available - cushion - rookie.bill)));
  if (!budget) return null;

  const copy = structuredClone(state);
  const interest = new Map<number,number>();
  for (const b of liveBids(state)) if (b.teamId !== state.userTeamId)
    interest.set(b.playerId,(interest.get(b.playerId) ?? 0)+1);
  const roster = teamRoster(state,state.userTeamId).filter(isActiveRoster);
  const pending = new Set(userBids(state).map(b => b.playerId));
  const covered = new Set(state.players.filter(p => pending.has(p.id)).map(p => p.pos));
  const offers: {player: Player; apy: number; vacancy: boolean; rivals: number}[] = [];
  let spent = 0;
  const grade = (p: Player) => userVeteranView(state,p).ovr;
  for (const player of faPool(state)) {
    const pos = player.pos;
    if (covered.has(pos) || player.age > 34 || grade(player) < 68) continue;
    const starters = roster.filter(p => p.pos === pos).sort((a,b) => grade(b)-grade(a));
    const incumbent = starters[STARTERS[pos]-1];
    if (incumbent && grade(player) < grade(incumbent)+3) continue;
    const ask = askingPrice(state,player);
    if (ask > budget-spent) continue;
    // Quote the job, not the exact price that would win the auction.
    // A GM can still choose to chase a rival manually.
    const rivals = interest.get(player.id) ?? 0;
    const gain = grade(player) - (incumbent ? grade(incumbent) : 65);
    const premium = rivals ? Math.min(.20, .035 * rivals + .006 * Math.max(0,gain)) : 0;
    const apy = Math.min(Math.round(ask * (1+premium)),budget-spent);
    if (!placeUserBid(copy,player.id,1,apy).ok) continue;
    offers.push({player,apy,vacancy:!incumbent,rivals});
    spent += apy;
    covered.add(pos);
    if (offers.length === 6) break;
  }
  return {state:copy,offers,spent,budget,cushion};
}
