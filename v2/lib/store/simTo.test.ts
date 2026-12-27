/**
 * Hub simTo scheduling. Yielding between steps must not move the save.
 * The one early stop is the user's QB1 out 8 or more weeks, on by default.
 * A trade call or any other injury does not end the click. Turning the
 * stop off and finishing the run matches a league that never stopped.
 *
 * Run: npx tsx lib/store/simTo.test.ts
 */
import assert from "node:assert/strict";
import { createLiveGame, writeSealedLive } from "../core/liveGame";
import { setCallSheet } from "../core/callSheet";
import { newGame } from "../core/newGame";
import { advance } from "../core/season/engine";
import { defaultSettings, type GameState } from "../core/types";
import { formatSimPauseToast } from "./simToast";
import { marketValue, unavailableDemandStarters } from "../core/psychology";
import { migrate } from "./save";
import {
  pauseOnStarterHoldout,
  pauseOnStartingQb,
  runSimTo,
  simToStepper,
  startingQbShouldPause,
  STARTING_QB_PAUSE_WEEKS,
  type SimTarget,
} from "./simTo";

function strip(s: GameState): string {
  const copy = { ...s } as Record<string, unknown>;
  delete copy.createdAt;
  delete copy.updatedAt;
  return JSON.stringify(copy);
}

/** The stop is a setting. Weeks that did run must match a run that did not stop. */
function league(s: GameState): string {
  const copy = { ...s } as Record<string, unknown>;
  delete copy.createdAt;
  delete copy.updatedAt;
  delete copy.settings;
  return JSON.stringify(copy);
}

function kickoff(seed: number, stop = true, userTeamId?: number): GameState {
  const st = newGame({ seed, userTeamId });
  st.settings = defaultSettings();
  st.settings.pauseOnStartingQb = stop;
  advance(st);
  return st;
}

function clone(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s)) as GameState;
}

function startingQb(s: GameState) {
  const id = s.teams[s.userTeamId].depthChart.QB?.[0];
  const p = s.players.find((x) => x.id === id);
  assert.ok(p && p.pos === "QB" && p.teamId === s.userTeamId, "QB1");
  return p;
}

/** A kickoff with the QB stop off and the starter-holdout stop as given. */
function holdoutKickoff(seed: number, holdoutStop: boolean): GameState {
  const st = kickoff(seed, false);
  st.settings!.pauseOnStarterHoldout = holdoutStop;
  return st;
}

/**
 * Seed 30 kicks off with no starter holding out. Two of the user's starters
 * (players 8 and 26) are then paid 40% of their market, so each files a
 * holdout in season: Wu after Week 2, Irish after Week 6.
 * Planted because a contract's APY is now its signing APY (playtest 3, m8),
 * which moved which clubs' starters were underpaid; seed 37 no longer
 * kicks off clean. The stop mechanics under test are unchanged.
 */
function plantedHoldoutKickoff(holdoutStop: boolean): GameState {
  const st = holdoutKickoff(30, holdoutStop);
  // The default opener now leads to a Week 5 injury for Irish. Use the
  // pass-heavy opener to exercise two distinct, healthy starter holdouts.
  setCallSheet(st, { passLean: 1 });
  for (const id of [8, 26]) {
    const p = st.players.find((x) => x.id === id)!;
    assert.ok(p.teamId === st.userTeamId && p.contract, `player ${id} is a user starter under contract`);
    p.contract!.apy = Math.round(marketValue(st, p) * 0.4);
  }
  return st;
}

async function drainYielding(s: GameState, target: SimTarget): Promise<{ message: string; steps: number }> {
  const step = simToStepper(s, target);
  let steps = 0;
  let result = step();
  while (!result.done) {
    steps++;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    result = step();
  }
  return { message: result.message, steps };
}

async function main(): Promise<void> {
  assert.equal(defaultSettings().pauseOnStartingQb, true);
  assert.equal(pauseOnStartingQb(kickoff(1, true)), true);
  assert.equal(startingQbShouldPause(true, 0, STARTING_QB_PAUSE_WEEKS - 1), false);
  assert.equal(startingQbShouldPause(true, 0, STARTING_QB_PAUSE_WEEKS), true);
  assert.equal(startingQbShouldPause(true, 7, 12), true);
  assert.equal(startingQbShouldPause(true, STARTING_QB_PAUSE_WEEKS, 18), false, "already out that long");
  assert.equal(startingQbShouldPause(true, 10, 9), false, "healing is not a new injury");
  assert.equal(startingQbShouldPause(false, 0, 18), false);

  {
    const base = kickoff(42, false);
    const syncState = clone(base);
    const yieldState = clone(base);
    const syncMsg = runSimTo(syncState, "champion");
    const yielded = await drainYielding(yieldState, "champion");
    assert.equal(yielded.message, syncMsg);
    assert.equal(yielded.message, "Champion crowned");
    assert.equal(strip(yieldState), strip(syncState));
    assert.ok(yielded.steps >= 18, `champion should yield across weeks, got ${yielded.steps}`);
    assert.ok(yieldState.phase.startsWith("offseason"));
  }

  {
    const base = kickoff(1, true);
    const syncState = clone(base);
    const yieldState = clone(base);
    const syncMsg = runSimTo(syncState, "deadline");
    const yielded = await drainYielding(yieldState, "deadline");
    assert.equal(yielded.message, syncMsg);
    assert.equal(strip(yieldState), strip(syncState));
    assert.equal(/paused/i.test(syncMsg), false, syncMsg);
    assert.ok(syncMsg.length > 0);
  }

  // Seed 1's starting quarterback does not cross 8 weeks in the regular
  // season. Trade calls and every other injury still happen. The click
  // reaches the playoffs, and it matches a run with the stop turned off.
  {
    const stopped = kickoff(1, true);
    const open = kickoff(1, false);
    const week = stopped.week;
    const stoppedMsg = runSimTo(stopped, "seasonEnd");
    const openMsg = runSimTo(open, "seasonEnd");
    assert.equal(stopped.phase, "playoffs");
    assert.equal(open.phase, "playoffs");
    assert.ok(stopped.week - week >= 17, `one click should cross the regular season, week ${week} -> ${stopped.week}`);
    assert.equal(stoppedMsg, openMsg);
    assert.equal(/paused/i.test(stoppedMsg), false, stoppedMsg);
    assert.equal(stopped.rngState, open.rngState);
    assert.equal(league(stopped), league(open));
  }

  // Plant the injury in the finished game so this tests the pause and
  // recovery clock independently of the weekly diagnosis distribution.
  {
    const stopped = kickoff(90, true, 5);
    const game = stopped.games.find(g => g.week === stopped.week &&
      (g.homeId === stopped.userTeamId || g.awayId === stopped.userTeamId))!;
    const live = createLiveGame(stopped, game.id);
    live.finishAuto();
    const seal = live.seal()!;
    const playerId = startingQb(stopped).id;
    seal.injuries = seal.injuries.filter(i => i.playerId !== playerId);
    seal.injuries.push({ playerId, injuryWeeks: 18, injuryDesc: "Broken leg" });
    writeSealedLive(stopped, seal);
    const open = clone(stopped);
    open.settings!.pauseOnStartingQb = false;
    const deadline = clone(stopped);
    const yieldState = clone(stopped);
    const msg = runSimTo(stopped, "seasonEnd");
    const yielded = await drainYielding(yieldState, "seasonEnd");
    const qb = startingQb(stopped);
    assert.equal(qb.injuryWeeks, 18);
    assert.notEqual(qb.status, "ir", "the user's club is not auto-IR'd");
    assert.equal(stopped.phase, "regular");
    assert.equal(stopped.week, 2);
    assert.equal(
      msg,
      formatSimPauseToast("your starting quarterback is out 18 weeks", "Week 1 complete"),
    );
    assert.equal(yielded.message, msg);
    assert.equal(league(yieldState), league(stopped));

    assert.equal(runSimTo(deadline, "deadline"), msg, "every Hub target shares the stop");

    const resumed = clone(stopped);
    resumed.settings = { ...(resumed.settings ?? defaultSettings()), pauseOnStartingQb: false };
    const resumeMsg = runSimTo(resumed, "seasonEnd");
    const openMsg = runSimTo(open, "seasonEnd");
    assert.equal(resumed.phase, "playoffs");
    assert.equal(resumeMsg, openMsg);
    assert.equal(resumed.rngState, open.rngState);
    assert.equal(league(resumed), league(open));
  }

  {
    const paused = kickoff(11, false);
    const open = kickoff(11, false);
    const yieldState = clone(paused);
    const pausedMsg = runSimTo(paused, "champion");
    const openMsg = runSimTo(open, "champion");
    const yielded = await drainYielding(yieldState, "champion");
    assert.equal(pausedMsg, "Champion crowned");
    assert.equal(openMsg, pausedMsg);
    assert.equal(yielded.message, pausedMsg);
    assert.ok(paused.phase.startsWith("offseason"));
    assert.ok(yielded.steps >= 18, `champion click should yield across the season, got ${yielded.steps}`);
    assert.equal(paused.rngState, open.rngState);
    assert.equal(league(paused), league(open));
    assert.equal(league(yieldState), league(open));
  }

  // Starter-holdout stop: opt-in, off by default and on older saves.
  {
    assert.equal(defaultSettings().pauseOnStarterHoldout, false);
    const old = kickoff(1, true);
    delete (old.settings as Partial<typeof old.settings>)!.pauseOnStarterHoldout;
    assert.equal(pauseOnStarterHoldout(old), false, "a save without the field reads off");
    migrate(old);
    assert.equal(old.settings!.pauseOnStarterHoldout, false, "migration backfills off");
    assert.equal(old.settings!.pauseOnStartingQb, true, "the QB stop is untouched");
  }

  // Planted seed 30: no starter holds out at kickoff. Wu files after
  // Week 2. With the stop on, the click ends right there, and the save equals
  // the same weeks stepped by hand. Off (the default), the click runs through.
  {
    const base = plantedHoldoutKickoff(true);
    assert.equal(unavailableDemandStarters(base).size, 0, "the planted kickoff is clean");
    const stopped = clone(base);
    const yieldState = clone(base);
    const msg = runSimTo(stopped, "seasonEnd");
    const yielded = await drainYielding(yieldState, "seasonEnd");
    assert.equal(stopped.phase, "regular");
    assert.equal(stopped.week, 3);
    const held = [...unavailableDemandStarters(stopped)];
    assert.equal(held.length, 1);
    const baker = stopped.players.find((p) => p.id === held[0])!;
    assert.equal(baker.psychology?.holdout, true);
    assert.equal(
      msg,
      formatSimPauseToast(`your starting ${baker.pos} ${baker.lastName} began a holdout`, "Week 2 complete"),
    );
    assert.equal(yielded.message, msg);
    assert.equal(strip(yieldState), strip(stopped));

    // Same weeks by hand: the stop only reads the save.
    const manual = clone(base);
    while (manual.week < stopped.week) advance(manual);
    assert.equal(strip(manual), strip(stopped), "a paused sim saves what manual steps save");
    assert.equal(manual.rngState, stopped.rngState);

    // Off is the default and does not stop. The weeks match the stopped run.
    const off = plantedHoldoutKickoff(false);
    const offMsg = runSimTo(off, "seasonEnd");
    assert.equal(off.phase, "playoffs");
    assert.equal(/paused/i.test(offMsg), false, offMsg);

    // Resuming with the stop off finishes in the identical league: the parent
    // RNG never saw the pause.
    const resumed = clone(stopped);
    resumed.settings!.pauseOnStarterHoldout = false;
    const resumeMsg = runSimTo(resumed, "seasonEnd");
    assert.equal(resumeMsg, offMsg);
    assert.equal(resumed.rngState, off.rngState);
    assert.equal(league(resumed), league(off));

    // No repeat: the next click with the stop on runs past the first holdout,
    // still live through Week 3, and stops only for the next new one.
    const again = clone(stopped);
    const againMsg = runSimTo(again, "seasonEnd");
    assert.equal(again.week, 7, againMsg);
    const next = [...unavailableDemandStarters(again)].filter((id) => id !== baker.id);
    assert.equal(next.length, 1);
    const second = again.players.find((p) => p.id === next[0])!;
    const injured = clone(again);
    injured.players.find(p => p.id === second.id)!.injuryWeeks = 2;
    assert.ok(!unavailableDemandStarters(injured).has(second.id), "injury takes precedence over a new holdout");
    assert.equal(
      againMsg,
      formatSimPauseToast(`your starting ${second.pos} ${second.lastName} began a holdout`, "Week 6 complete"),
    );
    const manualAgain = clone(stopped);
    advance(manualAgain);
    assert.ok(
      unavailableDemandStarters(manualAgain).has(baker.id),
      "the first holdout is still out after Week 3, and that week did not stop the sim",
    );
    const thenOff = clone(again);
    thenOff.settings!.pauseOnStarterHoldout = false;
    runSimTo(thenOff, "seasonEnd");
    assert.equal(thenOff.rngState, off.rngState);
    assert.equal(league(thenOff), league(off));
  }

  // Seed 1 kicks off with starters already holding out. Those never stop
  // the click; the first stop is a holdout filed later.
  {
    const st = holdoutKickoff(1, true);
    const already = unavailableDemandStarters(st);
    assert.ok(already.size > 0, "seed 1 kicks off with starters holding out");
    runSimTo(st, "seasonEnd");
    assert.ok(st.week > 2, `ongoing holdouts stopped the click at week ${st.week}`);
    const fresh = [...unavailableDemandStarters(st)].filter((id) => !already.has(id));
    assert.ok(fresh.length > 0, "the stop names a holdout that was not there at the click");
  }

  console.log("ok    simTo — yielded steps match a synchronous drain; opt-in starter-holdout stop");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
