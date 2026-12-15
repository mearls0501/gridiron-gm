import assert from "node:assert/strict";
import { FRANCHISES, PRIOR_CLUBS } from "./names";
import { makeName, namePool } from "./playerNames";
import { Rng } from "./rng";
import { newGame } from "./newGame";
import { generateSchedule } from "./schedule";
import { migrateSave } from "../store/migrations";

const rng = new Rng(42), control = new Rng(42);
const identity = makeName(rng, 2002);
const pool = namePool([identity]);
const again = makeName(control, 2002, pool);
assert.notDeepEqual(again, identity);
assert.equal(pool.size, 2);
assert.equal(control.state, rng.state);
const used = new Set<string>();
for (let i = 0; i < 20000; i++) makeName(rng, 1987 + i % 60, used);
assert.equal(used.size, 20000);
console.log("ok    20,000 unique names. Collision rerolls leave the simulation stream untouched.");

for (const seed of [42, 12345, 216]) {
  const st = newGame({ seed, userTeamId: 4, clevelandDome: true });
  const old = newGame({ seed, userTeamId: 4 });
  assert.equal(namePool(st.players).size, st.players.length);
  assert.deepEqual(st.players, old.players);
  const a = new Rng(st.rngState), b = new Rng(old.rngState);
  const games = generateSchedule(st, a), outdoor = generateSchedule(old, b);
  const home = games.filter(g => g.homeId === 4);
  assert.ok(home.length >= 8);
  for (const [index, game] of games.entries()) {
    if (game.homeId === 4) assert.equal(game.conditions?.weather.dome, true);
    else assert.deepEqual(game, outdoor[index]);
  }
  assert.equal(a.state, b.state);
  console.log("ok    seed", seed, st.players.length, "unique players and", home.length, "indoor home dates");
}
const fixture = {
  saveVersion: 6,
  teams: FRANCHISES.map(t => ({ ...t, name: PRIOR_CLUBS[t.abbr] ?? t.name })),
  players: [{ firstName: "James", lastName: "Bridges" }],
  log: [{ kind: "result", text: "Buffalo Blizzard beat Kansas City Stampede" },
    { kind: "trade", text: "James Bridges signed with the Bridges" }],
};
migrateSave(fixture);
assert.deepEqual(fixture.teams, FRANCHISES);
assert.equal(fixture.log[0].text, "Buffalo Stampede beat Kansas City Drovers");
assert.equal(fixture.log[1].text, "James Bridges signed with the Knights");
assert.equal(fixture.players[0].lastName, "Bridges");
console.log("ok    prior franchises migrate once, including the two different Stampede clubs");
