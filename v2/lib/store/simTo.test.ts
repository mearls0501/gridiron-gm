/**
 * Hub simTo scheduling. Yielding between steps must not move the save.
 *
 * Run: npx tsx lib/store/simTo.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { advance } from "../core/season/engine";
import { defaultSettings, type GameState } from "../core/types";
import { runSimTo, simToStepper, type SimTarget } from "./simTo";
import { unavailableDemandStarters } from "../view/weeklyAttention";

function strip(s: GameState): string {
  const copy = { ...s } as Record<string, unknown>;
  delete copy.createdAt;
  delete copy.updatedAt;
  return JSON.stringify(copy);
}

function kickoff(seed: number, pauses: boolean): GameState {
  const st = newGame({ seed });
  st.settings = defaultSettings();
  if (!pauses) {
    st.settings.pauseOn.tradeOffer = false;
    st.settings.pauseOn.injuredStarter = false;
    st.settings.pauseOn.milestone = false;
  }
  advance(st);
  return st;
}

function clone(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s)) as GameState;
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
    assert.ok(syncMsg.length > 0);
  }

  {
    const s = newGame({ seed: 54321, userTeamId: 4 }); advance(s);
    s.settings!.pauseOn = { tradeOffer: false, injuredStarter: true, milestone: false };
    const expected = clone(s), old = unavailableDemandStarters(s);
    advance(expected);
    assert.ok([...unavailableDemandStarters(expected)].some(id => !old.has(id)), "fixed seed naturally files a new starter holdout");
    const step = simToStepper(s, "seasonEnd");
    const result = step(); assert.equal(result.done, true);
    assert.match(result.done ? result.message : "", /starter began holding out/);
    assert.equal(strip(s), strip(expected), "pause does not change that week's simulation or save");
    assert.deepEqual(step(), result, "finished pause is idempotent");
    const disabled = newGame({ seed: 54321, userTeamId: 4 }); advance(disabled);
    disabled.settings!.pauseOn = { tradeOffer: false, injuredStarter: false, milestone: false };
    const unchecked = clone(disabled); advance(unchecked);
    assert.equal(simToStepper(disabled, "seasonEnd")().done, false, "existing starter-loss preference disables holdout interruptions too");
    assert.equal(strip(disabled), strip(unchecked));
  }
  console.log("ok    simTo — yielded steps match a synchronous drain; new holdout pause respects preference and preserves exact simulation");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
