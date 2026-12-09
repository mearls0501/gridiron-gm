import { advanceOffseason } from "../core/offseason";
import { isPendingForcedMove } from "../core/owner";
import { preseasonWeeksLeft } from "../core/preseason";
import { advance as advanceSeason } from "../core/season/engine";
import { rosterIssues } from "../core/select";
import type { GameState } from "../core/types";
import { hubAdvanceBlock } from "../view/seasonStartGate";

/**
 * The hub's offseason advance.
 *
 * The game never cuts or signs for the user here (playtest 2, 2026-12-08,
 * N1): an illegal roster is reviewed first (`planRosterRepair(state,
 * "cutdown")`) and applied only on the user's say-so, so the cutdown runs
 * with `userCutdown: false`.
 *
 * Start the Season is one step (playtest 1 minor 15). From a finished camp
 * the cutdown rolls the calendar to the preseason, and when nothing blocks
 * the preseason door (`hubAdvanceBlock`) the regular season starts in the
 * same click. When something does, the hub stops in the preseason and says
 * why. Same calls, in the same order, as two clicks.
 */
export function advanceHubOffseason(state: GameState): string {
  const startsSeason = state.phase === "offseason-final" && preseasonWeeksLeft(state) === 0;
  const message = advanceOffseason(state, { userCutdown: false });
  if (!startsSeason || state.phase !== "preseason") return message;
  if (isPendingForcedMove(state) || state.forcedMove?.retired) return message;
  const block = hubAdvanceBlock("preseason", rosterIssues(state, state.userTeamId));
  if (block) return `${message}. ${block}`;
  return advanceSeason(state);
}
