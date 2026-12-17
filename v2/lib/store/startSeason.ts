import { advanceOffseason } from "../core/offseason";
import { isPendingForcedMove } from "../core/owner";
import { preseasonWeeksLeft } from "../core/preseason";
import { advance as advanceSeason, leagueAccountingBlock } from "../core/season/engine";
import { rosterCount, rosterIssues, teamCap, type CapSummary } from "../core/select";
import type { GameState } from "../core/types";
import { hubAdvanceBlock } from "../view/seasonStartGate";

/**
 * Why the user's club cannot start the regular season from the preseason
 * door, or null. The one check Start the Season makes: every contract
 * counted (the top-51 rule is off once camp closes), dead money, practice
 * squad and IR included, and a legal 53.
 */
export function seasonStartBlock(state: GameState): string | null {
  return hubAdvanceBlock("preseason", rosterIssues(state, state.userTeamId)) ?? leagueAccountingBlock(state);
}

/** Start the Season from a finished camp: the click that ends camp. */
export function startsSeasonFromCamp(state: GameState): boolean {
  return state.phase === "offseason-final" && preseasonWeeksLeft(state) === 0;
}

export interface SeasonStartPreview {
  /** A private copy of the franchise, rolled to the preseason door. */
  state: GameState;
  /** The calendar's own message for the roll. */
  message: string;
  /** The user's cap sheet at the door: the figure the season-start check reads. */
  cap: CapSummary;
  /** Active roster at the door. */
  roster: number;
  /** `seasonStartBlock` at the door; null when the season can start. */
  block: string | null;
  /** The owner ended the user's tenure in the roll; the season start is not his call. */
  forcedMove: boolean;
}

/**
 * Close camp on a copy and read the result: league cutdown, waivers,
 * carryover, the calendar roll. Nothing live changes, the RNG included.
 *
 * This is the only code that closes camp for the hub. The cutdown review
 * prices its cap figure with it, and Start the Season runs it and adopts
 * the copy, so the figure the review shows is the figure the season starts
 * on (playtest 3, 2026-12-10, M1: the review read the camp top-51 meter and
 * missed the 52nd and 53rd contracts, dead money and practice-squad stashes).
 */
export function previewSeasonStart(state: GameState): SeasonStartPreview {
  const copy = JSON.parse(JSON.stringify(state)) as GameState;
  const message = advanceOffseason(copy, { userCutdown: false });
  const forcedMove = isPendingForcedMove(copy) || !!copy.forcedMove?.retired;
  return {
    state: copy,
    message,
    cap: teamCap(copy, copy.userTeamId),
    roster: rosterCount(copy, copy.userTeamId),
    block: copy.phase === "preseason" ? seasonStartBlock(copy) : null,
    forcedMove,
  };
}

/** Make `target` the (already private) `fresh` franchise, in place. */
function adoptOwned(target: GameState, fresh: GameState): void {
  const t = target as unknown as Record<string, unknown>;
  for (const key of Object.keys(t)) {
    if (!(key in fresh)) delete t[key];
  }
  Object.assign(target, fresh);
}

/**
 * The hub's offseason advance.
 *
 * The game never cuts or signs for the user here (playtest 2, 2026-12-08,
 * N1): an illegal roster is reviewed first (`planRosterRepair(state,
 * "cutdown")`) and applied only on the user's say-so, so the cutdown runs
 * with `userCutdown: false`.
 *
 * Start the Season is one step (playtest 1 minor 15). From a finished camp
 * the roll to the preseason runs on a copy (`previewSeasonStart`). When the
 * preseason door is open the copy is adopted and the regular season starts
 * in the same click. When it is not (over the cap with every contract
 * counted, or not a legal 53), nothing changes: the club stays in camp,
 * where the user can still cut and restructure, and the message says why.
 * It never parks him in a preseason he cannot leave (playtest 3 M1).
 */
export function advanceHubOffseason(state: GameState): string {
  if (!startsSeasonFromCamp(state)) return advanceOffseason(state, { userCutdown: false });
  const preview = previewSeasonStart(state);
  if (preview.state.phase !== "preseason") {
    adoptOwned(state, preview.state);
    return preview.message;
  }
  if (preview.forcedMove) {
    adoptOwned(state, preview.state);
    return preview.message;
  }
  if (preview.block) return `Season not started. ${preview.block}`;
  adoptOwned(state, preview.state);
  return advanceSeason(state);
}
