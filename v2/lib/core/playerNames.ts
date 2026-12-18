import { Rng } from "./rng";
import { familyNames, givenNames } from "./playerNameData";
import type { Player } from "./types";

function distribution(encoded: string) {
  let total = 0;
  const rows = encoded.split(" ").map(pair => {
    const [name, weight] = pair.split(":");
    total += Number(weight);
    return { name: name.replaceAll("_", " "), end: total };
  });
  return (roll: number) => {
    let lo = 0, hi = rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (roll * total < rows[mid].end) hi = mid;
      else lo = mid + 1;
    }
    return rows[lo].name;
  };
}

const cohorts = givenNames.map(distribution);
const family = distribution(familyNames);
// Week 1 surnames, 2022–25 (docs/nfl-reference.md, Opening leagues).
// Restore the most common names at their pooled frequency. Preserve the
// Census distribution within the rest and the same three gameplay draws.
const frequent = "Jones:130 Johnson:103 Williams:101 Smith:83 Brown:70 Jackson:63 Wilson:53 Davis:53 Thomas:52 Robinson:48 Moore:38 Allen:36 Taylor:35 Walker:33 Harris:31 Hill:31";
const common = distribution(frequent);
const entries = frequent.split(" ").map(pair => pair.split(":"));
const head = new Set(entries.map(([name]) => name));
const share = entries.reduce((sum, [,n]) => sum + Number(n), 0) / 6964;
const remainder = distribution(familyNames.split(" ").filter(row => !head.has(row.split(":")[0])).join(" "));
const openingFamily = (roll: number) => roll < share ? common(roll / share) : remainder((roll - share) / (1 - share));

type Identity = Pick<Player, "firstName" | "lastName">;
const baseKey = (p: Identity) => p.firstName + " " + p.lastName.replace(/ (Jr\.|II|III|IV)$/, "");

export function namePool(players: readonly Identity[]) {
  return new Set(players.map(baseKey));
}

// Exactly three league draws as before. Decoration and collisions are isolated.
export function makeName(rng: Rng, birthYear = 2000, used?: Set<string>, opening = false): Identity {
  const surname = opening ? openingFamily : family;
  const first = cohorts[Math.max(0, Math.min(cohorts.length - 1, Math.floor((birthYear - 1986) / 8)))];
  const alternate = new Rng(rng.state ^ 0x63dfa102);
  let firstName = first(rng.next()), lastName = surname(rng.next());
  const suffix = rng.next();
  for (;;) {
    if (alternate.chance(0.023) && lastName.length < 10) {
      const second = surname(alternate.next());
      if (second !== lastName && second.length < 9) lastName += "-" + second;
    }
    const key = firstName + " " + lastName;
    if (firstName !== lastName && !used?.has(key)) {
      used?.add(key);
      break;
    }
    firstName = first(alternate.next());
    lastName = surname(alternate.next());
  }
  lastName += suffix < 0.042 ? " Jr." : suffix < 0.056 ? " III" : suffix < 0.067 ? " II" : suffix < 0.07 ? " IV" : "";
  return { firstName, lastName };
}
