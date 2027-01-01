import { capCredit } from "../core/difficulty";
import { contractForBid, userBids } from "../core/offseason/freeAgency";
import { marketApy } from "../core/generate";
import { capCarryoverBank, isActiveRoster, startSeason } from "../core/select";
import { GameState, LEAGUE_MINIMUM, ROSTER_LIMIT, salaryCap, STARTERS, POSITIONS, type Position } from "../core/types";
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
  const holds = state.phase === "offseason-tag" ? 0 : (team.juneHolds ?? []).reduce((sum,h)=>sum+h.hit,0);
  const allCharges = signed.reduce((sum,p) => sum + screenCapHit(state,p), current.dead + current.paidOut + holds);
  // Keep the option decision meter (carry, room) separate from the
  // all-bids, full-roster forecast (carryIn, available).
  const carry = state.economyVersion === 2
    ? state.closingRoom?.amounts[id] ?? Math.max(0,current.cap + current.carryover - allCharges)
    : capCarryoverBank(current.cap + current.carryover - allCharges, current.cap);
  const rows = signed.map(p => {
    const deal = screenContract(state,p);
    // The tag desk already rolled the deal into the displayed year.
    const charges = chargeSchedule(deal, {season:year, phase:"preseason"});
    return {p, charges};
  });
  // Pending bids are a single all-win scenario. The writer already replaced
  // any earlier offer for the same player on the proposal copy.
  const bids = state.phase === "offseason-fa" && !state.fa?.complete ? userBids(state) : [];
  const bidPositions = new Map(bids.map(b => [b.playerId,state.players.find(p => p.id === b.playerId)?.pos]));
  const offers = bids.flatMap(b => chargeSchedule(contractForBid(state,b), {season:year, phase:"preseason"}));
  const bidCharges = (season: number) => offers.filter(c => c.season === season);
  const pending = bidCharges(year).reduce((total, c) => total + c.cap, 0);
  const recurring = current.cap - current.committed;
  const signedCount = rows.filter(r => r.charges.some(c => c.season === year && !c.acceleration)).length;
  const fill = Math.max(0, ROSTER_LIMIT - signedCount - bids.length) * LEAGUE_MINIMUM;
  const locked = state.closingRoom?.season === state.season && year === state.season;
  // The archive already advanced the cap at Season Review. Count the full
  // roster for carryover, even while transactions use the top 51.
  // A June release holds the original charge today. At kickoff only its
  // current bonus remains. Its deferred part belongs to next year's dead cap.
  const juneRelief = state.phase === "offseason-tag" ? 0 :
    (team.juneHolds ?? []).reduce((sum,h) => sum + h.hit - h.bonus, 0);
  const unused = current.cap + current.carryover - allCharges + juneRelief - pending - fill;
  let bank = state.economyVersion === 2
    ? locked ? carry : Math.max(0, unused)
    : state.settings?.difficulty ? capCarryoverBank(unused, current.cap) : 0;
  const projections = Array.from({length: 6}, (_, i) => i + 1).map(offset => {
    const season = year + offset;
    const cap = salaryCap(state.season + offset,first);
    let salaries = 0, dead = offset === 1 && state.phase !== "offseason-tag"
      ? (team.rolloverDeadPending ?? 0) + (team.juneHolds ?? []).reduce((sum,h)=>sum+h.deferred,0) : 0;
    const starters: {p:typeof state.players[number];cost:number}[] = [];
    const signed = new Map<Position,number>();
    const add = (pos:Position) => signed.set(pos,(signed.get(pos) ?? 0)+1);
    let signedPlayers = 0;
    for (const {p,charges} of rows) {
      const line = charges.find(c => c.season === season);
      if (line?.acceleration) dead += line.cap;
      else salaries += line?.cap ?? 0;
      if (line && !line.acceleration) { signedPlayers++; if (isActiveRoster(p)) add(p.pos); continue; }
      if (!charges.some(c => c.season === season - 1 && !c.acceleration)) continue;
      if (!isActiveRoster(p) || !team.depthChart[p.pos].slice(0, STARTERS[p.pos]).includes(p.id)) continue;
      starters.push({p, cost:marketApy(p.ovr,p.pos,p.age, state.season + offset,first,state.economyVersion)});
    }
    starters.sort((a,b) => b.cost - a.cost);
    const held = bidCharges(season);
    const bidCost = held.reduce((total, c) => total + c.cap, 0);
    for (const b of bids) {
      const pos = bidPositions.get(b.playerId);
      if (pos && b.years > offset) add(pos);
    }
    const positions = POSITIONS.map(pos => ({
      pos, signed:signed.get(pos) ?? 0, open:Math.max(0,STARTERS[pos]-(signed.get(pos) ?? 0)),
      expiring:starters.filter(x=>x.p.pos===pos),
    }));
    const vacancies = Math.max(0, ROSTER_LIMIT - signedPlayers - held.filter(c => !c.acceleration).length);
    const rosterCost = vacancies * LEAGUE_MINIMUM;
    const baseCap = cap;
    const baseRoom = baseCap - salaries - dead - bidCost - rosterCost;
    const carryIn = bank;
    const available = baseRoom + carryIn + credit;
    // Draw down the same bank only once. Don't assume future savings or
    // allow unused annual assistance to roll into the next season.
    bank = state.economyVersion === 2 ? Math.max(0, carryIn + Math.min(0, baseRoom)) : 0;
    return {season,cap,salaries,dead,starters,positions,baseCap,baseRoom,carryIn,available,bidCost,vacancies,rosterCost,room:cap + credit + (offset === 1 && (state.economyVersion === 2 || state.settings?.difficulty) ? carry : 0) - salaries - dead};
  });
  return {current,year,carry,credit,allCharges,projections,recurring,pending,bidCount:bids.length,fill,locked};
}
