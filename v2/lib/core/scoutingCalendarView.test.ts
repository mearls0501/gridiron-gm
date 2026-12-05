/**
 * calendarView is the read-only window the Hub, briefing and draft room
 * label. It must name the same window the calendar will actually be in once
 * the save is touched: a stored window outside the phase's floor/ceiling (or
 * not a window at all) must not leak into the label.
 *
 * Run: npx tsx lib/core/scoutingCalendarView.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { WINDOW_LABEL, calendarView, ensureScouting } from "./scouting";
import type { GameState, ScoutingWindow } from "./types";

function staleState(phase: GameState["phase"], stored: string): GameState {
  const state = newGame({ seed: 42, userTeamId: 0 });
  ensureScouting(state);
  state.phase = phase;
  state.scouting!.window = stored as ScoutingWindow;
  return state;
}

function check(phase: GameState["phase"], stored: string, expected: ScoutingWindow): void {
  const state = staleState(phase, stored);
  const view = calendarView(state);
  assert.equal(
    view.label,
    WINDOW_LABEL[expected],
    `${phase} with stored "${stored}": label "${view.label}" should be "${WINDOW_LABEL[expected]}"`
  );
  assert.equal(view.window, expected, `${phase} with stored "${stored}": window`);
  assert.ok(Array.isArray(view.methods) && view.methods.length > 0, `${phase}: methods`);

  // The read-only view must agree with what the calendar becomes once synced.
  const synced = structuredClone(state);
  const actual = ensureScouting(synced).window;
  assert.equal(view.window, actual, `${phase} with stored "${stored}": view vs synced calendar`);
}

// Below the floor: free agency starts at the combine, not in-season film.
check("offseason-fa", "filmFocus", "combine");
// Above the ceiling: in-season is locked to film, whatever was stored.
check("regular", "privateVisits", "filmFocus");
// Draft complete floor/ceiling is UDFA prep.
check("offseason-final", "allStar", "udfaPrep");
// Inside the range is left alone.
check("offseason-fa", "proDays", "proDays");

// A corrupt stored window falls back to the floor instead of an undefined label.
{
  const state = staleState("offseason-fa", "bogus");
  const view = calendarView(state);
  assert.equal(view.label, WINDOW_LABEL.combine, `bogus stored window: label "${view.label}"`);
}

console.log("scoutingCalendarView: calendarView label clamps to the phase window range");
