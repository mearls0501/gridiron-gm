/**
 * Visual review 2026-12-09: a retired player is not a free agent. Read-only
 * view helpers; nothing here writes the save.
 *
 * Run: npx tsx lib/view/retiredPlayer.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { blankSeasonLine } from "../core/season/stats";
import { isRetiredPlayer, retiredLine, retiredSummary } from "./retiredPlayer";

const state = newGame({ seed: 20261209 });
const vet = state.players.find((p) => p.teamId === 3 && p.pos === "QB" && !p.prospect)!;
assert.ok(vet);
const club = state.teams[3];
const a = blankSeasonLine(state.season, 3);
a.games = 17; a.gamesStarted = 17;
const b = blankSeasonLine(state.season + 1, 3);
b.games = 12; b.gamesStarted = 9;
vet.stats = [b, a];

assert.equal(isRetiredPlayer(vet), false, "an active player is not retired");
assert.equal(retiredSummary(vet), null);

// Retirement leaves teamId null, the same as an unsigned free agent.
vet.retired = true;
vet.teamId = null;
vet.contract = null;
vet.retiredSeason = state.season + 1;
assert.equal(isRetiredPlayer(vet), true);
const s = retiredSummary(vet)!;
assert.equal(s.retiredSeason, state.season + 1);
assert.equal(s.lastTeamId, 3, "last club comes from his latest season line");
assert.equal(s.seasons, 2);
assert.equal(s.games, 29);
assert.equal(s.gamesStarted, 26);
assert.equal(retiredLine(state, vet), `Retired after ${state.season + 1} · last club ${club.abbr}`);
assert.ok(!/free agent/i.test(retiredLine(state, vet)), "never reads as a free agent");

// Older saves without retiredSeason fall back to the last played season.
delete vet.retiredSeason;
assert.equal(retiredSummary(vet)!.retiredSeason, state.season + 1);

// An unsigned free agent is still a free agent.
const fa = state.players.find((p) => p.teamId === null && !p.prospect && !p.retired);
if (fa) assert.equal(isRetiredPlayer(fa), false);

console.log("ok    retired player — not a free agent, retirement season and last club");
