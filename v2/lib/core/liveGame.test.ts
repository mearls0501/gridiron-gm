/**
 * Regression: /play advances the running sim (Wave 3.7 Packet 3c)
 * and reads the engine playLog from the live yield (Wave 3.8 Packet 2).
 *
 * call() / finishAuto() must resume mid-game — no kickoff re-sim.
 * Same-seed live advance must match simulateGame's box AND plays.
 * Bulk-sim / simulateGame drains in one next() — no live yield.
 * finishAuto records each remaining user snap as "auto" so a reload
 * keeps the coach-finished game. A finished game is sealed; Play Week
 * commits that result instead of drawing the user game again.
 *
 * Run: npx tsx lib/core/liveGame.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { Rng } from "./rng";
import { incomingGrade } from "./offseason/draft";
import { conversionPassRate, backRouteWeight, neutralPassRate, seasonSkill, coachPassChance, cohortOffsets, openGameSim, passRead, simulateGame } from "./sim/game";
import { advanceOffseason, isOffseason } from "./offseason";
import { startRegularSeason, advance } from "./season/engine";
import { declareGamedayInactives } from "./inactives";
import { setCallSheet, userSimOpts } from "./callSheet";
import { createLiveGame, resumeLiveGame, writeSealedLive } from "./liveGame";
import { encodeSave, decodeSave } from "../store/codec";
import { SnapCall, Player, Position, STARTERS } from "./types";
import { rotation } from "./sim/rotation";

function userGame(st: ReturnType<typeof newGame>) {
  return st.games.find(
    (g) =>
      g.season === st.season &&
      g.week === st.week &&
      !g.played &&
      (g.homeId === st.userTeamId || g.awayId === st.userTeamId)
  );
}

function untilKickoff(st: ReturnType<typeof newGame>) {
  startRegularSeason(st);
  let guard = 0;
  while (!userGame(st) && guard++ < 18) advance(st);
  assert.ok(userGame(st), "user has a game this week");
}

function cloneState(st: ReturnType<typeof newGame>) {
  return JSON.parse(JSON.stringify(st)) as typeof st;
}

/** Save wire form. Optional play fields (`targetId`) are absent, not undefined. */
function wire<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function simWithInactives(st: ReturnType<typeof newGame>, snaps?: SnapCall[]) {
  const copy = cloneState(st);
  const g = userGame(copy)!;
  declareGamedayInactives(copy, [g.homeId, g.awayId]);
  let i = 0;
  return simulateGame(
    copy,
    g,
    new Rng(copy.rngState),
    snaps
      ? { playCaller: () => snaps[i++] ?? "auto" }
      : undefined,
  );
}

function boxOf(r: { homeScore: number; awayScore: number; box: ReturnType<typeof simulateGame>["box"]; plays: ReturnType<typeof simulateGame>["plays"] }) {
  return {
    homeScore: r.homeScore,
    awayScore: r.awayScore,
    home: r.box.home,
    away: r.box.away,
    quarters: r.box.quarters,
    scoringPlays: r.box.scoringPlays,
    players: r.box.players,
    drives: r.box.drives,
    plays: r.plays,
  };
}

{
  const st = newGame({ seed: 46 });
  untilKickoff(st);
  const g = userGame(st)!;
  const live = createLiveGame(st, g.id);
  const peek = live.peek();
  assert.equal(peek.done, false);
  if (peek.done) throw new Error("expected a live snap");
  const opening = peek.plays[0];
  assert.ok(opening, "opening kickoff is already on the log");
  const clock0 = peek.info.clock;
  const q0 = peek.info.quarter;
  const drives0 = peek.drives.length;
  const score0 = [peek.info.homeScore, peek.info.awayScore];

  const after = live.call("run");
  assert.equal(after.plays[0], opening, "opening play is the same object — no kickoff re-sim");
  assert.ok(after.plays.length >= peek.plays.length, "live call kept the in-progress log");
  if (!after.done) {
    assert.ok(after.drives.length >= drives0, "drives persist across a live call");
    const advanced =
      after.info.quarter > q0 ||
      after.info.clock < clock0 ||
      after.plays.length > peek.plays.length ||
      after.info.homeScore !== score0[0] ||
      after.info.awayScore !== score0[1];
    assert.ok(advanced, "live call advanced clock, score, or the play log");
    assert.ok(after.info.down >= 1 && after.info.down <= 4);
    assert.ok(after.info.yardLine >= 1 && after.info.yardLine <= 99);
  }

  let view = after;
  let n = 0;
  while (!view.done && n++ < 12) view = live.call("pass");
  assert.equal(view.plays[0], opening, "later calls still hold the same opening play");
  if (!view.done) {
    assert.ok(view.drives.length >= 1, "possession / drive list survived stepping");
    assert.ok(
      view.info.quarter > q0 || view.info.clock < clock0 || view.drives.length > drives0,
      "mid-game clock and possession moved forward",
    );
  }
}

const HAND_CALLS: SnapCall[] = ["run", "pass", "auto"];

for (const seed of [46, 47, 48]) {
  const st = newGame({ seed });
  untilKickoff(st);
  const g = userGame(st)!;
  const live = createLiveGame(st, g.id);
  let view = live.peek();
  let i = 0;
  while (!view.done) {
    view = live.call(HAND_CALLS[i++ % HAND_CALLS.length]);
    assert.ok(i < 400, `seed ${seed} live hand-call did not finish`);
  }
  assert.equal(view.done, true);
  if (!view.done) throw new Error("expected a finished live game");
  const sim = simWithInactives(st, view.calls);
  assert.deepEqual(view.result.box, sim.box, `seed ${seed} hand-called live box matches simulateGame`);
  assert.deepEqual(view.result.plays, sim.plays, `seed ${seed} hand-called live plays match simulateGame`);
}

{
  const st = newGame({ seed: 47 });
  untilKickoff(st);
  const g = userGame(st)!;
  const live = createLiveGame(st, g.id);
  const view = live.finishAuto();
  assert.equal(view.done, true);
  if (!view.done) throw new Error("expected a finished live game");
  const sim = simWithInactives(st);
  assert.deepEqual(boxOf(view.result), boxOf(sim), "same-seed live finishAuto matches simulateGame box");
  assert.deepEqual(view.result.box, sim.box, "finishAuto box matches simulateGame");
  assert.deepEqual(view.result.plays, sim.plays, "finishAuto plays match simulateGame");
}

{
  const st = newGame({ seed: 48 });
  untilKickoff(st);
  const g = userGame(st)!;
  const live = createLiveGame(st, g.id);
  const snaps: SnapCall[] = ["run", "pass", "auto", "pass", "run"];
  let view = live.peek();
  const opening = view.done ? null : view.plays[0];
  for (const c of snaps) {
    if (view.done) break;
    view = live.call(c);
  }
  if (!view.done) view = live.finishAuto();
  assert.equal(view.done, true);
  if (!view.done) throw new Error("expected a finished live game");
  assert.equal(view.plays[0], opening, "called snaps resumed the same live sim");
  const sim = simWithInactives(st, view.calls);
  assert.deepEqual(
    boxOf(view.result),
    boxOf(sim),
    "same-seed live calls + finishAuto match simulateGame box",
  );
  assert.deepEqual(view.result.box, sim.box, "partial calls + finishAuto box matches simulateGame");
  assert.deepEqual(view.result.plays, sim.plays, "partial calls + finishAuto plays match simulateGame");
}

{
  const st = newGame({ seed: 49 });
  untilKickoff(st);
  const g = userGame(st)!;
  const beforeInj = st.players.map((p) => p.injuryWeeks);
  const live = createLiveGame(st, g.id);
  live.peek();
  live.call("run");
  live.finishAuto();
  assert.deepEqual(
    st.players.map((p) => p.injuryWeeks),
    beforeInj,
    "live session does not write the save",
  );
}

{
  const st = newGame({ seed: 50 });
  untilKickoff(st);
  const copy = cloneState(st);
  const g = userGame(copy)!;
  declareGamedayInactives(copy, [g.homeId, g.awayId]);
  // simulateGame is one .next() on the non-live generator; it throws if that yields.
  const result = simulateGame(copy, g, new Rng(copy.rngState));
  assert.ok(result.plays.length > 20, "non-interactive / bulk path completes in one next() — no yield");
}

{
  const st = newGame({ seed: 51 });
  untilKickoff(st);
  const copy = cloneState(st);
  const g = userGame(copy)!;
  declareGamedayInactives(copy, [g.homeId, g.awayId]);
  const gen = openGameSim(copy, g, new Rng(copy.rngState));
  const step = gen.next();
  assert.equal(step.done, false, "live path yields at the first user snap");
  if (step.done) throw new Error("expected a live yield");
  assert.ok(step.value.info.down >= 1 && step.value.info.down <= 4);
  assert.ok(step.value.plays.length >= 1, "live yield includes the engine playLog");
}

{
  const st = newGame({ seed: 52 });
  untilKickoff(st);
  const g = userGame(st)!;
  const rngBefore = st.rngState;
  const injuries = st.players.map((p) => p.injuryWeeks);
  const live = createLiveGame(st, g.id);
  const opened = live.peek();
  assert.equal(opened.done, false);
  if (opened.done) throw new Error("expected a live snap");
  const opening = opened.plays[0];
  assert.equal(opening.kind, "kickoff");
  assert.equal(opening.result, "touchback");
  let mid = live.call("run");
  assert.equal(mid.done, false, "one called snap does not finish the game");
  if (mid.done) throw new Error("expected to still be live after Run");
  mid = live.call("pass");
  assert.deepEqual(live.snaps(), ["run", "pass"]);
  const midPlays = mid.plays.map((p) => ({ ...p }));
  const midLast = mid.lastSnap ? { ...mid.lastSnap } : mid.lastSnap;
  const midInfo = mid.done ? null : { ...mid.info };
  setCallSheet(st, { snaps: live.snaps() });
  assert.equal(st.rngState, rngBefore, "persisting snaps does not move the save RNG");
  assert.deepEqual(st.players.map((p) => p.injuryWeeks), injuries, "persisting snaps does not write injuries");

  const saved = JSON.parse(JSON.stringify(st)) as typeof st;
  const resumed = resumeLiveGame(saved, g.id);
  const again = resumed.peek();
  assert.deepEqual(resumed.snaps(), live.snaps(), "reload restores the called snaps");
  assert.deepEqual(again.plays, midPlays, "reload restores the same play log");
  assert.equal(again.plays[0].kind, "kickoff");
  assert.equal(again.plays[0].result, "touchback", "row 1 is still the kickoff touchback");
  assert.notEqual(again.plays[0], opening, "reload is a new session, not a second kickoff on the old log");
  assert.deepEqual(again.lastSnap, midLast, "reload restores the last called snap");
  assert.equal(again.lastSnap && again.lastSnap.kind, "pass", "last snap is still the called pass");
  if (midInfo && !again.done) {
    assert.deepEqual(again.info, midInfo, "reload restores the same clock and spot");
  }
  assert.equal(saved.rngState, rngBefore, "resume does not draw on the save RNG");

  if (!mid.done && !again.done) {
    const cont = live.call("auto");
    const cont2 = resumed.call("auto");
    assert.deepEqual(cont2.plays, cont.plays, "resumed generator continues from the restored snap");
  }

  const decoded = decodeSave(encodeSave(saved));
  const fromDisk = resumeLiveGame(decoded, g.id);
  assert.deepEqual(fromDisk.peek().plays, midPlays, "codec round-trip keeps the in-progress snaps");
  assert.deepEqual(fromDisk.snaps(), ["run", "pass"]);
  assert.equal(decoded.rngState, rngBefore);

  const old = cloneState(st);
  delete old.teams[old.userTeamId].callSheet;
  const fresh = resumeLiveGame(old, g.id);
  const kick = fresh.peek();
  assert.deepEqual(fresh.snaps(), [], "old save with no call sheet starts uncalled");
  assert.equal(kick.done, false);
  if (!kick.done) {
    assert.equal(kick.lastSnap, null);
    assert.equal(kick.plays[0].kind, "kickoff");
    assert.equal(kick.plays[0].result, "touchback");
    assert.deepEqual(kick.info, opened.info, "old save opens on the same kickoff state");
  }
  assert.equal(old.rngState, rngBefore);
}

{
  const st = newGame({ seed: 53 });
  untilKickoff(st);
  const g = userGame(st)!;
  const rngBefore = st.rngState;
  const injuries = st.players.map((p) => p.injuryWeeks);
  const live = createLiveGame(st, g.id);
  const hand: SnapCall[] = ["run", "pass", "run"];
  let mid = live.peek();
  for (const c of hand) {
    assert.equal(mid.done, false, "hand calls stay inside the game");
    mid = live.call(c);
  }
  const handSnaps = live.snaps().slice();
  assert.deepEqual(handSnaps, hand);
  const finished = live.finishAuto();
  assert.equal(finished.done, true);
  if (!finished.done) throw new Error("expected coach finish to reach the whistle");
  const stored = live.snaps();
  assert.ok(stored.length > handSnaps.length, "coach finish records the auto tail");
  assert.deepEqual(stored.slice(0, handSnaps.length), handSnaps, "hand calls stay at the front");
  assert.ok(stored.slice(handSnaps.length).every((c) => c === "auto"), "the tail is auto");
  assert.deepEqual(finished.calls, stored, "the finished view carries the same list");
  const userSnaps = finished.plays.filter(
    (p) =>
      p.offenseId === st.userTeamId &&
      (p.kind === "run" || p.kind === "pass" || p.kind === "sack"),
  ).length;
  assert.equal(stored.length, userSnaps, "one recorded call per user offensive snap");
  assert.ok(finished.lastSnap, "coach finish still has a last snap");

  setCallSheet(st, { snaps: stored });
  assert.equal(st.rngState, rngBefore, "persisting the coach finish does not move the save RNG");
  assert.deepEqual(
    st.players.map((p) => p.injuryWeeks),
    injuries,
    "persisting the coach finish does not write injuries",
  );

  const saved = JSON.parse(JSON.stringify(st)) as typeof st;
  const resumed = resumeLiveGame(saved, g.id);
  const again = resumed.peek();
  assert.equal(again.done, true, "reload after coach finish stays at the final whistle");
  if (!again.done) throw new Error("expected the resumed game to be finished");
  assert.deepEqual(again.plays, finished.plays, "reload keeps the coach-finished play log");
  assert.deepEqual(again.result.box, finished.result.box, "reload keeps the coach-finished box");
  assert.deepEqual(again.lastSnap, finished.lastSnap, "reload keeps the coach-finished last snap");
  assert.deepEqual(resumed.snaps(), stored, "reload restores the coach-finished snap list");
  assert.equal(saved.rngState, rngBefore, "resume does not draw on the save RNG");

  const handOnly = cloneState(saved);
  setCallSheet(handOnly, { snaps: handSnaps });
  const rewound = resumeLiveGame(handOnly, g.id);
  assert.equal(rewound.peek().done, false, "a hand-only sheet still stops at the last hand call");
  assert.deepEqual(rewound.snaps(), handSnaps);

  const replay = cloneState(saved);
  const rg = userGame(replay)!;
  declareGamedayInactives(replay, [rg.homeId, rg.awayId]);
  const week = simulateGame(replay, rg, new Rng(replay.rngState), userSimOpts(replay, rg));
  assert.deepEqual(week.box, finished.result.box, "same-rng replay matches the coach-finished box");
  assert.deepEqual(week.plays, finished.plays, "same-rng replay matches the coach-finished log");

  const decoded = decodeSave(encodeSave(saved));
  const fromDisk = resumeLiveGame(decoded, g.id);
  const disk = fromDisk.peek();
  assert.equal(disk.done, true, "codec round-trip keeps the coach-finished game");
  assert.deepEqual(disk.plays, finished.plays, "codec round-trip keeps the coach-finished play log");
  assert.deepEqual(fromDisk.snaps(), stored);
  assert.equal(decoded.rngState, rngBefore);
}

console.log("ok    liveGame — resume mid-game; same-seed box and plays match simulateGame");

{
  const st = newGame({ seed: 90 });
  untilKickoff(st);
  const g = userGame(st)!;
  const rngBefore = st.rngState;
  const injuriesBefore = st.players.map((p) => [p.id, p.injuryWeeks, p.injuryDesc] as const);
  const live = createLiveGame(st, g.id);
  const hand: SnapCall[] = ["run", "pass", "run"];
  let mid = live.peek();
  for (const c of hand) {
    assert.equal(mid.done, false);
    mid = live.call(c);
  }
  assert.equal(live.seal(), null, "an unfinished game does not seal");
  const finished = live.finishAuto();
  if (!finished.done) throw new Error("expected coach finish to reach the whistle");
  const sealed = live.seal();
  if (!sealed) throw new Error("expected a seal at the whistle");
  assert.equal(sealed.gameId, g.id);
  assert.equal(sealed.homeScore, finished.result.homeScore);
  assert.equal(sealed.awayScore, finished.result.awayScore);
  assert.deepEqual(wire(sealed.box), wire(finished.result.box));
  assert.ok(sealed.box.plays && sealed.box.plays.length > 0, "the seal carries the play log");
  writeSealedLive(st, sealed);
  setCallSheet(st, { snaps: live.snaps() });
  assert.equal(st.rngState, rngBefore, "sealing does not draw on the save RNG");
  assert.deepEqual(
    st.players.map((p) => [p.id, p.injuryWeeks, p.injuryDesc] as const),
    injuriesBefore,
    "sealing does not write injuries until the week is committed",
  );
  assert.deepEqual(st.sealedLive?.homeScore, finished.result.homeScore);
  assert.deepEqual(st.sealedLive?.box, wire(finished.result.box));

  const isHome = g.homeId === st.userTeamId;
  const us = isHome ? finished.result.homeScore : finished.result.awayScore;
  const them = isHome ? finished.result.awayScore : finished.result.homeScore;

  const unbound = cloneState(st);
  delete unbound.sealedLive;
  advance(unbound);
  const wrong = unbound.games.find((x) => x.id === g.id)!;
  assert.equal(wrong.played, true);
  assert.notDeepEqual(
    [wrong.homeScore, wrong.awayScore],
    [finished.result.homeScore, finished.result.awayScore],
    "the week engine's shared rng does not reproduce the live score",
  );

  const quiet = cloneState(st);
  delete quiet.sealedLive;
  delete quiet.teams[quiet.userTeamId].callSheet;
  const quiet2 = cloneState(quiet);
  advance(quiet);
  advance(quiet2);
  const q1 = quiet.games.find((x) => x.id === g.id)!;
  const q2 = quiet2.games.find((x) => x.id === g.id)!;
  assert.equal(q1.played, true);
  assert.deepEqual(q1.boxScore, q2.boxScore, "Hub sim without a live game stays on the shared-rng path");
  assert.equal(quiet.rngState, quiet2.rngState);
  assert.equal(quiet.sealedLive, undefined);

  const partial = cloneState(st);
  delete partial.sealedLive;
  setCallSheet(partial, { snaps: hand });
  advance(partial);
  const part = partial.games.find((x) => x.id === g.id)!;
  assert.equal(part.played, true);
  assert.notDeepEqual(part.boxScore, finished.result.box, "a hand-only sheet still finishes on the week sim");

  const bound = cloneState(st);
  const fromDisk = decodeSave(JSON.parse(JSON.stringify(encodeSave(bound))));
  assert.equal(fromDisk.sealedLive?.gameId, g.id);
  assert.deepEqual(fromDisk.sealedLive?.box, wire(finished.result.box), "codec keeps the sealed box");
  advance(bound);
  advance(fromDisk);
  const official = bound.games.find((x) => x.id === g.id)!;
  const diskGame = fromDisk.games.find((x) => x.id === g.id)!;
  assert.equal(official.played, true);
  assert.equal(official.homeScore, finished.result.homeScore);
  assert.equal(official.awayScore, finished.result.awayScore);
  assert.deepEqual(official.boxScore, wire(finished.result.box), "Play Week commits the live box");
  assert.deepEqual(diskGame.boxScore, official.boxScore, "a reloaded seal commits the same box");
  assert.equal(bound.rngState, fromDisk.rngState, "committing a seal is deterministic");
  assert.equal(bound.sealedLive, undefined, "the seal is consumed");
  assert.equal(bound.teams[bound.userTeamId].callSheet, undefined, "the call sheet still clears");
  assert.ok(
    bound.log.some((l) => l.kind === "result" && l.text.includes(`${us}-${them}`)),
    "the week log records the live score",
  );
  for (const row of sealed.injuries) {
    const p = bound.players.find((x) => x.id === row.playerId);
    assert.ok(p, "injured player still exists");
    const left = Math.max(0, row.injuryWeeks - 1);
    assert.equal(p!.injuryWeeks, left, "the live injury is charged for the week that was played");
    if (left > 0) assert.equal(p!.injuryDesc, row.injuryDesc);
    else assert.equal(p!.injuryDesc, null);
  }
  for (const line of sealed.log) {
    assert.ok(bound.log.some((l) => l.kind === line.kind && l.text === line.text), "live injury news is kept");
  }
}

console.log("ok    liveGame — a finished /play game is the official week result");

// Phase 1 leftover A2 (`docs/proposal-phase1-play-leftovers-2026-11-11.md`).
// A reload after a depth-chart edit must not replay a different game: the
// kickoff key voids the called game. A sealed game shows the seal.
{
  const st = newGame({ seed: 52 });
  untilKickoff(st);
  const g = userGame(st)!;
  const rngBefore = st.rngState;
  const live = createLiveGame(st, g.id);
  for (let i = 0; i < 12; i++) {
    const v = live.call(i % 2 ? "pass" : "run");
    if (v.done) break;
  }
  setCallSheet(st, { snaps: live.snaps(), snapsKey: live.key() });
  assert.equal(st.teams[st.userTeamId].callSheet?.snapsKey, live.key());

  // No edit: same game, not stale.
  const same = resumeLiveGame(cloneState(st), g.id);
  assert.equal(same.stale, false);
  assert.deepEqual(same.peek().plays, live.peek().plays, "an unchanged save replays the same game");

  // Swap QB1 and QB2 on the user depth chart: the called game is void.
  const edited = cloneState(st);
  const qbs = edited.teams[edited.userTeamId].depthChart.QB;
  assert.ok(qbs.length >= 2, "two quarterbacks on the chart");
  [qbs[0], qbs[1]] = [qbs[1], qbs[0]];
  const restarted = resumeLiveGame(edited, g.id);
  assert.equal(restarted.stale, true, "a depth-chart edit after kickoff voids the called game");
  const kick = restarted.peek();
  assert.equal(kick.done, false);
  assert.equal(kick.plays.length, 1, "the restarted session is at kickoff");
  assert.deepEqual(restarted.snaps(), []);

  // A save written before the key existed replays as today.
  const legacy = cloneState(edited);
  delete legacy.teams[legacy.userTeamId].callSheet!.snapsKey;
  const old = resumeLiveGame(legacy, g.id);
  assert.equal(old.stale, false);
  assert.deepEqual(old.snaps(), live.snaps(), "no key, no check");

  // Clearing the snaps clears the key.
  const cleared = cloneState(st);
  setCallSheet(cleared, { snaps: [] });
  assert.equal(cleared.teams[cleared.userTeamId].callSheet?.snapsKey, undefined);

  // Finished and sealed, then an edit: the done view is the seal.
  const done = cloneState(st);
  const full = createLiveGame(done, g.id);
  const end = full.finishAuto();
  assert.equal(end.done, true);
  const seal = full.seal()!;
  setCallSheet(done, { snaps: full.snaps(), snapsKey: full.key() });
  writeSealedLive(done, seal);
  const dq = done.teams[done.userTeamId].depthChart.QB;
  [dq[0], dq[1]] = [dq[1], dq[0]];
  const shown = resumeLiveGame(done, g.id);
  const sv = shown.peek();
  assert.equal(shown.stale, false);
  assert.equal(sv.done, true, "a sealed game opens finished");
  if (sv.done) {
    assert.equal(sv.result.homeScore, seal.homeScore);
    assert.equal(sv.result.awayScore, seal.awayScore);
    assert.deepEqual(wire(sv.result.box), wire(seal.box), "the done view is the seal");
  }
  assert.deepEqual(wire(shown.seal()), wire(seal));

  assert.equal(st.rngState, rngBefore, "no step draws on the save RNG");
  assert.equal(edited.rngState, rngBefore);
  assert.equal(done.rngState, rngBefore);
  console.log("ok    liveGame — a stale kickoff key restarts the called game; a seal shows the seal");
}

for (const pos of ["C", "RB", "K", "P", "OG"] as const) {
  assert.ok(incomingGrade(pos, 62) > 62);
  assert.equal(incomingGrade(pos, 85), 85);
  for (let grade = 42; grade < 92; grade++)
    assert.ok(incomingGrade(pos, grade) <= incomingGrade(pos, grade + 1));
}
assert.equal(incomingGrade("WR", 62), 62);
assert.equal(incomingGrade("K", 49), 65);
assert.equal(incomingGrade("K", 64), 77);
assert.equal(incomingGrade("P", 64), 73);
assert.equal(incomingGrade("OG", 62), 66);
assert.deepEqual([1, 2, 3, 4, 5, 10].map(y => neutralPassRate(3, y)), [0.25, 0.63, 0.84, 0.84, 0.93, 0.93]);
assert.ok(neutralPassRate(2, 2) < neutralPassRate(3, 2));
assert.ok(neutralPassRate(4, 2) > neutralPassRate(3, 2));
assert.ok(neutralPassRate(4, 1) < 0.5);
assert.ok(conversionPassRate(3, 8, 0, 1) > 0.93);
assert.ok(conversionPassRate(3, 8, -0.1, 0.8) < conversionPassRate(3, 8, 0, 1));
assert.equal(conversionPassRate(2, 8, 0, 1), neutralPassRate(2, 8));
assert.equal(conversionPassRate(3, 1, 0, 1), neutralPassRate(3, 1));
assert.equal(backRouteWeight(0, 0), 1);
assert.ok(backRouteWeight(95, 500, 75) > backRouteWeight(95, 500, 60));
assert.equal(backRouteWeight(60, 500, 75), 1);
assert.equal(backRouteWeight(60, 500), 1);
assert.ok(backRouteWeight(80, 500) < backRouteWeight(70, 500));
assert.ok(backRouteWeight(80, 500) < backRouteWeight(80, 600));
assert.ok(backRouteWeight(150, 500) > 0.65);
for (const shift of [-15, -8, 0, 8, 15]) {
  for (let grade = 0; grade < 99; grade++) {
    assert.ok(seasonSkill(grade, shift) < seasonSkill(grade + 1, shift));
    assert.equal(seasonSkill(grade, 0), grade);
  }
}
assert.equal(seasonSkill(70, 8), 78);
assert.equal(seasonSkill(98, 15), 98.5);

// Tendency evidence belongs to this game and team. Restoring the live
// generator must reconstruct the same read without persisting another RNG.
assert.equal(coachPassChance(0.62, false, 5), 0.62);
assert.equal(coachPassChance(1.2, false, 10), 0.93);
assert.ok(coachPassChance(0.62, true, 5) < coachPassChance(0.62, true, 10));
assert.ok(coachPassChance(0.62, true, 10) < 0.62);
assert.ok(coachPassChance(0.75, true, 5) > coachPassChance(0.55, true, 5));
assert.equal(coachPassChance(0.15, true, 5), 0.15);
assert.equal(passRead(7, 7), 0);
assert.equal(passRead(10, 16), 0);
assert.ok(passRead(12, 12) > passRead(9, 12));
assert.ok(Math.abs(passRead(16, 16) - 1) <= Number.EPSILON);
{
  const st = newGame({ seed: 777, economyVersion: 2 });
  untilKickoff(st);
  const game = userGame(st)!;
  const live = createLiveGame(st, game.id);
  let view = live.peek();
  let alerted = false;
  while (!view.done) {
    if (view.info.passAlert) {
      assert.equal(view.info.readPasses, view.info.readSnaps! - (alerted ? 1 : 0));
      if (!alerted) assert.equal(view.info.runCovered, false);
      assert.ok(view.info.readSnaps! >= 11 && view.info.readSnaps! <= view.calls.length);
      assert.ok(view.info.down <= 2 && view.info.toGo > 2);
      assert.ok(view.calls.length >= 11);
      assert.ok(view.info.quarter <= 4);
      if (view.info.quarter % 2 === 0) assert.ok(view.info.clock > 120);
      if (!alerted) {
        setCallSheet(st, { snaps: live.snaps(), snapsKey: live.key() });
        const restored = resumeLiveGame(cloneState(st), game.id);
        const replay = restored.peek();
        assert.ok(!replay.done);
        assert.deepEqual(replay.info, view.info);
        assert.deepEqual(wire(restored.call("run")), wire(live.call("run")));
        view = live.peek();
        if (!view.done && view.info.passAlert) assert.equal(view.info.runCovered, true);
        alerted = true;
        continue;
      }
    }
    view = live.call("pass");
  }
  assert.ok(alerted, "a predictable attack triggers a visible defensive read");
  assert.deepEqual(boxOf(view.result), boxOf(simWithInactives(st, view.calls)));
}

// League comparisons are frozen at kickoff. A single benching must not
// change the reference, and saved player ratings must never be rewritten.
{
  const st = newGame({ seed: 42, economyVersion: 2 });
  const players = new Map(st.players.map(p => [p.id, p]));
  assert.deepEqual(cohortOffsets(st.teams.slice(0, 2), players), {});
  for (const team of st.teams) players.get(team.depthChart.QB[0])!.attrs.tha = 71;
  const ref = cohortOffsets(st.teams, players);
  const kickoff = cohortOffsets(st.teams, players, "kickoff");
  assert.equal(kickoff.QB?.tha, 6);
  for (const team of st.teams) players.get(team.depthChart.QB[1])!.attrs.tha = 69;
  const rotation = cohortOffsets(st.teams, players, "rotation");
  assert.ok(Math.abs(rotation.QB!.tha! - 4) < 1e-9);
  for (const [pos, count, cov, spd, awr] of [
    ["LB", 2, 75, 75, 75], ["CB", 3, 73, 73, 73], ["S", 2, 75, 74, 74],
  ] as const) {
    const starters = st.teams.flatMap(team => team.depthChart[pos].slice(0, count).map(id => players.get(id)!));
    for (const [key, target] of [["cov", cov], ["spd", spd], ["awr", awr]] as const) {
      const mean = starters.reduce((sum, p) => sum + p.attrs[key], 0) / starters.length;
      assert.equal(rotation[pos]?.[key], Math.min(8, Math.max(-8, target - mean)));
    }
    const incomplete = new Map(players);
    for (const p of starters.slice(0, 9 * count)) incomplete.delete(p.id);
    assert.equal(cohortOffsets(st.teams, incomplete, "rotation")[pos], undefined);
  }
  for (const [pos, key, reference] of [
    ["DT", "prs", 75], ["DT", "acc", 74], ["EDGE", "prs", 75], ["EDGE", "str", 75],
    ["OT", "pbk", 75], ["OT", "rbk", 75], ["LB", "pur", 75], ["LB", "tkl", 75],
  ] as const) {
    const starters = st.teams.flatMap(team => team.depthChart[pos].slice(0, 2).map(id => players.get(id)!));
    const mean = starters.reduce((sum, p) => sum + p.attrs[key], 0) / starters.length;
    assert.equal(rotation[pos]?.[key], Math.min(8, Math.max(-8, reference - mean)));
  }
  const kickers = st.teams.map(team => players.get(team.depthChart.K[0])!);
  for (const k of kickers) k.attrs.kac = 75;
  assert.equal(cohortOffsets(st.teams, players, "rotation").K?.kac, 1);
  assert.equal(kickers[0].attrs.kac, 75);
  assert.deepEqual(rotation.OG, kickoff.OG);
  assert.deepEqual(kickoff.OG, ref.OG);
  assert.equal(ref.QB?.tha, 4);
  for (const key of ["spd", "agi", "acc"] as const) {
    const mean = st.teams.reduce((sum, team) => sum + players.get(team.depthChart.QB[0])!.attrs[key], 0) / st.teams.length;
    assert.equal(ref.QB?.[key], Math.min(8, Math.max(-8, (key === "agi" ? 76 : 75) - mean)));
  }
  const first = players.get(st.teams[0].depthChart.QB[0])!;
  assert.equal(first.attrs.tha, 71);
  for (const team of st.teams) players.get(team.depthChart.QB[0])!.attrs.tha = 40;
  assert.equal(cohortOffsets(st.teams, players).QB?.tha, 8);
  assert.equal(ref.QB?.tha, 4);
}

{
  const st = newGame({ seed: 777, economyVersion: 2 });
  untilKickoff(st);
  assert.equal(st.seasonSkills, undefined);
  const opening = st.season;
  for (let i = 0; i < 80 && (st.season === opening || st.phase !== "regular"); i++) {
    if (isOffseason(st.phase)) advanceOffseason(st);
    else advance(st);
  }
  assert.equal(st.season, opening + 1);
  assert.equal(st.phase, "regular");
  const saved = cloneState(st);
  assert.equal(saved.seasonSkills?.season, saved.season);
  assert.ok(saved.seasonSkills?.adjustments.QB);
  assert.deepEqual(saved.seasonSkills, st.seasonSkills);
  const reference = JSON.stringify(saved.seasonSkills);
  saved.teams[0].depthChart.QB.reverse();
  advance(saved);
  assert.equal(JSON.stringify(saved.seasonSkills), reference);
}

// The weekly plan belongs to the game, not the order of the roster array.
{
  const st = newGame({ seed: 42, userTeamId: 0, economyVersion: 2 });
  const team = st.teams[0];
  const roster = st.players.filter(p => p.teamId === team.id);
  const units = Object.fromEntries(Object.entries(team.depthChart).map(([pos, ids]) =>
    [pos, ids.map(id => roster.find(p => p.id === id)!)])) as Record<Position, Player[]>;
  const line: Position[] = ["OT", "OG", "C"];
  const first = new Set(line.flatMap(pos => units[pos].slice(0, STARTERS[pos])));
  const simulate = (seed: number) => {
    const out = new Set<number>();
    const next = rotation({team, roster, starters:units, out}, 11, seed);
    const used = new Set<Player>();
    for (let i = 0; i < 64; i++) {
      const play = next(true, line, false, false, 0);
      const five = line.flatMap(pos => play[pos]);
      assert.equal(new Set(five).size, 5);
      five.forEach(p => used.add(p));
      assert.ok(five.filter(p => !first.has(p)).length <= 1);
    }
    out.add(units.OT[0].id);
    assert.ok(!next(true, line, false, false, 0).OT.includes(units.OT[0]));
    return [...used].map(p => p.id);
  };
  assert.deepEqual(simulate(42), simulate(42));
  assert.ok(simulate(42).length <= 6);
}

// Earlier fixtures cannot consume the RNG for a game already underway.
{
  const st = newGame({ seed: 42, userTeamId: 12, economyVersion: 2 });
  untilKickoff(st);
  const g = userGame(st)!;
  const live = createLiveGame(st, g.id);
  for (let i = 0; i < 12; i++) live.call("pass");
  const prefix = wire(live.peek().plays);
  setCallSheet(st, { snaps: live.snaps(), snapsKey: live.key() });
  const bulk = decodeSave(wire(encodeSave(st)));
  const manual = cloneState(bulk);
  const edited = cloneState(bulk);
  edited.teams[12].inactives = [edited.teams[12].depthChart.QB[0]];
  assert.ok(resumeLiveGame(edited, g.id).stale);
  const resumed = resumeLiveGame(manual, g.id);
  assert.deepEqual(wire(resumed.peek().plays), prefix);
  resumed.finishAuto();
  writeSealedLive(manual, resumed.seal()!);
  advance(manual);
  advance(bulk);
  const box = bulk.games.find(x => x.id === g.id)!.boxScore!;
  assert.deepEqual(wire(box.plays!.slice(0, prefix.length)), prefix);
  assert.deepEqual(wire(bulk.games), wire(manual.games));
  assert.deepEqual(wire(bulk.players), wire(manual.players));
  assert.equal(bulk.rngState, manual.rngState);
}
