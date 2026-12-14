import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { decodeSave, encodeSave } from "../store/codec";
import { assignFaces, faces, updateBostonFaces } from "./bostonPortraits";

const range = (count: number, first = 1) => Array.from({length:count}, (_, i) => i+first);
assert.equal(new Set(faces.map(f => JSON.stringify(f))).size, 193);
const original = range(53);
let assignments = assignFaces(original);
assert.deepEqual(assignments, original.map(id => [id, id-1]));
// The old modulo mapping would give everyone here the same face.
const camp = range(112).map(id => 1 + id * 65);
assignments = assignFaces([...original, ...camp], assignments);
assert.equal(new Set(assignments.map(([, slot]) => slot)).size, 165);
const locked = new Map(assignments);
assignments = assignFaces([...camp].reverse(), assignments);
assert.deepEqual(new Map(assignFaces([...original, ...camp], assignments)), locked);

// Across repeated turnover, preserve incumbents and reuse departed slots only.
for (let year=1; year<=30; year++) {
  const ids = [...original, ...range(54, 1_000_000 + year * 300)];
  const last = new Map(assignments);
  assignments = assignFaces(ids, JSON.parse(JSON.stringify(assignments)));
  const next = new Map(assignments);
  assert.equal(new Set(ids.map(id => next.get(id))).size, ids.length);
  assert(ids.every(id => next.has(id)));
  assert(assignments.length <= faces.length);
  for (const id of original) assert.equal(next.get(id), last.get(id));
}

const state = newGame({seed: 1635896769});
const rng = state.rngState;
updateBostonFaces(state);
const before = state.bostonPortraits;
const copy = decodeSave(JSON.parse(JSON.stringify(encodeSave(state))));
updateBostonFaces(copy);
assert.deepEqual(copy.bostonPortraits, before);
assert.equal(copy.rngState, rng);
console.log("Boston portraits: opening roster, 165 colliding IDs, 30 roster reshuffles, save round trip passed");
