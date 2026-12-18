import { Rng, clamp } from "./rng";
import { Contract, GameState, LEAGUE_MINIMUM, MAX_CONTRACT_SHARE, Player, salaryCap } from "./types";
import { defaultGuaranteedYears, leagueContract, marketApy, positionalCeiling } from "./generate";
import { rookieContract, udfaContract } from "./offseason/draft";
import { postCharge } from "./accounting";
import { capHit } from "./select";

import { service, experience, drafted, first } from "./openingRoster";

function assignOrigins(state: GameState, rng: Rng) {
  for (const years of service) {
    const group = state.players.filter(p => p.teamId !== null && p.yearsPro === years);
    // A noisy preference for talent leaves room for both busts and late finds.
    const ranked = group.map(p => ({ p, score: p.ovr + rng.normal(0, 10) -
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

export function openingBooks(state: GameState) {
  const rng = new Rng(state.seed ^ 0x4d89213);
  assignOrigins(state,rng);
  const cap = salaryCap(state.season,state.season);
  for (const team of state.teams) {
    const roster = state.players.filter(p=>p.teamId===team.id);
    // Budget inherited charges inside the original spending envelope. This is
    // a scenario spread, not an estimate of the NFL's opening dead-cap median.
    const inherited = Math.round(cap * (.01 + .20 * rng.next() ** 2) / 10000) * 10000;
    postCharge(state, team.id, "dead", inherited, null, "opening");
    const target = cap * rng.float(.80,.94) - team.deadCap;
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
        const years = clamp(Math.round(rng.normal(3.2,1.2)),1,5);
        const used = rng.int(0,Math.min(years-1,p.yearsPro-term));
        const market = marketApy(p.ovr,p.pos,p.age,state.season,state.season);
        const limit = Math.min(cap*MAX_CONTRACT_SHARE, positionalCeiling(p.pos,p.age,cap));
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
        const apy = clamp(Math.round(adjusted/50000)*50000, LEAGUE_MINIMUM, ceiling);
        p.contract = elapsed(leagueContract(state,rng,apy,years,state.season-used,defaultGuaranteedYears(apy,years)),used);
        total += capHit(p.contract);
      }
      return total;
    }
    let low = 0, high = 3;
    for (let i=0;i<10;i++) {
      const mid = (low+high)/2;
      if (price(mid)>target) high=mid;
      else low=mid;
    }
    price(low);
  }
}
