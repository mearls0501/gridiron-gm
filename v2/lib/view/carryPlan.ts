import { askingPrice, projectedRoomAfterRookies } from "../core/offseason/contracts";
import { faPool, placeUserBid, userBids } from "../core/offseason/freeAgency";
import { isActiveRoster, teamRoster } from "../core/select";
import { userVeteranView } from "../core/scouting";
import { STARTERS, type GameState, type Player } from "../core/types";
import { capOutlook } from "./capOutlook";
import { bidGuide } from "./faMarket";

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
  const roster = teamRoster(state,state.userTeamId).filter(isActiveRoster);
  const pending = new Set(userBids(state).map(b => b.playerId));
  const covered = new Set(state.players.filter(p => pending.has(p.id)).map(p => p.pos));
  const offers: {player: Player; apy: number; vacancy: boolean}[] = [];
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
    const guide = bidGuide(state,player,1,false);
    if (!guide || guide.low > ask*1.35) continue;
    const apy = Math.min(guide.high, Math.floor(ask*1.35), budget-spent);
    if (apy < guide.low || !placeUserBid(copy,player.id,1,apy).ok) continue;
    offers.push({player,apy,vacancy:!incumbent});
    spent += apy;
    covered.add(pos);
    if (offers.length === 6) break;
  }
  return {state:copy,offers,spent,budget,cushion};
}
