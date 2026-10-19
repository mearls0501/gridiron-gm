import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeSave, encodeSave } from "../lib/store/codec";
import { advance } from "../lib/core/season/engine";
import { postseasonView } from "../lib/view/postseason";
const dir = process.argv[2];
const original = decodeSave(JSON.parse(readFileSync(process.env.GM_CLEVELAND_SAVE!, "utf8")));
const road = decodeSave(JSON.parse(readFileSync(process.env.GM_CLEVELAND_2029!, "utf8")));
assert.equal(original.userTeamId, 4); assert.equal(road.userTeamId, 4);
function save(label: string, state: typeof original) { state.name = `Payoff Cleveland ${label}`; writeFileSync(join(dir, label + ".json"), JSON.stringify(encodeSave(state))); }
save("original", structuredClone(original)); save("road-final", structuredClone(road));
const eliminated = structuredClone(original); eliminated.phase = "playoffs"; eliminated.week = 21;
eliminated.games = eliminated.games.filter((g) => !g.playoffRound || g.week < 21);
eliminated.playoffs!.round = "CONF"; eliminated.playoffs!.complete = false; eliminated.playoffs!.championId = null;
save("eliminated", eliminated);
const wc = structuredClone(road); wc.phase = "playoffs"; wc.week = 20;
wc.games = wc.games.filter((g) => !g.playoffRound || g.week < 20);
wc.playoffs!.round = "DIV"; wc.playoffs!.complete = false; wc.playoffs!.championId = null;
save("round-win", wc);
const beforeFinal = structuredClone(road); beforeFinal.phase = "playoffs"; beforeFinal.week = 22;
// This controlled replay must archive its own outcome once, not retain the
// original completed 2029 archive row alongside the new final.
beforeFinal.history = beforeFinal.history.filter((h) => h.season !== beforeFinal.season);
beforeFinal.games = beforeFinal.games.filter((g) => g.playoffRound !== "SB");
beforeFinal.playoffs!.round = "SB"; beforeFinal.playoffs!.complete = false; beforeFinal.playoffs!.championId = null;
// Fixed seeded coverage fork; a controlled fixture, not a fair-play continuation.
const chosen = structuredClone(beforeFinal); chosen.rngState = 20261019;
const expected = structuredClone(chosen); advance(expected);
assert.equal(expected.playoffs!.championId, 4, "fixed title coverage seed must still win");
const selection = [{ seed: chosen.rngState, championId: expected.playoffs!.championId }];
writeFileSync(join(dir, "champion-expected.json"), JSON.stringify(encodeSave(expected)));
save("title-input", chosen);
const legacy = structuredClone(road); for (const g of legacy.games) if (g.playoffRound) g.boxScore = null; save("missing-boxes", legacy);
const meta = { originalSeed: original.seed, actual2028Loss: postseasonView(original)!.loss!.id,
 actual2029Final: postseasonView(road)!.games.at(-1)!.id, titleFixtureSelection: selection,
 note: "2028 and 2029 results are captured managed-career evidence. Round checkpoints remove later recorded rounds solely for coverage. Championship is a controlled seeded fork from the captured 2029 finalists, with post-progression roster; it is not the historical 2026 title or a fair-play continuation. No scores or boxes are edited." };
writeFileSync(join(dir, "fixture-protocol.json"), JSON.stringify(meta, null, 2));
console.log("Cleveland payoff fixtures:", JSON.stringify(meta));
