import { Rng, clamp } from "./rng";
import { Contract, GameState, MAX_CONTRACT_SHARE, Player, salaryCap } from "./types";
import { defaultGuaranteedYears, leagueContract, marketApy, positionalCeiling } from "./generate";
import { rookieContract, udfaContract } from "./offseason/draft";
import { postCharge } from "./accounting";
import { capHit } from "./select";

import { service, experience, drafted, first } from "./openingRoster";

function assignOrigins(state: GameState, rng: Rng) {
  for (const years of service) {
    const group = state.players.filter(p => p.teamId !== null && p.yearsPro === years);
    // A noisy preference for talent leaves room for both busts and late finds.
    const ranked = group.map(p => ({ p, score: p.ovr + rng.normal(0, years === 0 ? 6 : 10) -
      (p.pos === "P" || p.pos === "K" ? 24 : 0) })).sort((a,b)=>b.score-a.score);
    const count = Math.min(224, Math.round(group.length * drafted[years] / experience[years]));
    const top = Math.min(first[years], count);
    const slots = [...rng.shuffle(Array.from({length:32},(_,i)=>i+1)).slice(0,top),
      ...rng.shuffle(Array.from({length:192},(_,i)=>i+33)).slice(0,count-top)].sort((a,b)=>a-b);
    ranked.forEach(({p}, i) => {
      // Our draft is recorded against the just-ended season, before rollover.
      p.draftClassSeason = state.season - years - 1;
      if (i < slots.length) {
        p.draftedPick = slots[i];
        p.draftedRound = Math.ceil(slots[i]/32);
      }
    });
  }
}

function elapsed(c: Contract, n: number) {
  if (c.cashYear != null) c.cashYear -= n;
  c.baseSalary = c.baseSalary.slice(n);
  c.yearsRemaining -= n;
  c.guaranteedYears = Math.max(0,c.guaranteedYears-n);
  return c;
}

// Match clear veteran upgrades before assigning draft origins and pricing.
// Every team competes on the same terms, regardless of the selected club.
function placeQuarterbacks(state: GameState) {
  const qbs = state.players.filter(p => p.pos === "QB").sort((a,b) => b.ovr-a.ovr);
  const rooms = state.teams.map(t => qbs.filter(p => p.teamId === t.id));
  // Resolve starters first. A backup only changes clubs for a clear upgrade.
  for (const slot of [0, 1]) {
    rooms.sort((a,b) => a[slot].ovr - b[slot].ovr);
    for (const room of rooms) {
      const available = qbs.find(p => p.teamId === null);
      if (!available || available.ovr < room[slot].ovr + (slot === 0 ? 1 : 4)) break;
      const outgoing = room.pop()!;
      available.teamId = outgoing.teamId;
      available.number = outgoing.number;
      outgoing.teamId = null;
      delete outgoing.number;
      room.push(available);
      room.sort((a,b) => b.ovr - a.ovr);
    }
  }
}

// Opening veteran base salaries use the same 2024-dollar scale as the cap.
export function veteranMinimum(serviceYears: number) {
  return serviceYears >= 7 ? 1210000 : serviceYears >= 4 ? 1125000 : 1055000;
}

export function openingBooks(state: GameState) {
  const rng = new Rng(state.seed ^ 0x4d89213);
  placeQuarterbacks(state);
  for (const p of state.players) {
    if (p.teamId !== null && !p.yearsPro) p.peakAge = Math.max(p.peakAge, p.age + 1);
    if (p.age >= p.peakAge) p.pot = p.ceiling = p.ovr;
  }
  // Leave the progression model intact. New rookies below
  // peak age should have development runway even on a low projection.
  const upside = new Rng(state.seed ^ 0x7391aa);
  for (const p of state.players) {
    if (p.teamId === null || p.yearsPro || p.age >= p.peakAge) continue;
    const room = Math.min(99 - p.ovr, p.peakAge - p.age);
    p.pot = Math.max(p.pot, p.ovr + Math.min(room, upside.int(2, 5)));
    p.ceiling = Math.max(p.ceiling, Math.min(p.pot, p.ovr + 1));
  }
  assignOrigins(state,rng);
  const cap = salaryCap(state.season,state.season);
  for (const team of state.teams) {
    const roster = state.players.filter(p=>p.teamId===team.id);
    // Set inherited liabilities before pricing anyone. A young roster is
    // a proxy for departures, but unspent room never creates a cap charge.
    const inherited = Math.round(cap * (.01 + .11 * rng.next() ** 2) / 10000) * 10000;
    const young = roster.filter(p => p.yearsPro < 3).length;
    const turnover = Math.round(cap * clamp((young - 22) * .004, 0, .04) / 10000) * 10000;
    const target = cap * (.79 + .207 * Math.sqrt(rng.next())) - inherited - turnover;
    let committed = 0;
    const vets: {p: Player, years:number, used:number, market:number, ceiling:number}[] = [];
    for (const p of roster) {
      const term = p.draftedRound ? 4 : 3;
      if (p.yearsPro < term) {
        const deal = p.draftedRound ? rookieContract(state,p.draftedRound,rng,p.draftedPick!) : udfaContract(state,rng);
        deal.signedSeason = p.draftClassSeason!;
        p.contract = elapsed(deal,p.yearsPro);
        committed += capHit(p.contract);
      } else {
        const maxYears = p.age >= 34 || p.ovr < 55 ? 1 : p.age >= 32 || p.ovr < 60 ? 2 : p.age >= 30 ? 3 : 5;
        const years = clamp(Math.round(rng.normal(3.2,1.2)),1,maxYears);
        const used = rng.int(0,Math.min(years-1,p.yearsPro-term));
        const market = marketApy(p.ovr,p.pos,p.age,state.season,state.season);
        // Do not spend the balance of a thin roster on replacement players.
        const limit = Math.min(cap*MAX_CONTRACT_SHARE, positionalCeiling(p.pos,p.age,cap), p.ovr < 55 ? 1250000 : market*2 + 1500000);
        vets.push({p, years, used, market, ceiling:Math.floor(limit/50000)*50000});
      }
    }
    // Only veteran prices can move. Price against actual first-year charges,
    // including proration and floors. Keep the draft scale intact.
    function price(scale: number) {
      let total = committed;
      for (const {p,years,used,market,ceiling} of vets) {
        // Do not multiply a star or specialist past the normal market.
        // Spread a premium across middle contracts instead. The square
        // root dampens the premium on large deals around a $4M anchor.
        const adjusted = scale <= 1 ? market*scale : market + (scale-1)*Math.sqrt(market*4000000);
        const minimum = veteranMinimum(p.yearsPro);
        const apy = clamp(Math.round(adjusted/50000)*50000, minimum, ceiling);
        p.contract = elapsed(leagueContract(state,rng,apy,years,state.season-used,defaultGuaranteedYears(apy,years),false,undefined,minimum),used);
        total += capHit(p.contract);
      }
      return total;
    }
    let low = 0, high = 8;
    for (let i=0;i<14;i++) {
      const mid = (low+high)/2;
      if (price(mid)>target) high=mid;
      else low=mid;
    }
    price(low);
    postCharge(state, team.id, "dead", inherited, null, "opening");
    postCharge(state, team.id, "dead", turnover, null, "inherited guarantees");
  }
}
