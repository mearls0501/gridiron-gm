import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { preset, presetName, normalizeDifficulty, presets, type Level } from "./difficulty";
import { teamCap, unusedCapSpace } from "./select";
import { officeExtensionTerms, tagWindowCap } from "./offseason/contracts";
import { proposeFromUser, picksOwnedBy } from "./trades";
import { ownerJobView } from "./owner";
import { getIntel, scoutQuality, veteranIntel } from "./scouting";
import { advance } from "./season/engine";

const opts = { seed: 327, userTeamId: 0 };
const s = newGame(opts);
const old = newGame(opts);
const rookie = newGame({ ...opts, settings: { difficulty: preset(0) } });
assert.deepEqual(s.players, rookie.players);
assert.equal(s.rngState, rookie.rngState);
assert.deepEqual(normalizeDifficulty(), preset(2));
assert.deepEqual(normalizeDifficulty({ cap: 4, owner: -1 as Level }), preset(2));
presets.forEach((name, i) => assert.equal(presetName(preset(i as Level)), name));
s.settings!.difficulty = preset(2);
advance(s);
advance(old);
advance(s);
advance(old);
assert.equal(s.week, 2);
assert.deepEqual(s.games, old.games);
assert.deepEqual(s.players, old.players);
assert.equal(s.rngState, old.rngState);
console.log("PASS Same opening league, legacy and All-Pro match after one week");

const p = s.players.find(x => x.teamId === 0 && x.ovr > 75)!;
const other = s.players.find(x => x.teamId === 1 && x.ovr > 70)!;
const prospect = s.players.find(x => x.prospect)!;
const pick = picksOwnedBy(s, 1)[0];
const get = [{ kind: "pick" as const, season: pick.season, round: pick.round, originalTeamId: pick.originalTeamId }];
const probe = (level: Level) => {
  s.settings!.difficulty = preset(level);
  const board = getIntel(s, prospect);
  const veteran = veteranIntel(s, other);
  return { room: teamCap(s, 0).space, tag: tagWindowCap(s, 0).space, cpuRoom: teamCap(s, 1).space,
    unused: unusedCapSpace(s, 0), ask: officeExtensionTerms(s, 0, p).apy,
    patience: ownerJobView(s, 0)!.owner.patience, cpu: scoutQuality(s, 1),
    spread: board.ovrHigh - board.ovrLow, fog: veteran.ovrHigh - veteran.ovrLow,
    trade: proposeFromUser(s, 1, [], get).verdict.margin };
};
const easy = probe(0), hard = probe(4);
assert.equal(easy.room - hard.room, 25_000_000);
assert.equal(easy.tag - hard.tag, 25_000_000);
assert.equal(easy.cpuRoom, hard.cpuRoom);
assert.equal(easy.unused, hard.unused);
assert.ok(easy.ask < hard.ask && easy.patience > hard.patience);
assert.ok(easy.cpu > hard.cpu && easy.spread < hard.spread && easy.fog < hard.fog);
assert.ok(easy.trade > hard.trade);
assert.equal(proposeFromUser(s, 1, [], get).verdict.accept, false);
s.settings!.difficulty!.commissioner = true;
assert.equal(proposeFromUser(s, 1, [], get).verdict.accept, true);
assert.equal(proposeFromUser(s, 1, [], []).verdict.accept, false);
assert.equal(ownerJobView(s, 0)!.firingEnabled, false);
assert.equal(getIntel(s, prospect).ovrLow, prospect.ovr);
assert.equal(veteranIntel(s, other).potHigh, other.pot);
console.log("PASS Preset effects and commissioner overrides respect legal trades and cap carryover");
rookie.settings!.difficulty!.injuries = 0;
advance(rookie);
advance(rookie);
assert.equal(rookie.week, 2);
assert.equal(rookie.players.filter(x => x.injuryWeeks > 0).length, 0);
console.log("PASS Injury-free week");
