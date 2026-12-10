/**
 * Wind and the kicking game, measured directly.
 *
 * `scripts/conditions.ts` reads wind out of whole seasons, where a windy game
 * is rare (about one team-game in twelve) and the kicks in it are a few hundred
 * at most. That is a noisy place to prove the effect exists. Here the same
 * matchups are played twice on the same seeds, once in calm outdoor weather
 * and once in a 32mph wind, and every field-goal try is compared.
 *
 * What must hold (lib/core/weather.ts, wind block):
 *   - a strong wind cuts the make rate on tries from the same distance band;
 *   - it shortens range, so the long tries and the long makes go away.
 *
 * Measurement only. The engine is not touched.
 *
 * Run: npx tsx scripts/windKicking.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../lib/core/newGame";
import { Rng } from "../lib/core/rng";
import { startRegularSeason } from "../lib/core/season/engine";
import { CLEAR, weatherEffects } from "../lib/core/weather";
import type { Game, GameState, Weather } from "../lib/core/types";
import { simulateGame } from "../lib/core/sim/game";
import { fieldGoalKicks } from "./guardMeasurements";

// --- the dials themselves --------------------------------------------------
const calm: Weather = { temp: 60, wind: 4, precip: "none", dome: false };
const gale: Weather = { temp: 60, wind: 32, precip: "none", dome: false };
assert.deepEqual(weatherEffects(calm), CLEAR, "a calm, mild outdoor day is neutral");
assert.deepEqual(weatherEffects({ ...gale, dome: true }), CLEAR, "a dome ignores the wind");
const wx = weatherEffects(gale);
assert.ok(wx.kickRange <= -9, `32mph removes real range (got ${wx.kickRange})`);
assert.ok(wx.kickAccuracy <= 0.9, `32mph costs real accuracy (got ${wx.kickAccuracy})`);
console.log(`ok    windKicking — 32mph dial: range ${wx.kickRange.toFixed(1)} yds, accuracy x${wx.kickAccuracy.toFixed(3)}`);

// --- the engine, paired ------------------------------------------------------
interface Try { distance: number; made: boolean }
const clone = (s: GameState): GameState => JSON.parse(JSON.stringify(s));

function play(weather: Weather): Try[] {
  const out: Try[] = [];
  for (const seed of [11, 12, 13]) {
    const state = newGame({ seed });
    startRegularSeason(state);
    const week1 = state.games.filter((g) => g.week === 1 && g.playoffRound === null);
    for (let rep = 0; rep < 12; rep++) {
      for (const base of week1) {
        const st = clone(state);
        for (const p of st.players) { p.injuryWeeks = 0; p.injuryDesc = null; }
        const g: Game = { ...base, conditions: { weather, homeRest: 7, awayRest: 7 } };
        const r = simulateGame(st, g, new Rng(seed * 100_003 + rep * 7_919 + base.id));
        const fromPlays = r.plays.filter((e) => e.kind === "fg");
        const fromLog = fieldGoalKicks(r.box.scoringPlays);
        // The season harness reads kicks from the scoring log; it must agree
        // with the engine's own play stream, try for try.
        assert.deepEqual(
          fromLog.map((k) => [k.distance, k.made]),
          fromPlays.map((e) => [e.yards, e.result === "good"]),
          "scoring-log field goals match the play stream",
        );
        const kickRows = r.box.players.reduce((n, p) => n + p.fga, 0);
        assert.equal(fromLog.length, kickRows, "every attempt in the box is in the log");
        for (const k of fromLog) out.push({ distance: k.distance, made: k.made });
      }
    }
  }
  return out;
}

const still = play(calm);
const windy = play(gale);

const band = (ts: Try[], lo: number, hi: number) => ts.filter((t) => t.distance >= lo && t.distance <= hi);
const rate = (ts: Try[]) => ts.filter((t) => t.made).length / Math.max(1, ts.length);
const p90 = (xs: number[]) => {
  const d = xs.slice().sort((a, b) => a - b);
  return d.length ? d[Math.ceil(0.9 * d.length) - 1] : NaN;
};
const madeDist = (ts: Try[]) => ts.filter((t) => t.made).map((t) => t.distance);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

const sMid = band(still, 30, 49), wMid = band(windy, 30, 49);
const sLong = still.filter((t) => t.distance >= 50).length / still.length;
const wLong = windy.filter((t) => t.distance >= 50).length / windy.length;
console.log(
  `      calm  ${still.length} tries  30-49 make ${(rate(sMid) * 100).toFixed(1)}% (n=${sMid.length})` +
  `  50+ share ${(sLong * 100).toFixed(1)}%  made mean ${mean(madeDist(still)).toFixed(2)}  p90 ${p90(madeDist(still))}`,
);
console.log(
  `      32mph ${windy.length} tries  30-49 make ${(rate(wMid) * 100).toFixed(1)}% (n=${wMid.length})` +
  `  50+ share ${(wLong * 100).toFixed(1)}%  made mean ${mean(madeDist(windy)).toFixed(2)}  p90 ${p90(madeDist(windy))}`,
);

assert.ok(still.length >= 400 && windy.length >= 400, "enough tries on both sides to measure");
assert.ok(sMid.length >= 200 && wMid.length >= 200, "enough like-for-like tries from 30-49 yards");
// Accuracy: like-for-like distance, the wind must cost at least 5 points of make rate.
assert.ok(rate(sMid) - rate(wMid) >= 0.05,
  `wind cuts the 30-49 make rate (calm ${(rate(sMid) * 100).toFixed(1)}% vs 32mph ${(rate(wMid) * 100).toFixed(1)}%)`);
// Range: long tries mostly disappear, and the long end of the makes comes in.
assert.ok(wLong < sLong / 2, `wind takes away the 50+ try (calm ${(sLong * 100).toFixed(1)}% vs 32mph ${(wLong * 100).toFixed(1)}%)`);
assert.ok(p90(madeDist(still)) - p90(madeDist(windy)) >= 4,
  `wind shortens the long end of made kicks (p90 ${p90(madeDist(still))} vs ${p90(madeDist(windy))})`);
assert.ok(mean(madeDist(windy)) < mean(madeDist(still)) - 1, "wind shortens the average make");
console.log("ok    windKicking — strong wind cuts make rate and range");
