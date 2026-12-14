import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { decodeSave, encodeSave } from "../store/codec";
import { portraitCount, portraitStyle, updatePortraits } from "./portraits";

const styles = Array.from({length: portraitCount}, (_, i) => JSON.stringify(portraitStyle(i)));
assert.equal(new Set(styles).size, portraitCount);
const state = newGame({ seed: 1635896769 });
const rng = state.rngState;
const [first, second] = state.players;
state.bostonPortraits = [[first.id, 44], [second.id, 44]];
updatePortraits(state);
assert.equal(first.portrait, 44);
assert.equal(state.bostonPortraits, undefined);
const slots = new Map(state.players.map(p => [p.id, p.portrait]));
assert.equal(new Set(slots.values()).size, state.players.length);
assert(state.players.every(p => portraitStyle(p.portrait)));
assert.equal(new Set(state.players.map(p => p.teamId).filter(id => id !== null)).size, 32);
first.teamId = 14;
second.teamId = null;
const copy = decodeSave(JSON.parse(JSON.stringify(encodeSave(state))));
copy.players.reverse();
updatePortraits(copy);
for (const player of copy.players) assert.equal(player.portrait, slots.get(player.id));
assert.equal(copy.rngState, rng);

// Exhaust the library, then retire one player and admit a rookie.
copy.players = Array.from({length: portraitCount + 1}, (_, id) => ({...first, id, portrait: undefined}));
updatePortraits(copy);
assert.equal(copy.players[portraitCount].portrait, undefined);
copy.players[25].retired = true;
updatePortraits(copy);
assert.equal(copy.players[portraitCount].portrait, 25);
assert.equal(new Set(copy.players.filter(p => !p.retired).map(p => p.portrait)).size, portraitCount);
console.log("Portraits passed", state.players.length, "unique league assignments across 32 clubs, free agents and prospects");
