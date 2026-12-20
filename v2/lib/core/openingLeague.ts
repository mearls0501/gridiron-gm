import { Rng, clamp } from "./rng";
import { Contract, GameState, MAX_CONTRACT_SHARE, Player, POSITIONS, STARTERS, salaryCap } from "./types";
import { defaultGuaranteedYears, depthList, leagueContract, marketApy, positionalCeiling } from "./generate";
import { rookieContract, udfaContract } from "./offseason/draft";
import { postCharge } from "./accounting";
import { capHit } from "./select";

import { service, experience, drafted, first } from "./openingRoster";

function assignOrigins(state: GameState, rng: Rng) {
  const ages = new Rng(state.seed ^ 0x2a17fc);
  for (const years of service) {
    const group = state.players.filter(p => p.teamId !== null && p.yearsPro === years);
    // Current ability better reflects recent draft grades than it does
    // a veteran's evaluation a decade ago. Preserve some scouting error.
    const ranked = group.map(p => ({
      p, score: p.ovr + Math.max(0,p.pot-p.ovr) * (years === 0 ? .22 : .10)
        + rng.normal(0, Math.min(10, 3 + years * 1.5))
        - (p.pos === "P" || p.pos === "K" ? 24 : 0),
    })).sort((a,b)=>b.score-a.score || a.p.id-b.p.id);
    const count = Math.min(224, Math.round(group.length * drafted[years] / experience[years]));
    const top = Math.min(first[years], count);
    const slots = [...rng.shuffle(Array.from({length:32},(_,i)=>i+1)).slice(0,top),
      ...rng.shuffle(Array.from({length:192},(_,i)=>i+33)).slice(0,count-top)].sort((a,b)=>a-b);
    // Allocate scarce early slots to eligible positions before assigning
    // specialists. A small cohort can leave an early pick unrepresented.
    const remaining = ranked.slice();
    const firstSpecialist = years === 0 ? 99 : 70;
    // Recent classes largely remain on their original clubs. Prefer a
    // different club within a round, allowing doubles for traded picks.
    const byRound = Array.from({length:7},()=>new Map<number,number>());
    for (const slot of slots) {
      const clubs = byRound[Math.floor((slot-1)/32)];
      let index = -1;
      let best = -Infinity;
      for (const [i,{p,score}] of remaining.entries()) {
        if (score <= best) break;
        if (slot < firstSpecialist && (p.pos === "K" || p.pos === "P")) continue;
        const taken = clubs.get(p.teamId!) ?? 0;
        if (years <= 3 && taken >= 2) continue;
        const adjusted = score - taken * (years <= 3 ? 4 : 0);
        if (adjusted > best) { best = adjusted; index = i; }
      }
      if (index < 0) continue;
      const [{p}] = remaining.splice(index,1);
      clubs.set(p.teamId!, (clubs.get(p.teamId!) ?? 0) + 1);
      p.draftedPick = slot;
      p.draftedRound = Math.ceil(slot/32);
    }
    ranked.forEach(({p}) => {
      // Our draft is recorded against the just-ended season, before rollover.
      p.draftClassSeason = state.season - years - 1;
      if (years <= 3) {
        const pick = p.draftedPick ?? Infinity;
        const entry = pick <= 32 ? 22.1 : pick <= 96 ? 22.75 : Number.isFinite(pick) ? 23.1 : 23.73;
        p.age = years + clamp(Math.round(ages.normal(entry, 1)), 21, pick <= 32 ? 23 : 25);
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

// Approximate the market before assigning historical picks or writing any
// contracts. A veteran can win a job on a thin unit instead of sitting
// behind better players on a crowded roster. Never displace a starter
// from the supplying team or remove a developing player from the league.
function placeVeterans(state: GameState) {
  const cap = salaryCap(state.season,state.season);
  const value = (p: Player) => p.yearsPro < 4 ? 1800000 :
    marketApy(p.ovr,p.pos,p.age,state.season,state.season);
  const clubs = state.teams.map(t => {
    const roster = state.players.filter(p => p.teamId === t.id);
    const bill = roster.reduce((n,p)=>n+value(p),0);
    return { roster, bill };
  });
  const positions = POSITIONS.filter(pos => !["QB","K","P"].includes(pos));
  const available = state.players.filter(p => p.teamId === null && p.yearsPro >= 4 && p.age <= 32);
  const donors = clubs.flatMap(club => positions.flatMap(pos =>
    club.roster.filter(p=>p.pos===pos).sort((a,b)=>b.ovr-a.ovr).slice(STARTERS[pos])
      .filter(p=>p.yearsPro>=4 && p.age<=32 && p.ovr>=68)));
  const pool = [...available,...donors].sort((a,b)=>b.ovr-a.ovr || a.id-b.id);
  for (let pass=0;pass<6;pass++) {
    for (const club of clubs.slice().sort((a,b)=>a.bill-b.bill)) {
      if (club.bill >= cap*.75) continue;
      const needs = positions.map(pos => {
        const unit = club.roster.filter(p=>p.pos===pos).sort((a,b)=>b.ovr-a.ovr);
        const starter = unit[STARTERS[pos]-1];
        const incoming = pool.find(p=>p.pos===pos && p.ovr>=starter.ovr+3 &&
          p.teamId!==starter.teamId && (p.teamId===null || clubs[p.teamId].bill>cap*.92));
        if (!incoming) return;
        const outgoing = unit.slice(STARTERS[pos]-1).reverse().find(p =>
          p.ovr < incoming.ovr && (incoming.teamId!==null || p.yearsPro>=4));
        if (outgoing) return { incoming, outgoing, gain:incoming.ovr-starter.ovr };
      }).filter(x=>x!==undefined);
      const move = needs.sort((a,b)=>b.gain-a.gain)[0];
      if (!move) continue;
      const {incoming,outgoing} = move;
      const supplier = incoming.teamId===null ? null : clubs[incoming.teamId];
      const increase = value(incoming)-value(outgoing);
      if (supplier) {
        supplier.bill -= increase;
        supplier.roster[supplier.roster.indexOf(incoming)] = outgoing;
      }
      club.bill += increase;
      club.roster[club.roster.indexOf(outgoing)] = incoming;
      [incoming.teamId,outgoing.teamId] = [outgoing.teamId,incoming.teamId];
      [incoming.number,outgoing.number] = [outgoing.number,incoming.number];
      pool.splice(pool.indexOf(incoming),1);
      if (pool.includes(outgoing)) pool.splice(pool.indexOf(outgoing),1);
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
  placeVeterans(state);
  assignOrigins(state,rng);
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
  const cap = salaryCap(state.season,state.season);
  for (const team of state.teams) {
    const roster = state.players.filter(p=>p.teamId===team.id);
    // Set inherited liabilities before pricing anyone. A young roster is
    // a proxy for departures, but unspent room never creates a cap charge.
    const inherited = Math.round(cap * (.01 + .11 * rng.next() ** 2) / 10000) * 10000;
    const young = roster.filter(p => p.yearsPro < 3).length;
    const turnover = Math.round(cap * clamp((young - 22) * .004, 0, .04) / 10000) * 10000;
    const spending = Math.sqrt(rng.next());
    const budget = cap * (.79 + .207 * spending) - inherited - turnover;
    const starters = new Set(POSITIONS.flatMap(pos =>
      depthList(state,team,pos).slice(0,STARTERS[pos])));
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
        const maxYears = p.age >= 34 || p.ovr < 58 ? 1 : p.age >= 32 || p.ovr < 65 ? 2 : p.age >= 30 ? 3 : 5;
        const years = clamp(Math.round(rng.normal(3.2,1.2)),1,maxYears);
        const used = rng.int(0,Math.min(years-1,p.yearsPro-term));
        // Veteran deals reflect the role and age when signed. A starting
        // job carries value even in a below-average position group.
        const starter = starters.has(p) && p.pos !== "K" && p.pos !== "P";
        const grade = starter ? Math.max(p.ovr, Math.min(76, p.ovr + 6)) : p.ovr;
        const market = marketApy(grade,p.pos,p.age-used,state.season,state.season);
        // Do not spend the balance of a thin roster on replacement players.
        const individual = grade === p.ovr ? market : marketApy(p.ovr,p.pos,p.age-used,state.season,state.season);
        const limit = Math.min(cap*MAX_CONTRACT_SHARE, positionalCeiling(p.pos,p.age,cap),
          p.ovr < 55 ? 1250000 : individual * 1.25 + (starter ? 2250000 : 1500000), market * 1.12 + 1500000);
        vets.push({p, years, used, market, ceiling:Math.floor(limit/50000)*50000});
      }
    }
    // Only veteran prices can move. Price against actual first-year charges,
    // including proration and floors. Keep the draft scale intact.
    function price(scale: number) {
      let total = committed;
      for (const {p,years,used,market,ceiling} of vets) {
        // Limit the effect of a club's budget on comparable contracts.
        // Elite salaries are less elastic on a crowded cap sheet. The
        // discount still reaches zero so even unusual rosters can fit.
        const discount = scale ** (1 - .5 * clamp((p.ovr - 80) / 10, 0, 1));
        const adjusted = scale <= 1 ? market*discount : market + (scale-1)*(market*.12 + 1500000);
        const minimum = veteranMinimum(p.yearsPro);
        const apy = clamp(Math.round(adjusted/50000)*50000, minimum, ceiling);
        p.contract = elapsed(leagueContract(state,rng,apy,years,state.season-used,defaultGuaranteedYears(apy,years),false,undefined,minimum),used);
        total += capHit(p.contract);
      }
      return total;
    }
    // Do not discount an entire roster just to create unused room.
    const target = Math.max(budget, Math.min(price(1), cap * (.935 + .05 * spending) - inherited - turnover));
    let low = 0, high = 2;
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
