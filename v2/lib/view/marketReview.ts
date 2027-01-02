import { projectedRoomAfterRookies } from "../core/offseason/contracts";
import { bidCapHit, faPool, placeUserBid, previewUserBid, userBids } from "../core/offseason/freeAgency";
import { userVeteranView } from "../core/scouting";
import { isActiveRoster, teamRoster } from "../core/select";
import { POSITION_ACTIVE_MAX, STARTERS, type GameState, type Player } from "../core/types";
import { capOutlook } from "./capOutlook";
import { bidStanding, previewCarryBids, starterGradeFloor, surplusStreak, type Target } from "./carryPlan";
import { bidGuaranteed } from "./contractProposal";
import { spendingPace } from "./rosterHorizon";

export function lowRoomWarning(state: GameState) {
  const outlook = capOutlook(state);
  const {cap,carryover} = outlook.current;
  const room = spendingPace(outlook).base + carryover + outlook.credit;
  return room < cap * .05 ? {room,cap,pct:100 * room / cap} : null;
}

export function termQuote(state:GameState, player:Player, years:number, apy:number) {
  const bid = previewUserBid(state,player,years,apy);
  return {years,apy,total:bid.totalValue,guaranteed:bidGuaranteed(bid,state),
    hit:bidCapHit(state,bid),standing:bidStanding(state,player,years,apy)};
}

// A manual revision replaces the existing bid. The planner, by contrast,
// must preserve every manual offer and test the entire checked basket.
export function manualTerms(state:GameState, player:Player, apy:number) {
  return [1,2,3].map(years=>{
    const copy = {...state,fa:{...state.fa!,bids:[...state.fa!.bids]}};
    const result = placeUserBid(copy,player.id,years,apy);
    return {...termQuote(state,player,years,apy),reason:result.ok ? null : result.reason ?? "Unavailable"};
  });
}

export function plannedBids(state:GameState, selected:Target[], budget:number, cushion:number) {
  // The plan budget already reserves roster fill, draft costs and the cushion.
  if (selected.reduce((sum,o)=>sum+o.hit,0)>budget) return null;
  const board = previewCarryBids(state,selected);
  if (!board) return null;
  const years = Math.max(1,...selected.map(o=>o.years));
  if (years>1) {
    const reserve = cushion + projectedRoomAfterRookies(state).bill;
    if (capOutlook(board).projections.some((r,i)=>r.available<reserve ||
        (i<years-1 && r.baseRoom<reserve))) return null;
  }
  return board;
}


export function compareTerms(state:GameState, target:Target, selected:Target[], budget:number, cushion:number) {
  const others = selected.filter(o=>o.player.id!==target.player.id);
  return [1,2,3].map(years=>{
    const quote = termQuote(state,target.player,years,target.apy);
    const reason = target.rotation && years>1 ? "Rotation is one year only" :
      plannedBids(state,[...others,{...target,years,hit:quote.hit}],budget,cushion)
        ? null : "Outside the plan’s limits";
    return {...quote,reason};
  });
}

// Explain observed constraints separately. A lost bid is evidence of a
// missed opportunity, never an additional credit on the cap ledger.
export function roomReport(state:GameState) {
  const o = capOutlook(state);
  const id = state.userTeamId;
  const bank = o.current.carryover;
  const afterBids = o.current.space-o.pending;
  const base = o.recurring-o.pending;
  const results = state.fa?.results ?? [];
  const lost = results.flatMap(w=>w.lost);
  const roster = teamRoster(state,id).filter(isActiveRoster);
  const pending = new Set(state.fa?.complete ? [] : userBids(state).map(b=>b.playerId));
  const held = state.players.filter(p=>pending.has(p.id));
  const grade = (p:Player)=>userVeteranView(state,p).ovr;
  const slots = new Map(Object.keys(STARTERS).map(key=>{
    const pos = key as Player["pos"];
    const room = roster.filter(p=>p.pos===pos).sort((a,b)=>grade(b)-grade(a));
    const booked = held.filter(p=>p.pos===pos).length;
    const slot = STARTERS[pos]-booked;
    return [pos,{current:room[slot-1],full:slot<=0 || room.length+booked>=POSITION_ACTIVE_MAX[pos]}] as const;
  }));
  const pool = faPool(state).filter(p=>!pending.has(p.id));
  const bridge = (state.fa?.round ?? 0)>1 || surplusStreak(state)>=2;
  const eligible = pool.filter(p=>{
    const job = slots.get(p.pos)!;
    return !job.full && p.age<=34 &&
      grade(p)>=starterGradeFloor(job.current && grade(job.current),bridge);
  });
  return {bank,afterBids,credit:o.credit,base,pending:o.pending,
    missed:lost.length,won:results.reduce((sum,r)=>sum+r.won.length,0),
    positions:[...new Set(lost.map(p=>p.pos))],pool:pool.length,eligible:eligible.length};
}

// Compare against the same checked basket, including previous waves' pending bids.
export function termGuidance(state: GameState, target: Target, selected: Target[], budget: number, cushion: number) {
  if (target.rotation || target.years >= 3 || !selected.some(o => o.player.id === target.player.id)) return null;
  const {player, apy} = target;
  const current = termQuote(state,player,target.years,apy);
  if (!current.standing.startsWith("Trails ")) return null;
  for (let years = target.years+1; years <= 3; years++) {
    const quote = termQuote(state,player,years,apy);
    if (quote.standing !== "Leading") continue;
    const offers = selected.map(o => o.player.id === player.id ? {...target,years,hit:quote.hit} : o);
    const board = plannedBids(state,offers,budget,cushion);
    if (!board) continue;
    const next = capOutlook(board).projections[0];
    return {years,extra:quote.guaranteed-current.guaranteed,season:next.season,room:next.baseRoom};
  }
  return null;
}
