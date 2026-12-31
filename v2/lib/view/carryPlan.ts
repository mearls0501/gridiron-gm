import { askingPrice, projectedRoomAfterRookies } from "../core/offseason/contracts";
import { bidCapHit, faPool, liveBids, marketPriority, placeUserBid, previewUserBid, userBids } from "../core/offseason/freeAgency";
import { isActiveRoster, teamRoster } from "../core/select";
import { userVeteranView } from "../core/scouting";
import { STARTERS, type GameState, type Player, type Position } from "../core/types";
import { capOutlook } from "./capOutlook";

type Target = {player: Player; apy: number; years: number; hit: number; vacancy: boolean; rivals: number};
type Proposal = Target & { missed?: string; alternative?: Target };

// Build one wave at a time. A missed player is a reason to revisit the job,
// never authority to place a replacement bid.
export function carryPlan(state: GameState, terms: "oneYear" | "flexible" = "oneYear") {
  if (state.economyVersion !== 2 || state.phase !== "offseason-fa" || !state.fa?.round || state.fa.complete) return null;
  const o = capOutlook(state);
  const rookie = projectedRoomAfterRookies(state);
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
  const missed = new Map<Position,string>();
  for (const result of state.fa.results ?? []) {
    for (const p of result.lost) missed.set(p.pos,p.name);
    for (const p of result.won) missed.delete(p.pos);
  }
  const offers: Proposal[] = [];
  let spent = 0;
  const grade = (p: Player) => userVeteranView(state,p).ovr;
  const pool = faPool(state);
  // Revisit missed jobs first. For similar prospects prefer the quieter
  // market, without inspecting the dollar value of any rival offer.
  const rank = (p:Player) => grade(p) + (missed.has(p.pos) ? 6 - 1.5*(interest.get(p.id) ?? 0) : 0);
  if (missed.size) pool.sort((a,b)=>rank(b)-rank(a) || a.id-b.id);
  function quote(player:Player, limit:number): Target | null {
    const pos = player.pos;
    if (player.age > 34 || grade(player) < 68) return null;
    const starters = roster.filter(p => p.pos === pos).sort((a,b) => grade(b)-grade(a));
    const incumbent = starters[STARTERS[pos]-1];
    if (incumbent && grade(player) < grade(incumbent)+3) return null;
    const ask = askingPrice(state,player);
    if (ask > limit) return null;
    const rivals = interest.get(player.id) ?? 0;
    const gain = grade(player) - (incumbent ? grade(incumbent) : 65);
    const premium = rivals ? Math.min(.20, .035 * rivals + .006 * Math.max(0,gain)) : 0;
    const apy = Math.min(Math.round(ask * (1+premium)),limit);
    return {player,apy,years:1,hit:apy,vacancy:!incumbent,rivals};
  }
  for (const player of pool) {
    if (covered.has(player.pos)) continue;
    const offer = quote(player,budget-spent);
    if (!offer) continue;
    const security = marketPriority(state,player)==="security";
    const term = terms==="flexible" && player.age<=29 && grade(player)>=75 && (security || offer.rivals)
      ? (player.age<=27 && grade(player)>=80 ? 3 : 2) : 1;
    const prior = copy.fa!.bids;
    let accepted = false;
    for (let years=term;years>=1;years--) {
      if (!placeUserBid(copy,player.id,years,offer.apy).ok) continue;
      const hit = bidCapHit(copy,previewUserBid(copy,player,years,offer.apy));
      // Future salaries must fit recurring room even if the bank is spent.
      // Keep the draft and injury reserves intact if every bid wins.
      const safe = spent+hit<=budget && (years===1 || capOutlook(copy).projections.every((r,i)=>
        r.available>=cushion+rookie.bill && (i>=years-1 || r.baseRoom>=cushion+rookie.bill)));
      if (!safe) { copy.fa!.bids = prior; continue; }
      offer.years = years;
      offer.hit = hit;
      accepted = true;
      break;
    }
    if (!accepted) continue;
    // A one-year substitute must fit the same slot and first-year charge.
    const alternative = pool.filter(p=>p.pos===player.pos && p.id!==player.id)
      .map(p=>quote(p,offer.hit)).filter((a):a is Target=>!!a && a.apy<offer.apy && a.rivals<=offer.rivals)
      .sort((a,b)=>grade(b.player)-grade(a.player)+2*(a.rivals-b.rivals))[0];
    offers.push({...offer,missed:missed.get(player.pos),alternative});
    spent += offer.hit;
    covered.add(player.pos);
    if (offers.length === 6) break;
  }
  return {state:copy,offers,spent,budget,cushion};
}

// Replay just the selected bids through the same writer as manual offers.
// Never mutate the original board or replace an existing user bid.
export function previewCarryBids(state: GameState, selected: Target[]) {
  if (!state.fa || state.phase !== "offseason-fa" || state.fa.complete) return null;
  const preview = {...state,fa:{...state.fa,bids:[...state.fa.bids]}};
  for (const {player,years,apy} of selected) {
    if (preview.fa.bids.some(b=>b.teamId===state.userTeamId && b.playerId===player.id) ||
        !placeUserBid(preview,player.id,years,apy).ok) return null;
  }
  return preview;
}
