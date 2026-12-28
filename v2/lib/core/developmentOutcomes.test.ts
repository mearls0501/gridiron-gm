/**
 * Port D5: annual development outcomes and kickoff availability observation.
 *
 *   1. The recap snapshot's before/after equals the OVR that progression wrote.
 *   2. Zero parent RNG: a full regular season and postseason with the observer
 *      active match, field for field and rngState for rngState, a run where the
 *      observer is a no-op. The recap snapshot is read-only.
 *   3. The save codec round-trips the three new fields.
 *   4. An old save without the fields presents "unavailable", not invented data.
 *   5. Both histories keep the last ten seasons.
 */
import assert from "node:assert/strict";
import { canFocus, eligibleFocus, fillCpuFocus, MAX_FOCUS } from "./staff";
import { migrate } from "../store/save";
import { developPlayer } from "./offseason/progression";
import { Rng } from "./rng";
import { evaluate } from "./frontOffice";
import { marketApy } from "./generate";
import { focusGain } from "../view/focus";
import { growthRate, playerGrowthRate, setDevelopmentWindow } from "./ratings";
import { newGame } from "./newGame";
import { advance } from "./season/engine";
import { seasonProjection } from "../view/seasonProjection";
import { advanceOffseason, runRecap } from "./offseason";
import {
  OUTCOME_HISTORY_LIMIT, observeUserAvailability, outcomeReports,
  recordDevelopmentReview, snapshotDevelopmentBefore,
} from "./developmentOutcomes";
import { GameState } from "./types";
import { decodeSave, encodeSave } from "../store/codec";
import { presentDevelopmentOutcomes } from "../view/developmentOutcomes";
import { presentSeasonReview, usageLine } from "../view/seasonReview";
import { blankSeasonLine } from "./season/stats";

const clone = (s: GameState): GameState => JSON.parse(JSON.stringify(s));
/** Everything except the observation fields and wall-clock stamps. */
function core(s: GameState): string {
  const { developmentReview, developmentHistory, availabilityHistory, createdAt, updatedAt, ...rest } = s;
  void developmentReview; void developmentHistory; void availabilityHistory; void createdAt; void updatedAt;
  return JSON.stringify(rest);
}
const userGameIds = (s: GameState) => s.games
  .filter((g) => !g.played && g.season === s.season && (g.homeId === s.userTeamId || g.awayId === s.userTeamId)
    && (s.phase === "playoffs" ? g.playoffRound === s.playoffs?.round : g.week === s.week && g.playoffRound === null))
  .map((g) => g.id);
/**
 * "Without the observer": pre-mark this step's user games as already observed,
 * so observeUserAvailability returns before touching anything.
 */
function silence(s: GameState): void {
  const ids = userGameIds(s);
  if (!ids.length) return;
  s.availabilityHistory = [{ season: s.season, teamId: s.userTeamId, gameIds: ids, players: [] }];
}

// --- 2. Zero parent RNG across a full season --------------------------------
const seed = 20261204;
const withObs = newGame({ seed });
const without = clone(withObs);
assert.equal(core(withObs), core(without));
let steps = 0;
let observedKickoffs = 0;
let pickedPlayoffTeam = false;
while (withObs.phase !== "offseason-recap") {
  if (withObs.phase === "playoffs" && !pickedPlayoffTeam) {
    // Put the user in the field (a non-bye seed) on both copies, so the
    // postseason observer is exercised. Same edit on both sides.
    const team = withObs.playoffs!.seeds.find((x) => x.seed === 2)!.teamId;
    withObs.userTeamId = team;
    without.userTeamId = team;
    pickedPlayoffTeam = true;
  }
  const expect = userGameIds(withObs).length;
  silence(without);
  advance(withObs);
  advance(without);
  steps++;
  assert.equal(withObs.rngState, without.rngState, `step ${steps}: rngState moved`);
  assert.equal(core(withObs), core(without), `step ${steps} (${withObs.phase} w${withObs.week}): simulation changed`);
  observedKickoffs += expect;
  assert.ok(steps < 60);
}
assert.ok(pickedPlayoffTeam);
const avail = withObs.availabilityHistory!.filter((r) => r.season === withObs.season);
assert.ok(avail.length >= 1, "kickoffs were observed");
const playoffUserGames = withObs.games.filter((g) => g.playoffRound && (g.homeId === withObs.userTeamId || g.awayId === withObs.userTeamId));
assert.ok(playoffUserGames.length >= 1, "user played at least one postseason game");
const row = avail.find((r) => r.teamId === withObs.userTeamId)!;
assert.ok(playoffUserGames.every((g) => row.gameIds.includes(g.id)), "postseason kickoffs observed");
assert.equal(new Set(row.gameIds).size, row.gameIds.length, "each kickoff counted once");
for (const p of row.players) {
  assert.ok(p.observedGames <= row.gameIds.length);
  assert.ok(p.injuryGames <= p.observedGames && p.irGames <= p.observedGames && p.holdoutGames <= p.observedGames);
}
// Re-observing the same games adds nothing and draws nothing.
const reobserve = clone(withObs);
const sameRound = reobserve.games.filter((g) => g.playoffRound && (g.homeId === reobserve.userTeamId || g.awayId === reobserve.userTeamId))
  .map((g) => ({ ...g, played: false }));
const beforeRe = JSON.stringify(reobserve);
observeUserAvailability(reobserve, sameRound);
assert.equal(JSON.stringify(reobserve), beforeRe, "duplicate kickoff ids are ignored");

// --- 1. Snapshot equals actual progression; read-only snapshot --------------
const recap = clone(withObs);
{
  const live = clone(recap);
  live.economyVersion = 2;
  const roster = live.players.filter(p => p.teamId === live.userTeamId && !p.prospect && !p.retired);
  for (const p of roster.slice(0, 8)) p.age = 49;
  const before = JSON.stringify(live);
  const preview = seasonProjection(live)!;
  assert.equal(JSON.stringify(live), before, "preview preserves save, RNG and contracts");
  assert.ok(preview.departures.length > 0);
  advanceOffseason(live);
  assert.deepEqual(preview.review, live.developmentReview);
  assert.deepEqual(preview.departures.map(d => d.player.id).sort(),
    roster.filter(p => p.retiredSeason === live.season).map(p => p.id).sort());
  assert.equal(seasonProjection(live), null);
}

const snapState = JSON.stringify(recap);
const probe = snapshotDevelopmentBefore(recap);
assert.equal(JSON.stringify(recap), snapState, "the before snapshot writes nothing");
assert.ok(probe.length > 0);
const userIds = new Set(recap.players.filter((p) => p.teamId === recap.userTeamId && !p.retired && !p.prospect).map((p) => p.id));
const ovrBefore = new Map(recap.players.filter((p) => userIds.has(p.id)).map((p) => [p.id, p.ovr]));
const focusId = recap.players.find(p => userIds.has(p.id) && p.age + 1 < p.peakAge && p.pot > p.ovr)!.id;
recap.teams[recap.userTeamId].devFocus = [focusId];
const rngBeforeRecap = recap.rngState;
// The recap with the observation must equal the recap from a copy whose
// observation fields are then stripped: same RNG, same league.
const recapPlain = clone(recap);
const stale = clone(recap);
const capped = stale.players.find(p => userIds.has(p.id) && p.pot === p.ovr)!;
const aging = stale.players.find(p => userIds.has(p.id) && p.age + 1 === p.peakAge && p.pot > p.ovr)!;
stale.teams[stale.userTeamId].devFocus = [capped.id, aging.id, focusId];
assert.deepEqual(snapshotDevelopmentBefore(stale).filter(row => row.focus).map(row => row.playerId), [focusId]);
runRecap(stale);
runRecap(recap);
runRecap(recapPlain);
assert.equal(stale.rngState, recap.rngState);
assert.deepEqual(stale.teams[stale.userTeamId].devFocus, recap.teams[recap.userTeamId].devFocus);
assert.deepEqual(stale.developmentReview, recap.developmentReview, "stale choices cannot dilute coaching");
assert.equal(recap.rngState, recapPlain.rngState);
assert.notEqual(recap.rngState, rngBeforeRecap, "progression itself still draws");
const review = recap.developmentReview!;
assert.equal(review.season, recap.season);
assert.equal(review.teamId, recap.userTeamId);
assert.equal(review.players.length, userIds.size);
const byId = new Map(recap.players.map((p) => [p.id, p]));
let moved = 0;
for (const r of review.players) {
  assert.equal(r.before, ovrBefore.get(r.playerId), `before OVR for ${r.playerId}`);
  assert.equal(r.after, byId.get(r.playerId)!.ovr, `after OVR equals progression for ${r.playerId}`);
  if (r.after !== r.before) moved++;
  assert.ok(r.regular, "regular usage recorded");
  const line = byId.get(r.playerId)!.stats.find((l) => l.season === recap.season && l.teamId === recap.userTeamId);
  assert.equal(r.regular!.snaps, line?.snaps ?? 0);
  assert.equal(r.regular!.games, line?.games ?? 0);
  assert.equal(r.regular!.starts, line?.gamesStarted ?? 0);
}
assert.ok(moved > 0, "progression moved some ratings");
assert.equal(review.players.find((r) => r.playerId === focusId)!.focus, true);
assert.ok(review.players.some((r) => r.postseason && r.postseason.snaps > 0), "postseason usage recorded");
assert.ok(review.players.some((r) => r.availability), "kickoff availability carried into the review");
assert.deepEqual(recap.developmentHistory!.at(-1), review);

// recordDevelopmentReview touches only the observation fields.
const only = clone(recapPlain);
const coreBefore = core(only);
const rngOnly = only.rngState;
recordDevelopmentReview(only, snapshotDevelopmentBefore(only));
assert.equal(core(only), coreBefore);
assert.equal(only.rngState, rngOnly);

// --- 3. Codec round-trip -----------------------------------------------------
const round = decodeSave(JSON.parse(JSON.stringify(encodeSave(clone(recap)))));
assert.deepEqual(round.developmentReview, recap.developmentReview);
assert.deepEqual(round.developmentHistory, recap.developmentHistory);
assert.deepEqual(round.availabilityHistory, recap.availabilityHistory);

// Presentation of the recorded season.
const shown = presentDevelopmentOutcomes(recap, recap.season, false);
assert.equal(shown.status, "recorded");
assert.equal(shown.rows.length, review.players.length);
assert.equal(shown.rows[0].playerId, focusId, "development priority first");
assert.match(shown.rows[0].regular, /GP · .* GS · .* snaps/);

// --- 4. Old save without the fields -----------------------------------------
const old = clone(recap);
delete old.developmentReview;
delete old.developmentHistory;
delete old.availabilityHistory;
const oldRound = decodeSave(JSON.parse(JSON.stringify(encodeSave(old))));
assert.equal(oldRound.developmentReview, undefined);
assert.equal(oldRound.developmentHistory, undefined);
assert.equal(oldRound.availabilityHistory, undefined);
assert.deepEqual(outcomeReports(oldRound), []);
const legacy = presentDevelopmentOutcomes(oldRound, oldRound.season, false);
assert.equal(legacy.status, "unavailable");
assert.match(legacy.title!, /unavailable/);
assert.equal(legacy.rows.length, 0);
assert.ok(legacy.retained.length > 0, "retained usage still shown");
assert.equal(presentDevelopmentOutcomes(oldRound, oldRound.season, true).status, "pending");
// An old save mid-recap: the snapshot starts fresh without throwing.
const oldRecap = clone(withObs);
delete oldRecap.availabilityHistory;
runRecap(oldRecap);
assert.ok(oldRecap.developmentReview!.players.every((r) => r.availability === undefined));
assert.equal(oldRecap.developmentHistory!.length, 1);

// --- 5. Histories keep ten seasons -------------------------------------------
const trim = clone(recap);
const start = trim.season;
for (let i = 1; i <= 12; i++) {
  trim.season = start + i;
  recordDevelopmentReview(trim, snapshotDevelopmentBefore(trim));
  const g = trim.games.find((x) => x.homeId === trim.userTeamId || x.awayId === trim.userTeamId)!;
  observeUserAvailability(trim, [{ ...g, id: 900000 + i, season: trim.season, played: false }]);
}
assert.equal(trim.developmentHistory!.length, OUTCOME_HISTORY_LIMIT);
assert.deepEqual(trim.developmentHistory!.map((r) => r.season), Array.from({ length: 10 }, (_, i) => start + 3 + i));
assert.equal(trim.developmentReview!.season, start + 12);
assert.equal(trim.availabilityHistory!.length, OUTCOME_HISTORY_LIMIT);
assert.equal(trim.availabilityHistory!.at(-1)!.season, start + 12);
assert.equal(outcomeReports(trim).length, OUTCOME_HISTORY_LIMIT);
// Rerunning a season replaces, never duplicates.
recordDevelopmentReview(trim, snapshotDevelopmentBefore(trim));
assert.equal(trim.developmentHistory!.filter((r) => r.season === start + 12).length, 1);

// --- Production lines carry GP / GS / snaps ----------------------------------
const line = { ...blankSeasonLine(start, 0), games: 16, gamesStarted: 12, snaps: 700 };
assert.equal(usageLine(line), "16 GP · 12 GS · 700 snaps");
const prod = clone(withObs);
const starter = prod.players
  .filter((p) => p.stats.some((l) => l.season === prod.season && l.teamId === prod.userTeamId && l.games > 0 && l.passYds > 1000))[0];
assert.ok(starter, "a passer with a season line");
starter.stats.unshift({ ...blankSeasonLine(prod.season - 1, prod.userTeamId), games: 3, gamesStarted: 1, snaps: 90, passAtt: 10, passCmp: 5, passYds: 40 });
const devRows = presentSeasonReview(prod).development;
const mineRow = devRows.find((r) => r.player.id === starter.id);
assert.ok(mineRow, "production swing listed");
assert.match(mineRow!.thisLine, /^\d+ GP · \d+ GS · \d+ snaps · /);
assert.match(mineRow!.priorLine ?? "", /^3 GP · 1 GS · 90 snaps · /);

console.log(`DEVELOPMENT OUTCOMES PASSED: ${steps} steps matched with/without observer (rng ${withObs.rngState}), ${observedKickoffs} user kickoffs, ${review.players.length} players snapshotted, codec, legacy, 10-season trim`);

// Opening priorities, roster turnover and the first offseason of development.
{
  const s = newGame({ seed: 42, userTeamId: 12, economyVersion: 2 });
  const user = s.teams[s.userTeamId];
  assert.equal(user.devFocus?.length ?? 0, 0);
  for (const team of s.teams) {
    if (team === user) continue;
    assert.equal(eligibleFocus(s, team).length, MAX_FOCUS);
  }
  const cpu = s.teams[0];
  const [lost, ...kept] = cpu.devFocus!;
  const moved = s.players.find(p => p.id === lost)!;
  moved.teamId = user.id;
  user.devFocus = [lost];
  cpu.devFocus = [lost, ...kept, kept[0]];
  const budgets = s.teams.map(t => JSON.stringify(t.staff));
  const rng = s.rngState;
  fillCpuFocus(s);
  assert.deepEqual(cpu.devFocus!.slice(0, kept.length), kept);
  assert.equal(eligibleFocus(s, cpu).length, MAX_FOCUS);
  assert.deepEqual(user.devFocus, [lost]);
  assert.deepEqual(s.teams.map(t => JSON.stringify(t.staff)), budgets);
  assert.equal(s.rngState, rng);
  const rookies = s.players.filter(p => !p.yearsPro && !p.retired);
  assert.ok(rookies.some(p => p.prospect && p.draftClassSeason! > s.season));
  assert.ok(rookies.some(p => p.prospect && p.draftClassSeason === s.season));
  assert.ok(rookies.every(p => p.peakAge >= p.age + 2));
  const receiver = rookies.find(p => p.pos === "WR" && p.prospect)!;
  assert.ok(receiver.earlyGrowth);
  const original = { ...receiver, earlyGrowth: undefined, age: 22, peakAge: 28 };
  const fresh = { ...original };
  setDevelopmentWindow(fresh);
  assert.equal(fresh.peakAge, 27);
  assert.equal(playerGrowthRate(fresh, 26), 1.5 * growthRate(26, 27));
  assert.equal(playerGrowthRate(fresh, 27), 0);
  assert.equal(playerGrowthRate(original, 26), growthRate(26, 28));
  const restored = decodeSave(encodeSave(s)).players.find(p => p.id === receiver.id)!;
  assert.equal(restored.earlyGrowth, true);
  const rookie = rookies.find(p => p.teamId !== null && p.pot > p.ovr)!;
  const vet = s.players.find(p => p.yearsPro > 1)!;
  rookie.peakAge = rookie.age + 1;
  vet.peakAge = vet.age;
  assert.ok(!canFocus(rookie));
  migrate(s);
  migrate(s);
  assert.equal(rookie.peakAge, rookie.age + 2);
  assert.ok(canFocus(rookie));
  assert.equal(vet.peakAge, vet.age);
  rookie.age++;
  assert.ok(!canFocus(rookie));
}

{
  const s = newGame({ seed: 777, economyVersion: 2 });
  const legacy = { ...s, economyVersion: undefined };
  for (const pos of ["QB", "RB", "TE", "WR", "CB", "S", "EDGE", "LB", "DT", "OT", "K"] as const) {
    // A player from an existing save retains his original growth schedule.
    const player = { ...s.players.find(p => p.pos === pos && p.teamId !== null)!, earlyGrowth: undefined };
    const total = (state: GameState, age: number) => {
      let sum = 0;
      for (let i = 1; i <= 100; i++) {
        sum += developPlayer(state, { ...player, age, peakAge: 28, attrs: { ...player.attrs } }, new Rng(i));
      }
      return sum;
    };
    assert.equal(total(s, 27), total(legacy, 27), pos);
    const change = total(s, 30) - total(legacy, 30);
    if (pos === "QB" || pos === "K") assert.ok(change > 0, pos);
    else if (pos === "OT") assert.equal(change, 0);
    else assert.ok(change < 0, pos);
  }
}
console.log("Development priorities, first growth window, save repair and position aging passed");

// Identical current ability, different expected runway. Asks and club
// preferences must agree without leaking an individual's hidden peak.
{
  const s = newGame({ seed: 777, userTeamId: 12, economyVersion: 2 });
  const rng = s.rngState;
  const legacy = { ...s, economyVersion: undefined };
  for (const pos of ["QB", "RB", "TE", "OT"] as const) {
    const age = pos === "QB" ? 32 : 28;
    const p = { ...s.players.find(q => q.pos === pos)!, age, ovr: 80, pot: 80 };
    const quote = (a: number, v?: GameState["economyVersion"]) =>
      marketApy(80, pos, a, s.season, s.season, v);
    const direction = pos === "QB" ? 1 : pos === "OT" ? 0 : -1;
    assert.equal(Math.sign(quote(age, 2) - quote(age)), direction);
    assert.equal(quote(age, 1), quote(age));
    for (let a = 25; a <= 40; a++) assert.ok(quote(a, 2) <= quote(a - 1, 2));
    for (const posture of ["rebuild", "retool", "contend"] as const) {
      const price = evaluate(s, 1, p, posture, 1);
      assert.equal(Math.sign(price - evaluate(legacy, 1, p, posture, 1)), direction);
      assert.equal(evaluate(s, 1, { ...p, peakAge: 35 }, posture, 1), price);
    }
  }
  const project = s.players.find(p => p.earlyGrowth && p.teamId === s.userTeamId && canFocus(p))!;
  for (const slots of [1, 2, 3]) {
    const estimate = focusGain(s, project, slots, 700);
    assert.ok(estimate > 0);
    assert.equal(estimate, focusGain(s, { ...project, ceiling: project.ovr, devSpeed: 0.3 }, slots, 1100));
  }
  assert.equal(s.rngState, rng);
}
