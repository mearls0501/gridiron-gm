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
type Identity = Pick<Player, "firstName" | "lastName">;
const baseKey = (p: Identity) => p.firstName + " " + p.lastName.replace(/ (Jr\.|II|III|IV)$/, "");

export function namePool(players: readonly Identity[]) {
  return new Set(players.map(baseKey));
}

// Exactly three league draws as before. Decoration and collisions are isolated.
export function makeName(rng: Rng, birthYear = 2000, used?: Set<string>): Identity {
  const first = cohorts[Math.max(0, Math.min(cohorts.length - 1, Math.floor((birthYear - 1986) / 8)))];
  const alternate = new Rng(rng.state ^ 0x63dfa102);
  let firstName = first(rng.next()), lastName = family(rng.next());
  const suffix = rng.next();
  for (;;) {
    if (alternate.chance(0.023) && lastName.length < 10) {
      const second = family(alternate.next());
      if (second !== lastName && second.length < 9) lastName += "-" + second;
    }
    const key = firstName + " " + lastName;
    if (firstName !== lastName && !used?.has(key)) {
      used?.add(key);
      break;
    }
    firstName = first(alternate.next());
    lastName = family(alternate.next());
  }
  lastName += suffix < 0.042 ? " Jr." : suffix < 0.056 ? " III" : suffix < 0.067 ? " II" : suffix < 0.07 ? " IV" : "";
  return { firstName, lastName };
}
