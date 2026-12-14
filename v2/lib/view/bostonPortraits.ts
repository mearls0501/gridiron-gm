import type { GameState } from "../core/types";

// Contact-sheet boundaries in pixels. Older indices must keep their faces.
const grid = [0,157,313,470,627,783,940,1097,1254];
const sheets = [
  { src: "bos-portraits", x: [0,313,627,940,1254], y: [0,313,626,939,1254] },
  { src: "bos-squad", x: [0,205,378,552,723,900,1077,1254], y: [0,190,370,554,740,910,1084,1254] },
  { src: "bos-rookies", x: grid, y: grid },
  { src: "bos-veterans", x: grid, y: grid },
];

export const faces = sheets.flatMap(({src, x, y}) => {
  const width = x.length - 1;
  return Array.from({length: width * (y.length - 1)}, (_, cell) => {
    const col = cell % width;
    const row = Math.floor(cell / width);
    const side = Math.min(x[col+1] - x[col], y[row+1] - y[row]) - 5;
    const left = (x[col] + x[col+1] - side) / 2;
    const top = y[row] + 2;
    return {
      backgroundImage: `url(/teams/${src}.webp)`,
      backgroundSize: `${125400 / side}%`,
      backgroundPosition: `${100 * left / (1254 - side)}% ${100 * top / (1254 - side)}%`,
    };
  });
});

// Reserve one slot per player across releases, re-signings, trades and reloads.
// Departed players stay in assignment order until all unused slots are gone.
export function assignFaces(ids: number[], previous: GameState["bostonPortraits"] = []) {
  const current = new Set(ids);
  const slots = new Map<number, number>();
  const used = new Set<number>();
  for (const [id, slot] of previous) {
    if (!Number.isInteger(slot) || !faces[slot] || used.has(slot) || slots.has(id)) continue;
    slots.set(id, slot);
    used.add(slot);
  }
  const departed = Array.from(slots.keys()).filter(id => !current.has(id));
  for (const id of [...current].sort((a,b) => a-b)) {
    if (slots.has(id)) continue;
    // Preserve the opening roster in older franchises, then try an unused cell.
    let slot = (id - 1) % 65;
    if (used.has(slot) || slot < 0) slot = faces.findIndex((_, n) => !used.has(n));
    if (slot < 0) {
      const former = departed.shift();
      if (former === undefined) break; // An oversized custom roster gets initials.
      slot = slots.get(former)!;
      slots.delete(former);
    }
    slots.set(id, slot);
    used.add(slot);
  }
  return Array.from(slots.entries());
}

/** At the store boundary only. Never read by the simulation or its RNG. */
export function updateBostonFaces(s: GameState) {
  const club = s.teams.find(t => t.abbr === "BOS");
  if (!club) return;
  const ids = s.players.filter(p => p.teamId === club.id && !p.retired && !p.prospect).map(p => p.id);
  s.bostonPortraits = assignFaces(ids, s.bostonPortraits);
}
