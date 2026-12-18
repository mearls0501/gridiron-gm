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

export function openingAge(rng: Rng, starter: boolean, tilt: number) {
  const years = rng.weighted(service, i => experience[i] * Math.exp((tilt + (starter ? .055 : -.04)) * Math.min(i,10)));
  const entry = clamp(Math.round(rng.normal(years < 3 ? 23 : 22.6, 1)), 21, 25);
  return { years, age: entry + years };
}
