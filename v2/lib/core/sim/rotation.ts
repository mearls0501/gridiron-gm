import { Player, Position, STARTERS, Team } from "../types";

type Units = Record<Position,Player[]>;
type Personnel = {team:Team;roster:Player[];out:Set<number>;starters:Units};
const weights: Partial<Record<Position,number[]>> = {
  WR:[.90,.78,.55,.36,.15,.06], TE:[.79,.36,.15], RB:[.62,.27,.11],
  EDGE:[.71,.63,.35,.24,.07], DT:[.68,.62,.39,.25,.06],
  LB:[.89,.72,.29,.14,.06], CB:[.94,.89,.69,.28,.10,.04], S:[.94,.89,.13,.04],
};
const line: Position[] = ["OT","OG","C"];

// Schedule whole snaps by accumulated share. Keeping the deficits local to
// this game makes live play and fast simulation use the same substitutions.
export function rotation(ctx:Personnel, gameId:number) {
  const pools = new Map<Position,Player[]>();
  const owed = new Map<number,number>();
  let injuries = -1;
  let offense = 0, defense = 0;
  function pool(pos:Position) {
    if (injuries !== ctx.out.size) {
      injuries = ctx.out.size;
      pools.clear();
    }
    let list = pools.get(pos);
    if (!list) {
      const order = ctx.team.depthChart[pos] ?? [];
      const rank = (p:Player) => {const i=order.indexOf(p.id); return i<0 ? Infinity : i;};
      list = ctx.roster.filter(p=>p.pos===pos && !ctx.out.has(p.id)).sort((a,b)=>rank(a)-rank(b));
      pools.set(pos,list);
    }
    return list;
  }

  return (attack:boolean, positions:Position[], heavy:boolean, decided:boolean, lead:number):Units => {
    const count = attack ? offense++ : defense++;
    const slots = (pos:Position) => {
      if (!heavy) return STARTERS[pos];
      if (pos==="TE" || pos==="LB") return STARTERS[pos]+1;
      if (pos==="WR" || pos==="CB") return STARTERS[pos]-1;
      return STARTERS[pos];
    };
    const units = {...ctx.starters};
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
        // One reserve lineman at a time, in short series. Keep the center
        // and both tackles together except during their own relief snaps.
        selected.push(...group.slice(0,n));
        const block = Math.floor(count/4);
        if (decided || (count >= 16 && block%6===line.indexOf(pos))) {
          const series = Math.floor(block/6) + gameId;
          const slot = series%n;
          selected[slot] = group[n + series%(group.length-n)];
        }
      } else {
        const eligible = group.slice(0,shares.length);
        let total = 0;
        const rates = eligible.map((p,i)=>{
          const base = pos==="RB" ? (i===0 ? lead : (1-lead)*(i===1 ? .68 : .32)) : shares[i];
          const relief = i>=STARTERS[pos] ? (decided ? 3 : 1) : 1;
          const rate = base * relief * (count>30 ? .75+p.attrs.sta/300 : 1);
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
