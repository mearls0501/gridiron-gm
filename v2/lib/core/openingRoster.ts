import { Rng, clamp } from "./rng";
import { Position, POSITION_MIN, ROSTER_LIMIT } from "./types";
// Week 1, 2022–25. See docs/nfl-reference.md, "Opening leagues".
// Start with legal minima. No separate long snapper in this game. Leave
// the specialist slots alone and distribute the flex spots among units.
export function openingCounts(rng: Rng) {
  const counts = { ...POSITION_MIN };
  counts.QB = rng.chance(59/128) ? 3 : 2;
  counts.RB = rng.pick([3, 4, 4, 5]);
  counts.WR = rng.pick([5, 6, 6, 7]);
  counts.TE = rng.pick([3, 3, 4, 4]);
  const flex: Position[] = ["OT","OG","OG","EDGE","EDGE","DT","LB","LB","CB","CB","S","S"];
  for (const pos of rng.shuffle(flex).slice(0, ROSTER_LIMIT - Object.values(counts).reduce((a,b)=>a+b,0))) counts[pos]++;
  return counts;
}

// Experience frequencies, then mean drafted and top-32 survivors per class.
// The high-experience tail is pooled. These describe survivors, not draft odds.
export const experience = [274,246,227,204,177,160,131,104,78,48,31,23,15,9,6,4,2,1,1];
export const drafted = [213,194,172,154,132,116,98,80,59,36,23,17,11,6,4,3,2,1,1];
export const first = [30,31,29,28,26,25,23,20,17,10,8,6,4,3,2,1,1,0,0];
export const service = experience.map((_, i) => i);

// Oldest Week 1 ages in the 2022–25 sample, grouped as in nflverse.
// Draw from surviving classes rather than clipping older players to one age.
export const openingMaxAge: Record<Position, number> = {
  QB:45, K:41, P:40, TE:40, OT:38, OG:38, C:38, EDGE:39, DT:39,
  WR:38, RB:35, CB:36, S:36, LB:36,
};

export function openingAge(rng: Rng, starter: boolean, tilt: number, pos: Position, target: number, rookieWeight: number) {
  const longCareer = pos === "QB" || pos === "P" || pos === "K";
  const bias = longCareer ? .14 : pos === "RB" || pos === "CB" || pos === "S" || pos === "WR" ? -.06 : 0;
  // Match established stars to veteran cohorts. Giving an entire top
  // unit rookie deals creates artificial room even on contending clubs.
  const minimum = target >= 88 ? 4 : target >= 79 ? 1 : 0;
  const role = starter ? (target >= 76 ? .10 : .055) : -.065;
  // Exceptional skill at advanced ages is rarer outside QB and specialists.
  const elite = !longCareer && target >= 85;
  // Surviving a decade is much less common for replacement depth.
  // The sparse 14+ cohort already has a separate survival weight.
  const veteranWeight = target < 67 ? .30 : .85;
  const years = rng.weighted(service, i =>
    i < minimum || i + 21 > openingMaxAge[pos] ? 0 :
    experience[i] * (i === 0 ? rookieWeight : 1) * (elite ? Math.exp(-.65 * Math.max(0,i-7)) : 1) *
    (longCareer ? 1 : i >= 14 ? .25 : i >= 10 ? veteranWeight : 1) * Math.exp((tilt + bias + role) * Math.min(i,10)));
  const entry = clamp(Math.round(rng.normal(years < 3 ? 23 : longCareer ? 22.6 : 22.45, 1)), 21, Math.min(years === 0 ? 24 : 25, openingMaxAge[pos] - years));
  return { years, age: entry + years };
}
