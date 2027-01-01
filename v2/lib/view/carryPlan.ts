import { askingPrice, projectedRoomAfterRookies } from "../core/offseason/contracts";
import { bidCapHit, faPool, leadingOfferByAppeal, liveBids, marketPriority, placeUserBid, previewUserBid, userBids } from "../core/offseason/freeAgency";
import { isActiveRoster, teamRoster } from "../core/select";
import { userVeteranView } from "../core/scouting";
import { ROSTER_LIMIT, LEAGUE_MINIMUM, POSITION_ACTIVE_MAX, ROTATION, STARTERS, type GameState, type Player, type Position } from "../core/types";
import { capOutlook } from "./capOutlook";

export type Target = {rotation?: boolean; player: Player; apy: number; years: number; hit: number; vacancy: boolean; slot: number; incumbent?: Player; rivals: number};
type Proposal = Target & { preferredOver?: Player; missed?: string; alternative?: Target };

// Use the same live leader as the market screen. Never estimate a clearing
// price or consult the seeded player decision.
export function bidStanding(state: GameState, player: Player, years: number, apy: number) {
  const bid = previewUserBid(state,player,years,apy);
  const bids = liveBids(state).filter(b=>b.playerId===player.id && b.teamId!==state.userTeamId);
  if (!bids.length) return "Unopposed";
  const board = {...state,fa:{...state.fa!,bids:[...bids,bid]}};
  const leader = leadingOfferByAppeal(board,player.id);
  return leader && leader.bid.teamId!==state.userTeamId
    ? "Trails "+state.teams[leader.bid.teamId].abbr : "Leading";
}

export const trailing = (standing: string) => standing.startsWith("Trails ");

export function surplusStreak(state: GameState) {
  // Only count consecutive closes at this club. Old saves start without a streak.
  let streak = 0;
  for (let i=state.history.length-1; i>=0; i--) {
    const row = state.history[i];
    if (row.season !== state.season-streak || row.gmTeamId !== state.userTeamId ||
        (row.gmUnusedShare ?? 0) <= .20) break;
    streak++;
  }
  return streak;
}

export function starterGradeFloor(incumbent: number | undefined, bridge: boolean) {
  return incumbent === undefined ? (bridge ? 65 : 68) : Math.max(68,incumbent+3);
}

// Build one wave at a time. A missed player is a reason to revisit the job,
// never authority to place a replacement bid.
export function carryPlan(state: GameState, terms: "oneYear" | "flexible" = "oneYear", funds: "carry" | "available" = "carry", preferCompetitive = true) {
  if (state.economyVersion !== 2 || state.phase !== "offseason-fa" || !state.fa?.round || state.fa.complete) return null;
  const o = capOutlook(state);
  const rookie = projectedRoomAfterRookies(state);
  const cushion = Math.round(o.current.cap * .05);
  // A pick pays the rookie bill and occupies one of the 53 jobs.
  const fill = Math.max(0,o.fill - rookie.picks * LEAGUE_MINIMUM);
  const available = Math.max(0, Math.min(
    rookie.roomAfter - o.pending - fill - cushion,
    o.current.cap + o.current.carryover - o.allCharges - o.pending - fill - rookie.bill - cushion,
    ...o.projections.map(r => r.available - cushion - rookie.bill)));
  const carryBudget = Math.min(available, Math.max(0, o.current.carryover - o.pending));
  const budget = funds === "available" ? available : carryBudget;
  if (!budget) return null;

  // Review a wider board when there is substantial discretionary room.
  const streak = surplusStreak(state);
  const persistent = streak >= 2;
  const wide = funds === "available" || persistent;
  const copy = structuredClone(state);
  const interest = new Map<number,number>();
  for (const b of liveBids(state)) if (b.teamId !== state.userTeamId)
    interest.set(b.playerId,(interest.get(b.playerId) ?? 0)+1);
  const roster = teamRoster(state,state.userTeamId).filter(isActiveRoster);
  const pending = new Set(userBids(state).map(b => b.playerId));
  const reserved = new Map<Position,number>();
  for (const p of state.players) if (pending.has(p.id)) reserved.set(p.pos,(reserved.get(p.pos) ?? 0)+1);
  const openSpots = Math.max(0,ROSTER_LIMIT-roster.length-pending.size);
  // The optional carry-only shortlist stays compact for ordinary seasons.
  // On the full board, let jobs, open contracts and money set the limit.
  const maxOffers = wide ? openSpots : Math.min(openSpots,6);
  const grade = (p: Player) => userVeteranView(state,p).ovr;
  const rooms = new Map<Position,Player[]>();
  for (const p of roster) {
    const room = rooms.get(p.pos) ?? [];
    room.push(p);
    rooms.set(p.pos,room);
  }
  for (const room of rooms.values()) room.sort((a,b)=>grade(b)-grade(a) || a.id-b.id);
  // Reserve one distinct job per offer, starting at the bottom of the
  // starting unit. Never sell a backup as an upgrade over a weaker reserve.
  const jobs = new Map(reserved);
  const slotFor = (pos:Position) => STARTERS[pos] - (jobs.get(pos) ?? 0);
  const incumbentFor = (pos:Position) => rooms.get(pos)?.[slotFor(pos)-1];
  const missed = new Map<Position,string[]>();
  for (const result of state.fa.results ?? []) {
    // A win resolves one earlier search. Same-wave losses are other jobs.
    for (const p of result.won) missed.get(p.pos)?.shift();
    for (const p of result.lost) {
      const names = missed.get(p.pos) ?? [];
      missed.set(p.pos,[p.name,...names].slice(0,STARTERS[p.pos]));
    }
  }
  const fallback = (pos:Position) => missed.get(pos)?.[jobs.get(pos) ?? 0];
  const offers: Proposal[] = [];
  let spent = 0;
  const pool = faPool(state).filter(p=>!pending.has(p.id) && p.age<=34 && grade(p)>=65);
  // Use public interest and preferences. No hidden offer amounts or true FA grades.
  function rank(p:Player) {
    const incumbent = incumbentFor(p.pos);
    const need = incumbent ? Math.min(12,Math.max(0,grade(p)-grade(incumbent))) : 12;
    const rivals = interest.get(p.id) ?? 0;
    const security = terms==="oneYear" && marketPriority(state,p)==="security";
    const pressure = persistent && terms==="oneYear" ? 2.4 : fallback(p.pos) || persistent ? 1.6 : .75;
    return grade(p) + need*.6 + (fallback(p.pos) ? 5 : 0)
      - Math.min(4,rivals)*pressure - (security && rivals ? 3 : 0);
  }
  // Compare the best affordable QB upgrade before filling less valuable
  // slots. Use the same scouting view and eligibility rules as the offers.
  const starter = Math.max(0, ...roster.filter(p => p.pos === "QB").map(grade));
  // faPool is sorted by this club’s scouted OVR, descending.
  const priority = !reserved.has("QB") && pool.find(p =>
    p.pos === "QB" && (!starter || grade(p) >= starter + 5) && quote(p,budget));
  // Re-evaluate the next job after each offer. An empty CB3 does not
  // make a second corner more urgent than a vacant tackle spot.
  const candidates = pool.slice();
  function tier(p:Player) {
    if (p === priority) return 3;
    const current = incumbentFor(p.pos);
    if (!current) return 2;
    return grade(p)-grade(current)>=8 ? 1 : 0;
  }
  function quote(player:Player, limit:number): Target | null {
    const pos = player.pos;
    const slot = slotFor(pos);
    const incumbent = incumbentFor(pos);
    if (slot < 1 || (rooms.get(pos)?.length ?? 0) + (jobs.get(pos) ?? 0) >= POSITION_ACTIVE_MAX[pos]) return null;
    const bridge = !incumbent && (state.fa!.round > 1 || persistent);
    if (player.age > 34 || grade(player) < starterGradeFloor(incumbent && grade(incumbent),bridge)) return null;
    const ask = askingPrice(state,player);
    if (ask > limit) return null;
    const rivals = interest.get(player.id) ?? 0;
    const gain = grade(player) - (incumbent ? grade(incumbent) : 65);
    const premium = rivals ? Math.min(.20, .035 * rivals + .006 * Math.max(0,gain)) : 0;
    const apy = Math.min(Math.round(ask * (1+premium)),limit);
    return {player,apy,years:1,hit:apy,vacancy:!incumbent,slot,incumbent,rivals};
  }
  while (offers.length < maxOffers && candidates.length && budget-spent>=LEAGUE_MINIMUM) {
    candidates.sort((a,b)=> tier(b)-tier(a) || rank(b)-rank(a) || a.id-b.id);
    let player = candidates.shift()!;
    let offer = quote(player,budget-spent);
    if (!offer) continue;
    const security = marketPriority(state,player)==="security";
    let term = terms==="flexible" && player.age<=29 && grade(player)>=75 && (security || offer.rivals)
      ? (player.age<=27 && grade(player)>=80 ? 3 : 2) : 1;
    const initialTerm = term;
    let preferredOver: Player | undefined;
    const behind = (o:Target, years:number) => o.rivals>0 &&
      trailing(bidStanding(state,o.player,years,o.apy));
    if (preferCompetitive && funds==="available" && behind(offer,term)) {
      // Extend only when the same annual pay would take the lead. Older
      // starters have a shorter window. Each term must still clear reserves.
      const max = terms==="oneYear" || grade(player)<75 ? 1 :
        player.age<=29 ? 3 : player.age<=30 || (player.pos==="QB" && player.age<=33) ? 2 : 1;
      for (let n=term+1;n<=max;n++) {
        if (!behind(offer,n)) { term=n; break; }
      }
      // Protect the franchise QB and avoid trading a big upgrade for a
      // cheap win. Compare the same job, using the club's scouting view.
      if (player.pos!=="QB" && behind(offer,term)) {
        const ceiling = offer.apy;
        const peer = candidates.filter(p=>p.pos===player.pos && p.age<=player.age+2 &&
          grade(p)>=grade(player)-3 && tier(p)>=tier(player))
          .sort((a,b)=>grade(b)-grade(a) || a.id-b.id)
          .map(p=>quote(p,budget-spent))
          .find((a):a is Target=>!!a && a.apy<=ceiling && !behind(a,1));
        if (peer) {
          preferredOver = player;
          candidates.splice(candidates.indexOf(peer.player),1);
          // The original may still qualify for a distinct, stronger slot.
          candidates.push(player);
          player = peer.player;
          offer = peer;
          term = 1;
        }
      }
    }
    const prior = copy.fa!.bids;
    let accepted = false;
    for (let years=term;years>=1;years--) {
      if (years>initialTerm && behind(offer,years)) continue;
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
    offers.push({...offer,preferredOver,missed:fallback(player.pos)});
    spent += offer.hit;
    jobs.set(player.pos,(jobs.get(player.pos) ?? 0)+1);
  }
  // Once starter searches are funded, a club with a repeated surplus
  // can consider an actual rotation role. No QB or specialist depth,
  // no bidding against another offer at the same position, no long deals.
  // Keep an extra 5% uncommitted for starter searches in later waves.
  const rotationRoom = () => budget - spent - cushion;
  if (persistent && state.fa.round > 1 && rotationRoom() >= LEAGUE_MINIMUM) {
    const options: Target[] = [];
    for (const player of pool) {
      const pos = player.pos;
      if (pos==="QB" || ROTATION[pos]<=STARTERS[pos] || jobs.has(pos) || interest.has(player.id)) continue;
      const room = rooms.get(pos) ?? [];
      const slot = STARTERS[pos]+1;
      if (room.length<STARTERS[pos] || room.length>=POSITION_ACTIVE_MAX[pos]) continue;
      const incumbent = room[slot-1];
      if (grade(player)<68 || (incumbent && grade(player)<grade(incumbent)+5)) continue;
      if (grade(player)>=grade(room[slot-2])+3) continue;
      const apy = askingPrice(state,player);
      if (apy>cushion/2 || apy>rotationRoom()) continue;
      const hit = bidCapHit(copy,previewUserBid(copy,player,1,apy));
      if (hit>rotationRoom()) continue;
      options.push({player,slot,incumbent,rotation:true,vacancy:!incumbent,years:1,apy,hit,rivals:0});
    }
    const gain = (x:Target) => grade(x.player)-(x.incumbent ? grade(x.incumbent) : 60);
    options.sort((a,b)=>gain(b)-gain(a) || a.apy-b.apy || a.player.id-b.player.id);
    let rotations = 0;
    for (const offer of options) {
      if (offers.length>=maxOffers || rotations===2) break;
      if (jobs.has(offer.player.pos) || offer.hit>rotationRoom()) continue;
      if (!placeUserBid(copy,offer.player.id,1,offer.apy).ok) continue;
      jobs.set(offer.player.pos,1);
      offers.push(offer);
      spent+=offer.hit;
      rotations++;
    }
  }
  // Allocate backups only after the primary jobs, so any combination of
  // swaps and checkboxes remains distinct and within its original charge.
  const used = new Set([...pending,...offers.map(o=>o.player.id)]);
  for (const pos of jobs.keys()) jobs.set(pos,reserved.get(pos) ?? 0);
  for (const offer of offers) {
    if (offer.rotation) continue;
    const pos = offer.player.pos;
    const alternatives = pool.filter(p=>p.pos===pos && !used.has(p.id))
      .map(p=>quote(p,offer.hit)).filter((a):a is Target=>!!a && a.apy<offer.apy && a.rivals<=offer.rivals)
      .sort((a,b)=>grade(b.player)-grade(a.player) || a.rivals-b.rivals || a.player.id-b.player.id);
    const best = alternatives[0];
    offer.alternative = (best && funds==="available" && preferCompetitive
      ? alternatives.find(a=>grade(a.player)>=grade(best.player)-3 &&
          !trailing(bidStanding(state,a.player,1,a.apy))) : undefined) ?? best;
    if (offer.alternative) used.add(offer.alternative.player.id);
    jobs.set(pos,(jobs.get(pos) ?? 0)+1);
  }
  return {state:copy,offers,streak,wide,persistent,maxOffers,spent,budget,cushion,available,carryBudget,starter,priorityId:priority ? priority.id : null};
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
