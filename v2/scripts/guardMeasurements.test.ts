import assert from "node:assert/strict";
import { newGame } from "../lib/core/newGame";
import { startRegularSeason } from "../lib/core/season/engine";
import { blankPlayerGameStat, blankSeasonLine, blankTeamGameStats } from "../lib/core/season/stats";
import { bandLimits, captureRushingRank5, insideBand, lockedBand, RB_PANEL, rushingPanelMean, BYE_PANEL, BYE_SEASONS_PER_PANEL, byePanelSummary, captureByeRecord, WR_PANEL, receivingPanelMean, captureReceivingRank10 } from "./guardMeasurements";
import { compareCounts, GAME_THRESHOLDS, SEASON_THRESHOLDS, REFERENCE_GAMES } from "./milestoneComparisons";
import { panelSeed, seedFor } from "./metrics";

const home = lockedBand("conditions.homeWinPct");
assert.deepEqual(home, { lo: 51.439, hi: 57.439 });
assert.ok(insideBand(51.702786377708975, home), "the default observation accepted by the lock cannot fail a second home band");
assert.ok(insideBand(home.lo, home) && insideBand(home.hi, home));
assert.ok(!insideBand(51.4389, home) && !insideBand(57.4391, home) && !insideBand(NaN, home));
assert.throws(() => lockedBand("missing.metric"), /missing locked/);
for (const b of [{}, { target: 54 }, { target: 54, tol: -1 }, { min: 58, max: 52 }, { min: NaN }]) assert.throws(() => bandLimits(b));

const samples = [1365, 1216, 1291, 1280, 1205].map((yards, i) => Object.freeze({ panel: i + 1, yards }));
assert.equal(rushingPanelMean(samples), 1271.4);
assert.ok(insideBand(rushingPanelMean(samples), lockedBand("statcheck.rb5RushYds")));
assert.ok(!insideBand(1288, lockedBand("statcheck.rb5RushYds")), "single-sample miss stays visible, while the guard measures the complete panel");
assert.throws(() => rushingPanelMean(samples.slice(0, 4)), /each standard panel/);
assert.throws(() => rushingPanelMean([...samples.slice(0, 4), samples[0]]), /each standard panel/);
assert.throws(() => rushingPanelMean([...samples.slice(0, 4), { panel: 6, yards: 1205 }]), /each standard panel/);
assert.throws(() => rushingPanelMean([...samples.slice(0, 4), { panel: 5, yards: NaN }]), /each standard panel/);
const previous = process.env.GG_SEED;
try {
  for (const panel of RB_PANEL) {
    process.env.GG_SEED = String(panel);
    assert.equal(panelSeed(8675309, panel), seedFor(8675309), "explicit panel preserves existing gate streams");
  }
  process.env.GG_SEED = "999";
  assert.equal(rushingPanelMean(samples), 1271.4, "an outer seed cannot change fixed panel membership");
} finally { if (previous === undefined) delete process.env.GG_SEED; else process.env.GG_SEED = previous; }

const st = newGame({ seed: 42 }); startRegularSeason(st);
for (const g of st.games) {
  g.played = true; g.boxScore = { home: blankTeamGameStats(), away: blankTeamGameStats(), quarters: {home: [], away: []}, scoringPlays: [], players: [] };
}
const first = st.games[0];
[1600, 1500, 1400, 1300, 1200, 1100].forEach((rushYds, i) => first.boxScore!.players.push({ ...blankPlayerGameStat(i + 1, first.homeId, true), rushYds }));
st.phase = "playoffs";
const before = structuredClone(st);
assert.equal(captureRushingRank5(st), 1200);
assert.deepEqual(st, before, "rank observation cannot alter RNG or game state");
const p = st.players[0]; p.stats = [{ ...blankSeasonLine(st.season, 0), rushYds: 9999 }];
assert.equal(captureRushingRank5(st), 1200, "the measurement uses REG boxes, not contaminated season lines");
first.played = false; assert.throws(() => captureRushingRank5(st), /complete REG/); first.played = true;
first.boxScore!.players.push(first.boxScore!.players[0]); assert.throws(() => captureRushingRank5(st), /duplicate/); first.boxScore!.players.pop();

// Fixed schedule, standard panel IDs 1–5 from the prior matched investigation.
const receivingSamples = [1082,1137,1073,1078,1113].map((yards, i) => Object.freeze({ panel: i + 1, yards }));
assert.equal(receivingPanelMean(receivingSamples), 1096.6);
assert.ok(insideBand(receivingPanelMean(receivingSamples), lockedBand("statcheck.wr10RecYds")));
assert.ok(!insideBand(976, lockedBand("statcheck.wr10RecYds")), "the default miss stays visible under the unchanged bound");
assert.throws(() => receivingPanelMean(receivingSamples.slice(0, 4)), /each standard panel/);
assert.throws(() => receivingPanelMean([...receivingSamples.slice(0, 4), receivingSamples[0]]), /each standard panel/);
assert.throws(() => receivingPanelMean([...receivingSamples.slice(0, 4), { panel: 6, yards: 1113 }]), /each standard panel/);
for (const yards of [NaN, Infinity, -1]) assert.throws(() => receivingPanelMean([...receivingSamples.slice(0, 4), { panel: 5, yards }]), /each standard panel/);
const previousReceivingSeed = process.env.GG_SEED;
try {
  process.env.GG_SEED = "999";
  assert.deepEqual(WR_PANEL, [1,2,3,4,5]);
  assert.equal(receivingPanelMean(receivingSamples), 1096.6, "outer seed cannot shrink or replace the owned WR panel");
  for (const panel of WR_PANEL) { process.env.GG_SEED = String(panel); assert.equal(panelSeed(8675309, panel), seedFor(8675309)); }
} finally { if (previousReceivingSeed === undefined) delete process.env.GG_SEED; else process.env.GG_SEED = previousReceivingSeed; }
const receivingState = structuredClone(before);
receivingState.games[0].boxScore!.players = [];
assert.throws(() => captureReceivingRank10(receivingState), /fewer than ten/);
// Split over two boxes to catch per-game ranking instead of REG accumulation.
for (let i = 0; i < 11; i++) {
  const row = { ...blankPlayerGameStat(i + 1, first.homeId, true), recYds: 800 - i * 50 };
  receivingState.games[0].boxScore!.players.push({ ...row });
  receivingState.games[1].boxScore!.players.push({ ...row });
}
const receivingBefore = structuredClone(receivingState);
assert.equal(captureReceivingRank10(receivingState), 700, "rank all receiving players, summed across REG boxes");
assert.deepEqual(receivingState, receivingBefore, "receiving observation cannot mutate state or RNG");
receivingState.players[0].stats = [{ ...blankSeasonLine(receivingState.season, 0), recYds: 99999 }];
assert.equal(captureReceivingRank10(receivingState), 700, "season-line contamination cannot enter the REG box measurement");
receivingState.games[0].played = false; assert.throws(() => captureReceivingRank10(receivingState), /complete REG/); receivingState.games[0].played = true;
receivingState.games[0].boxScore!.players.push(receivingState.games[0].boxScore!.players[0]);
assert.throws(() => captureReceivingRank10(receivingState), /duplicate/); receivingState.games[0].boxScore!.players.pop();
receivingState.games[0].boxScore!.players[0].recYds = NaN;
assert.throws(() => captureReceivingRank10(receivingState), /invalid/); receivingState.games[0].boxScore!.players[0].recYds = 800;
receivingState.games.push({ ...receivingState.games[0], playoffRound: "WC" });
assert.throws(() => captureReceivingRank10(receivingState), /complete REG/);

// Frozen observations from the matched schedule-fix investigation, panel IDs 1–5.
const byeCounts = [
  [[14,28,0],[16,32,0],[20,30,0],[14,32,0],[14,28,0],[18,32,0]],
  [[16,30,0],[18,30,2],[19,30,0],[17,32,0],[17,32,0],[20,30,0]],
  [[19,30,0],[13,30,1],[20,30,0],[16,28,0],[13,30,0],[17,30,0]],
  [[14,32,0],[18,32,0],[14,28,0],[19,32,0],[15,32,0],[18,32,0]],
  [[14,30,0],[18,30,1],[15,32,0],[14,30,0],[16,32,0],[14,32,1]],
];
const byeSamples = byeCounts.map((rows, i) => ({ panel: i + 1,
  seasons: rows.map(([wins, games, ties], index) => ({ index, wins, games, ties })) }));
const summary = byePanelSummary(byeSamples);
assert.equal(summary.mean, 53.40159943856818);
assert.equal(summary.wins, 490); assert.equal(summary.games, 918); assert.equal(summary.ties, 5);
assert.equal(summary.pooledPct, 100 * 490 / 918);
assert.notEqual(summary.mean, summary.pooledPct, "gate averages per-panel rates; it does not pool denominators");
assert.ok(insideBand(summary.mean, lockedBand("conditions.byeWinPct")));
assert.ok(!insideBand(100 * 112 / 178, lockedBand("conditions.byeWinPct")), "the failing default sample stays visible and outside the unchanged band");
assert.throws(() => byePanelSummary(byeSamples.slice(0, 4)), /each standard panel/);
assert.throws(() => byePanelSummary([...byeSamples.slice(0, 4), byeSamples[0]]), /each standard panel/);
assert.throws(() => byePanelSummary([...byeSamples.slice(0, 4), { ...byeSamples[4], panel: 6 }]), /each standard panel/);
for (const seasons of [byeSamples[0].seasons.slice(0, 5), [...byeSamples[0].seasons.slice(0, 5), byeSamples[0].seasons[0]],
  byeSamples[0].seasons.map(r => ({ ...r, wins: NaN })), byeSamples[0].seasons.map(r => ({ ...r, ties: r.games })),
  byeSamples[0].seasons.map(r => ({ ...r, games: -1 }))]) {
  assert.throws(() => byePanelSummary([{ panel: 1, seasons }, ...byeSamples.slice(1)]), /six complete/);
}
assert.throws(() => byePanelSummary(byeSamples.map(s => ({ ...s, seasons: s.seasons.map(r => ({ ...r, wins: 0, games: 0, ties: 0 })) }))), /eligible games/);
const previousByeSeed = process.env.GG_SEED;
try {
  process.env.GG_SEED = "999";
  assert.deepEqual(BYE_PANEL, [1,2,3,4,5]); assert.equal(BYE_SEASONS_PER_PANEL, 6);
  assert.equal(byePanelSummary(byeSamples).mean, summary.mean, "outer panel cannot alter the owned panel");
  for (const panel of BYE_PANEL) {
    process.env.GG_SEED = String(panel);
    assert.equal(panelSeed(5150, panel), seedFor(5150));
  }
} finally { if (previousByeSeed === undefined) delete process.env.GG_SEED; else process.env.GG_SEED = previousByeSeed; }

const byeState = structuredClone(before);
for (const g of byeState.games) { g.conditions!.homeRest = 7; g.conditions!.awayRest = 7; g.homeScore = 10; g.awayScore = 10; }
byeState.games[0].conditions!.homeRest = 14; byeState.games[0].homeScore = 20;
byeState.games[1].conditions!.awayRest = 14; // tie counts as one eligible non-win
byeState.games[2].conditions!.awayRest = 14; byeState.games[2].homeScore = 20; // rested away team loses
byeState.games[3].conditions!.homeRest = 14; byeState.games[3].conditions!.awayRest = 14; // both rested: excluded
const byeBefore = structuredClone(byeState);
assert.deepEqual(captureByeRecord(byeState), { wins: 1, games: 3, ties: 1 });
assert.deepEqual(byeState, byeBefore, "observing rest and results cannot mutate state or RNG");
byeState.games[0].played = false; assert.throws(() => captureByeRecord(byeState), /complete REG/); byeState.games[0].played = true;
const oldConditions = byeState.games[0].conditions; byeState.games[0].conditions = undefined;
assert.throws(() => captureByeRecord(byeState), /recorded rest/); byeState.games[0].conditions = oldConditions;
byeState.games.push({ ...byeState.games[0], playoffRound: "WC" });
assert.throws(() => captureByeRecord(byeState), /complete REG/);

assert.equal(REFERENCE_GAMES, 1087);
assert.equal(GAME_THRESHOLDS.length + SEASON_THRESHOLDS.length, 46);
assert.equal([...GAME_THRESHOLDS, ...SEASON_THRESHOLDS].filter(t => !t.comparable).length, 4);
const rush200 = GAME_THRESHOLDS.find(t => t.label === "200+ rush yds")!;
const fg60 = GAME_THRESHOLDS.find(t => t.label === "60+ yd FG")!;
assert.equal(rush200.referenceCount, 6); assert.equal(fg60.referenceCount, 18);
assert.equal(compareCounts(38, 4352, rush200.referenceCount, rush200.referenceExposure).verdict, "ok", "bad 5/year estimate must not manufacture a rushing deficiency");
assert.equal(compareCounts(56, 4352, fg60.referenceCount, fg60.referenceExposure).verdict, "ok", "bad 1.5/year FG estimate must not manufacture excessive range");
assert.equal(compareCounts(504, 4352, 72, 1087).verdict, "TOO COMMON", "a genuine sack-distribution miss still fails");
assert.equal(compareCounts(11, 16, 16, 4).verdict, "TOO RARE", "a genuine season passing-tail miss still fails");
assert.equal(compareCounts(1, 16, 0, 4).verdict, "ok", "zero reference observations do not imply impossibility");
assert.equal(compareCounts(0, 16, 0, 4).pValue, 1);
assert.ok(Math.abs(compareCounts(0, 1, 4, 1).pValue - 0.125) < 1e-12, "independent exact binomial fixture: both n=4 extremes");
assert.equal(compareCounts(4000, 80, 200, 4).pValue, 1, "large equal-rate counts avoid PMF underflow");
assert.ok(Math.abs(compareCounts(11, 16, 16, 4).pValue - compareCounts(16, 4, 11, 16).pValue) < 1e-12);
for (const args of [[-1,16,0,4], [1.5,16,0,4], [1,0,0,4], [1,16,0,NaN]]) assert.throws(() => compareCounts(...args as [number,number,number,number]));
console.log("ok    guard measurements — locked home band, complete RB/WR/bye panels, REG evidence, finite NFL reference, exact comparisons, unmatched tackle diagnostics");
