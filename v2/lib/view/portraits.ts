import type { GameState } from "../core/types";

// Contact-sheet boundaries in pixels. Older indices must keep their faces.
const grid = [0,157,313,470,627,783,940,1097,1254];
const sheets = [
  { src: "bos-portraits", x: [0,313,627,940,1254], y: [0,313,626,939,1254] },
  { src: "bos-squad", x: [0,205,378,552,723,900,1077,1254], y: [0,190,370,554,740,910,1084,1254] },
  { src: "bos-rookies", x: grid, y: grid },
  { src: "bos-veterans", x: grid, y: grid },
];

const legacy = sheets.flatMap(({src, x, y}) => {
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

// Each sheet contains 100 square portraits, with the outer pixel inset to
// prevent adjacent cells bleeding through at fractional zoom levels.
const sheetCount = 50;
export const portraitCount = legacy.length + sheetCount * 100;

export function portraitStyle(slot?: number) {
  if (slot === undefined || slot < 0 || slot >= portraitCount) return;
  if (slot < legacy.length) return legacy[slot];
  const index = slot - legacy.length;
  const col = index % 10;
  const row = Math.floor(index / 10) % 10;
  const offset = (n: number) => 100 * (112 * n + 1) / (1120 - 110);
  return {
    backgroundImage: `url(/teams/players/${Math.floor(index / 100)}.webp)`,
    backgroundSize: `${112000 / 110}%`,
    backgroundPosition: `${offset(col)}% ${offset(row)}%`,
  };
}

/** Preserve every living player's portrait, including prospects and free agents.
 * Released slots are available only once their player retires or leaves the save.
 * The engine never draws from its RNG for artwork. */
export function updatePortraits(state: GameState) {
  const old = state.bostonPortraits && new Map(state.bostonPortraits);
  const used = new Uint8Array(portraitCount);
  const pending = [];
  for (const player of state.players) {
    if (player.retired) {
      if (player.portrait !== undefined) delete player.portrait;
      continue;
    }
    const slot = player.portrait ?? old?.get(player.id);
    if (slot !== undefined && Number.isInteger(slot) && slot >= 0 && slot < portraitCount && !used[slot]) {
      used[slot] = 1;
      if (slot !== player.portrait) player.portrait = slot;
    } else {
      pending.push(player);
    }
  }
  if (old) delete state.bostonPortraits;
  // Keep consecutive player IDs together so opening a roster fetches few sheets.
  // If a custom save exceeds capacity, show initials instead of duplicating a face.
  let free = 0;
  for (const player of pending.sort((a,b) => a.id - b.id)) {
    while (free < portraitCount && used[free]) free++;
    if (free < portraitCount) player.portrait = free++;
    else delete player.portrait;
  }
}
