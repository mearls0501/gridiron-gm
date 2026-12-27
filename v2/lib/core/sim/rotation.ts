import { Rng, clamp } from "../rng";
import { Player, Position, STARTERS, Team } from "../types";

type Units = Record<Position,Player[]>;
type Personnel = {team:Team;roster:Player[];out:Set<number>;starters:Units};
const weights: Partial<Record<Position,number[]>> = {
  WR:[.90,.78,.55,.36,.15,.06], TE:[.79,.36,.15], RB:[.62,.27,.11],
  EDGE:[.71,.63,.35,.24,.07], DT:[.68,.62,.39,.25,.06],
  LB:[.89,.72,.29,.14,.06], CB:[.94,.89,.69,.28,.10,.04], S:[.94,.89,.13,.04],
};
const line: Position[] = ["OT","OG","C"];

// A young first reserve can earn a package behind a veteran. The chart
// determines the player. A large readiness gap or a young incumbent
// keeps the ordinary split, even for a high draft pick.
function apprentice(group:Player[], pos:Position): boolean {
  const index = STARTERS[pos];
  const reserve = group[index], incumbent = group[index-1];
  return !!reserve && reserve.yearsPro <= 2 && reserve.age <= 25 &&
    reserve.age < reserve.peakAge && reserve.pot >= reserve.ovr + 4 &&
    incumbent.age > 25 && reserve.ovr >= incumbent.ovr - 10;
}

// Schedule whole snaps by accumulated share. Keeping the deficits local to
// this game makes live play and fast simulation use the same substitutions.
export function rotation(ctx:Personnel, gameId:number, seed = 0) {
  // A club commits to packages for the game. Keep the play stream untouched
  // and rebuild the eligible players (not the script) after an injury.
  // See nfl-reference, Section 5 weekly personnel depth.
  const plan = new Rng(seed ^ gameId ^ Math.imul(ctx.team.id + 1, 0x9e3779b9));
  const wide = plan.float(.06, 1.12);
  const dime = plan.float(0, 1.95);
  const thirdBack = plan.chance(.60) ? plan.float(.07, .55) : 0;
  const lineWork = plan.next();
  const reserveIndex = plan.int(0, line.length - 1);
  const startBlock = plan.int(2, 6);
  const trialLength = plan.int(5, 6);
  const pools = new Map<Position,Player[]>();
  const owed = new Map<number,number>();
  const packages = new Set<Position>();
  let injuries = -1;
  let offense = 0, defense = 0, reliefSnaps = 0;
  function pool(pos:Position) {
    if (injuries !== ctx.out.size) {
      injuries = ctx.out.size;
      pools.clear();
      packages.clear();
    }
    let list = pools.get(pos);
    if (!list) {
      const order = ctx.team.depthChart[pos] ?? [];
      const rank = (p:Player) => {const i=order.indexOf(p.id); return i<0 ? Infinity : i;};
      list = ctx.roster.filter(p=>p.pos===pos && !ctx.out.has(p.id)).sort((a,b)=>rank(a)-rank(b));
      pools.set(pos,list);
      if (apprentice(list,pos)) packages.add(pos);
    }
    return list;
  }

  return (attack:boolean, positions:Position[], heavy:boolean, decided:boolean, lead:number, shortYardage = false):Units => {
    const count = attack ? offense++ : defense++;
    if (attack) reliefSnaps = decided ? reliefSnaps + 1 : 0;
    const slots = (pos:Position) => {
      if (!heavy) return STARTERS[pos];
      if (pos==="TE" || pos==="LB") return STARTERS[pos]+1;
      if (pos==="WR" || pos==="CB") return STARTERS[pos]-1;
      return STARTERS[pos];
    };
    const units = {...ctx.starters};
    // Preserve the five-man unit. One close competition can earn a
    // sustained trial. Otherwise spell a single backup for a short stretch.
    const block = Math.floor(count/4);
    let spell: Position | undefined;
    if (attack && block >= startBlock) {
      const available = line.filter(pos => pool(pos).length > STARTERS[pos]);
      const trials = available.filter(pos => packages.has(pos) &&
        pool(pos)[STARTERS[pos]].ovr >= pool(pos)[STARTERS[pos]-1].ovr-5);
      const options = trials.length ? trials : available;
      const length = trials.length ? trialLength : lineWork < .48 ? 0 : lineWork < .86 ? 1 : 3;
      if (options.length && block < startBlock + length) spell = options[reserveIndex % options.length];
    }
    const used = new Set<number>();
    for (const pos of positions) {
      const n = slots(pos);
      const group = pool(pos);
      const selected: Player[] = [];
      const shares = weights[pos];
      if (pos==="QB") {
        const qb = ctx.starters.QB[decided ? 1 : 0] ?? ctx.starters.QB[0];
        if (qb) selected.push(qb);
      } else if (group.length <= n || !count) {
        selected.push(...group.slice(0,n));
      } else if (!shares) {
        // In a decided game let every room rest its last starter.
        selected.push(...group.slice(0,n));
        if (decided || spell===pos) {
          // A second reserve only follows the first in extended cleanup.
          const deeper = reliefSnaps > 4 && group.length > n+1;
          selected[n-1] = group[deeper ? n+1 : n];
        }
      } else {
        const eligible = group.slice(0, pos === "RB" && !thirdBack && !decided ? 2 : shares.length);
        let total = 0;
        const rates = eligible.map((p,i)=>{
          let base = shares[i];
          if (pos === "RB") {
            // Keep short-yardage priority. A passing-down back earns work
            // even when the lead runner dominates carries.
            const first = shortYardage ? lead : clamp(.60 + (lead - .645) * .78, .42, .86);
            const third = eligible.length < 3 ? 0 : decided ? .45 : thirdBack;
            base = i === 0 ? first : (1-first) * (i === 1 ? 1-third : third);
          }
          if (i >= STARTERS[pos]) {
            if (pos === "WR") base *= wide;
            if (pos === "CB" || pos === "S") {
              const development = pos === "S" && i === STARTERS[pos] && packages.has(pos);
              base *= development ? Math.max(.90, dime) : dime * .86;
            }
          }
          const relief = i>=STARTERS[pos] ? (decided ? 3 : 1) : 1;
          // More work for the second back, a reserve safety
          // package, and extra series for the first reserve elsewhere.
          const role = packages.has(pos) && i===STARTERS[pos]
            ? pos==="S" ? 3 : pos==="RB" ? 1.75 : 1.45 : 1;
          const rate = base * role * relief * (count>30 ? .75+p.attrs.sta/300 : 1);
          total += rate;
          return rate;
        });
        for (const [i,p] of eligible.entries()) owed.set(p.id,(owed.get(p.id) ?? 0)+rates[i]*n/total);
        const chosen = eligible.slice().sort((a,b)=>owed.get(b.id)!-owed.get(a.id)!).slice(0,n);
        for (const p of eligible) if (chosen.includes(p)) {
          selected.push(p);
          owed.set(p.id,owed.get(p.id)!-1);
        }
      }
      units[pos]=selected.filter(p=>!used.has(p.id));
      for (const p of units[pos]) used.add(p.id);
    }
    // An injury can empty a room. Fill only after all natural positions
    // have their men, so an emergency substitute never plays two slots.
    for (const pos of positions) {
      const n = slots(pos);
      while (units[pos].length < n) {
        const available = (p:Player) => !ctx.out.has(p.id) && !used.has(p.id) && p.pos!=="K" && p.pos!=="P";
        const similar = line.includes(pos) ? line : positions;
        const spare = ctx.roster.find(p=>available(p) && similar.includes(p.pos))
          ?? ctx.roster.find(p=>available(p) && positions.includes(p.pos))
          ?? ctx.roster.find(available);
        if (!spare) throw new Error("Insufficient healthy players for a scrimmage unit");
        units[pos].push(spare);
        used.add(spare.id);
      }
    }
    return units;
  };
}
