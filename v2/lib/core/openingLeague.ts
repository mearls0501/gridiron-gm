import { Rng, clamp } from "./rng";
import { Contract, GameState, MAX_CONTRACT_SHARE, Player, POSITIONS, STARTERS, salaryCap } from "./types";
import { defaultGuaranteedYears, leagueContract, makePlayer, marketApy, positionalCeiling, establishedDepthPremium, veteranMinimum } from "./generate";
import { rookieSlotShare, rookieContract, udfaContract } from "./offseason/draft";
import { postCharge } from "./accounting";
import { frontOffice, teamOutlook } from "./frontOffice";
import { namePool } from "./playerNames";
import { capHit } from "./select";
import { BACKUP_QB_APY_SHARE } from "./qbPlan";

import { service, experience, drafted, first } from "./openingRoster";

function assignOrigins(state: GameState, rng: Rng) {
  const ages = new Rng(state.seed ^ 0x2a17fc);
  // Reconstruct the latest draft against the returning roster. Thin clubs
  // are more likely to have picked early, even if an incoming rookie is
  // not among the ten best players today. Prior classes can change teams.
  const covered = new Set<string>();
  const returning = state.teams.map(t => {
    const roster = state.players.filter(p => p.teamId === t.id && p.yearsPro > 0);
    for (const pos of POSITIONS) {
      if (roster.filter(p => p.pos === pos && p.age < 29 && p.ovr >= 73).length >= STARTERS[pos])
        covered.add(t.id + ":" + pos);
    }
    return roster.reduce((total,p) => total+p.ovr,0) / roster.length;
  });
  const mean = returning.reduce((a,b) => a+b,0) / returning.length;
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
    const represented = new Set<number>();
    for (const slot of slots) {
      // Fade the signal within round one. Do not push a potential
      // first-rounder down the whole board because his team is strong.
      const weight = years === 0 ? clamp((32-slot)/20,0,1) : 0;
      // A thin returning roster with no pick yet has more reason to
      // keep its first selection. Give clubs missing round one a chance
      // to replenish depth on day two, without assigning phantom trades.
      const opportunity = years !== 0 || slot <= 10 || slot > 96 ? 0 : slot <= 32 ? 4 : 8;
      // Recent classes reflect the draft market. A QB premium can lift a
      // lower-ranked candidate, so include it in the search upper bound.
      const qbPremium = years > 3 ? 0 : slot <= 10 ? 11 : slot <= 32 ? 6 : 0;
      const discount = years > 3 ? 0 : slot <= 32 ? 5 : slot <= 64 ? 2 : 0;
      const clubs = byRound[Math.floor((slot-1)/32)];
      let index = -1;
      let best = -Infinity;
      for (const [i,{p,score}] of remaining.entries()) {
        if (score + 6 * weight + opportunity + qbPremium <= best) break;
        if (slot < firstSpecialist && (p.pos === "K" || p.pos === "P")) continue;
        const taken = clubs.get(p.teamId!) ?? 0;
        if (years <= 3 && taken >= 2) continue;
        const order = weight * clamp(1.5 * (mean - returning[p.teamId!]), -6, 6);
        const need = represented.has(p.teamId!) ? 0 : opportunity *
          (slot <= 32 ? clamp((mean-returning[p.teamId!])/3,0,1) : 1);
        const blocked = covered.has(p.teamId + ":" + p.pos) ? 4 : 0;
        const positional = p.pos === "QB" ? qbPremium
          : p.pos === "RB" || p.pos === "TE" ? -discount : 0;
        const adjusted = score + order + need + positional - weight * blocked - taken * (years <= 3 ? (slot <= 32 ? (years === 0 ? 5.25 : 7) : 4) : 0);
        if (adjusted > best) { best = adjusted; index = i; }
      }
      if (index < 0) continue;
      const [{p}] = remaining.splice(index,1);
      represented.add(p.teamId!);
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
        const cohort = years > 0 && Number.isFinite(pick) ? entry - .18 : entry;
        p.age = years + clamp(Math.round(ages.normal(cohort, 1)), 21, pick <= 32 ? 23 : 25);
      }
    });
  }
}

// Price the signed class at its original cap, before running down its
// salary schedule. Live draft offers use the separate draft desk.
function inheritedRookie(state: GameState, p: Player, rng: Rng): Contract {
  const round = p.draftedRound!;
  const slot = p.draftedPick!;
  if (round > 2) return rookieContract(state,round,rng,slot);
  const cap = salaryCap(state.season-p.yearsPro,state.season);
  const apy = Math.round(cap * rookieSlotShare(slot) / 10000) * 10000;
  const c = leagueContract(state,rng,apy,4,state.season,4,true,round);
  c.rookieOrigin = "draft";
  if (round === 2) {
    // Total protection includes the signing bonus. The 2026 observed
    // boundary is pick 48. Earlier classes had less protection.
    const through = p.yearsPro === 0 ? 48 : p.yearsPro === 1 ? 40 : 32;
    const share = 1 - Math.max(0,slot-through) * (p.yearsPro === 1 ? .025 : .02);
    let cash = Math.max(0,Math.round(4*apy*share)-c.signingBonus);
    c.guaranteedYears = 0;
    while (c.guaranteedYears < c.years && cash >= c.baseSalary[c.guaranteedYears]) {
      cash -= c.baseSalary[c.guaranteedYears++];
    }
    if (cash) c.partialGuarantee = cash;
  }
  return c;
}

function elapsed(c: Contract, n: number) {
  if (n > c.guaranteedYears) delete c.partialGuarantee;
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

// A player's quote depends only on his own attributes and signing date.
// In particular, the same deal follows him to any club that can afford it.
export function openingVeteranDeal(state: GameState, p: Player) {
  const rng = new Rng(state.seed ^ Math.imul(p.id,0x45d9f3b));
  const term = p.draftedRound ? 4 : 3;
  const maxYears = p.age >= 34 || p.ovr < 58 ? 1 : p.age >= 32 || p.ovr < 65 ? 2 : p.age >= 30 ? 3 : 5;
  const years = clamp(Math.round(rng.normal(3.2,1.2)),1,maxYears);
  const used = rng.int(0,Math.min(years-1,p.yearsPro-term));
  const cap = salaryCap(state.season,state.season);
  const market = marketApy(p.ovr,p.pos,p.age-used,state.season,state.season);
  const minimum = veteranMinimum(p.yearsPro);
  const ceiling = Math.min(cap*MAX_CONTRACT_SHARE, positionalCeiling(p.pos,p.age,cap),
    p.ovr < 55 ? 1250000 : market * 1.25 + 1500000);
  const quote = market * rng.float(.96,1.04) + establishedDepthPremium(p.pos,p.ovr,market,cap);
  const apy = clamp(Math.round(quote/50000)*50000,minimum,Math.floor(ceiling/50000)*50000);
  return elapsed(leagueContract(state,rng,apy,years,state.season-used,defaultGuaranteedYears(apy,years),
    false,undefined,minimum),used);
}

// Before fitting the rest of the roster, place surplus starter contracts
// with clubs whose current QB room is cheaper. Keep rookie cohorts intact.
function placeVeteranQuarterbacks(state: GameState, cap: number) {
  const qbs = state.players.filter(p => p.pos === "QB");
  const pay = (p: Player) => p.contract?.apy ?? 0;
  const paid = (p: Player) => pay(p) > cap * BACKUP_QB_APY_SHARE;
  const bestFree = Math.max(...qbs.filter(p => p.teamId === null).map(p => p.ovr));
  const rooms = state.teams.map(t => qbs.filter(p => p.teamId === t.id)
    .sort((a,b) => b.ovr-a.ovr || a.id-b.id));
  const extras = rooms.flatMap(room => room.filter(paid).slice(1))
    .sort((a,b) => pay(b)-pay(a) || a.id-b.id);
  for (const veteran of extras) {
    const home = rooms[veteran.teamId!];
    // A modest bridge can coexist with a starter. Prefer clubs without
    // even that commitment, then the largest upgrade at the position.
    const choices = rooms.filter(room => room !== home && room[0].ovr < veteran.ovr &&
      (!room.some(paid) || (pay(veteran) >= .05*cap && room.every(p => pay(p) < .05*cap))))
      .sort((a,b) => Number(a.some(paid))-Number(b.some(paid)) || a[0].ovr-b[0].ovr);
    for (const room of choices) {
      const outgoing = room.slice().reverse().find(p => p.yearsPro >= 4 &&
        (p.ovr + 4 > bestFree || home.filter(q => q !== veteran && q.ovr + 4 > bestFree).length >= 2));
      if (!outgoing) continue;
      room[room.indexOf(outgoing)] = veteran;
      room.sort((a,b) => b.ovr-a.ovr || a.id-b.id);
      home[home.indexOf(veteran)] = outgoing;
      [veteran.teamId,outgoing.teamId] = [outgoing.teamId,veteran.teamId];
      [veteran.number,outgoing.number] = [outgoing.number,veteran.number];
      break;
    }
  }
}

// Match pre-priced veterans to openings. This constructs the inherited
// league, so changing a placement is not a cut and creates no dead charge.
function fitRosters(state: GameState, cap: number) {
  const cost = (p: Player) => capHit(p.contract);
  const movable = (p: Player) => p.yearsPro >= 4 && p.pos !== "QB" && p.pos !== "K" && p.pos !== "P";
  const clubs = state.teams.map(t => {
    const roster = state.players.filter(p=>p.teamId===t.id);
    const room = cap - t.deadCap - roster.reduce((n,p)=>n+cost(p),0);
    // Freeze the outlook before placement so a single signing cannot
    // change the plan mid-market. Every club uses its own front office.
    const {posture} = teamOutlook(state,t.id);
    const office = frontOffice(state,t.id);
    const cushion = posture==="rebuild" ? .11 : posture==="retool" ? .045 : .012;
    const reserve = cap * (cushion + .04*(1-office.capAggression));
    return {roster,room,reserve,posture,office};
  });
  const unsigned = state.players.filter(p=>p.teamId===null && movable(p) && p.age<=32);
  for (const p of unsigned) p.contract = openingVeteranDeal(state,p);
  function exchange(out: Player, into: Player) {
    const savings = cost(out)-cost(into);
    const club = clubs[out.teamId!];
    club.room += savings;
    club.roster[club.roster.indexOf(out)] = into;
    if (into.teamId !== null) {
      const buyer = clubs[into.teamId];
      buyer.room -= savings;
      buyer.roster[buyer.roster.indexOf(into)] = out;
    } else {
      unsigned[unsigned.indexOf(into)] = out;
      into.draftClassSeason = state.season-into.yearsPro-1;
    }
    [out.teamId,into.teamId] = [into.teamId,out.teamId];
    [out.number,into.number] = [into.number,out.number];
  }

  // Do not turn an expensive starter into a backup for a marginal gain.
  const fits = (incumbent: Player, incoming: Player) =>
    cost(incumbent) <= .02 * cap || incoming.ovr >= incumbent.ovr + 7;

  // Keep a small injury reserve. Prefer shedding expensive depth to
  // breaking up the starting lineup. A buyer has to gain a starter.

  for (const seller of clubs.slice().sort((a,b)=>a.room-b.room)) {
    while (seller.room < seller.reserve) {
      let best: {out:Player, into:Player, score:number} | undefined;
      for (const out of seller.roster) {
        if (!movable(out) || cost(out)<=1250000) continue;
        const next = seller.roster.filter(p=>p.pos===out.pos && p!==out)
          .sort((a,b)=>b.ovr-a.ovr)[STARTERS[out.pos]-1]?.ovr ?? 0;
        const consider = (into:Player, gain:number) => {
          const savings = cost(out)-cost(into);
          if (savings<=0) return;
          const loss = Math.max(0,out.ovr-Math.max(next,into.ovr));
          const buyer = into.teamId===null ? null : clubs[into.teamId];
          // Compete harder for a starter when several acquisitions fit.
          // This changes placement priority only, never the contract.
          const urgency = buyer ? 1 + 9 * Math.max(0,buyer.room/cap-.20) : 1;
          const priority = buyer ? (buyer.office.posBias[out.pos] ?? 1) * urgency *
            (buyer.posture==="contend" ? 1.5 : buyer.posture==="rebuild" ? .75 : 1) : .6;
          const score = (Math.min(savings,seller.reserve-seller.room)/1e6 + Math.min(8,gain)*.5)
            * priority/(2+loss);
          if (!best || score>best.score) best = {out,into,score};
        };
        for (const buyer of clubs) {
          if (buyer===seller || buyer.room<=buyer.reserve) continue;
          if (buyer.posture==="rebuild" && out.age>=30 && buyer.room<cap*.30) continue;
          const unit = buyer.roster.filter(p=>p.pos===out.pos).sort((a,b)=>b.ovr-a.ovr);
          const gain = out.ovr-unit[STARTERS[out.pos]-1].ovr;
          if (gain<2 || !fits(unit[STARTERS[out.pos]-1],out)) continue;
          const into = unit.slice(STARTERS[out.pos]-1).reverse().find(p=>
            movable(p) && buyer.room-(cost(out)-cost(p))>=buyer.reserve);
          if (into) consider(into,gain);
        }
        for (const p of unsigned) if (p.pos===out.pos) consider(p,0);
      }
      if (!best) {
        // The finite pool might have no affordable player at a required
        // position. Try a street veteran before sacrificing compliance.
        if (seller.room>=0) break;
        const out = seller.roster.filter(movable).sort((a,b)=>cost(b)-cost(a))[0];
        if (!out || cost(out)<=1250000) break;
        const rng = new Rng(state.seed ^ out.id);
        const into = makePlayer(rng,state.nextPlayerId++,{pos:out.pos,age:27,targetOvr:47,
          season:state.season,usedNames:namePool(state.players),openingName:true});
        into.contract = openingVeteranDeal(state,into);
        if (cost(into)>=cost(out)) break;
        unsigned.push(into);
        state.players.push(into);
        best = {out,into,score:0};
      }
      exchange(best.out,best.into);
    }
  }

  // Use available room on clear starting upgrades, including veterans
  // blocked by a stronger starter elsewhere. Keep young players rostered.
  const positions = POSITIONS.filter(pos=>!["QB","K","P"].includes(pos));
  // Route expensive veteran depth to a real opening before shopping for
  // upgrades. Only exchange reserves for reserves on the seller's side.
  // The buyer must improve a weak job and be able to carry the full cost.
  const unitAt = (club: typeof clubs[number], pos: Player["pos"]) =>
    club.roster.filter(p => p.pos === pos).sort((a,b) => b.ovr-a.ovr);
  for (const seller of clubs) {
    if (!positions.some(pos => unitAt(seller,pos)[STARTERS[pos]-1].ovr < 65)) continue;
    const spare = positions.flatMap(pos => unitAt(seller,pos).slice(STARTERS[pos]))
      .filter(p => movable(p) && cost(p) > .02 * cap).sort((a,b) => cost(b)-cost(a));
    for (const veteran of spare) {
      const jobs = STARTERS[veteran.pos];
      let best: {out:Player, score:number} | undefined;
      for (const buyer of clubs) {
        if (seller === buyer || (buyer.posture === "rebuild" && veteran.age >= 30)) continue;
        const group = unitAt(buyer,veteran.pos);
        const starter = group[jobs-1];
        if (starter.ovr >= 65 || veteran.ovr < starter.ovr + 3) continue;
        const out = group.slice(jobs-1).reverse().find(p => movable(p) && cost(p) < cost(veteran) &&
          buyer.room - cost(veteran) + cost(p) >= buyer.reserve);
        if (!out) continue;
        const score = (veteran.ovr-starter.ovr) * (buyer.office.posBias[veteran.pos] ?? 1);
        if (!best || score > best.score) best = {out, score};
      }
      if (best) exchange(veteran, best.out);
    }
  }
  const pool = [...unsigned,...clubs.flatMap(c=>positions.flatMap(pos=>
    c.roster.filter(p=>p.pos===pos).sort((a,b)=>b.ovr-a.ovr).slice(STARTERS[pos]).filter(movable)))]
    .filter(p=>p.age<=32 && p.ovr>=65).sort((a,b)=>b.ovr-a.ovr || a.id-b.id);
  for (let pass=0;pass<6;pass++) {
    for (const club of clubs.slice().sort((a,b)=>b.room-a.room)) {
      // A rebuilding team can use part of its discretionary cushion on
      // young starters if several units lack even a bridge starter.
      const exposed = positions.filter(pos => unitAt(club,pos)[STARTERS[pos]-1].ovr < 65).length;
      const bridge = club.posture === "rebuild" && exposed >= 3;
      const floor = bridge ? Math.max(.065 * cap, club.reserve - .045 * cap) : club.reserve;
      if (club.room <= floor) continue;
      const pauseUpgrades = club.posture==="rebuild" && pass>=2 && club.room<cap*.22;
      const needs = positions.map(pos=>{
        const unit = club.roster.filter(p=>p.pos===pos).sort((a,b)=>b.ovr-a.ovr);
        const starter = unit[STARTERS[pos]-1];
        if (starter.ovr>=65 && (bridge || pauseUpgrades || club.room < cap*.12)) return;
        const out = unit.slice(STARTERS[pos]-1).reverse().find(movable);
        if (!out) return;
        const into = pool.find(p=>p.pos===pos && p.ovr>=starter.ovr+3 && fits(starter,p) && p.teamId!==out.teamId &&
          (club.posture!=="rebuild" || p.age<30 || club.room>=cap*.22) &&
          cost(p)-cost(out)<=club.room-floor && (p.teamId===null ||
            ((starter.ovr < 65 || clubs[p.teamId].room<club.room) && clubs[p.teamId].room+cost(p)-cost(out)>=clubs[p.teamId].reserve)));
        if (into) return {out,into,gain:(into.ovr-starter.ovr + Math.max(0,65-starter.ovr) + (starter.ovr<65 ? 8 : 0)) * (club.office.posBias[pos] ?? 1)};
      }).filter(x=>x!==undefined);
      const move = needs.sort((a,b)=>b.gain-a.gain)[0];
      if (!move) continue;
      exchange(move.out,move.into);
      pool.splice(pool.indexOf(move.into),1);
      if (pool.includes(move.out)) pool.splice(pool.indexOf(move.out),1);
    }
  }
  for (const p of unsigned) p.contract = null;
  if (clubs.some(c=>c.room<0)) throw new Error("Opening cap shortfall");
}

export { veteranMinimum } from "./generate";

export function openingBooks(state: GameState) {
  const rng = new Rng(state.seed ^ 0x4d89213);
  placeQuarterbacks(state);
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
    for (const p of roster) {
      const term = p.draftedRound ? 4 : 3;
      if (p.yearsPro < term) {
        const deal = p.draftedRound ? inheritedRookie(state,p,rng) : udfaContract(state,rng);
        deal.signedSeason = p.draftClassSeason!;
        p.contract = elapsed(deal,p.yearsPro);
      } else {
        p.contract = openingVeteranDeal(state,p);
      }
    }
    postCharge(state, team.id, "dead", inherited, null, "opening");
    postCharge(state, team.id, "dead", turnover, null, "inherited guarantees");
  }
  placeVeteranQuarterbacks(state,cap);
  fitRosters(state,cap);
}
