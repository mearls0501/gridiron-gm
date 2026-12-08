import { projectedRoomAfterRookies, type RookieRoom } from "../core/offseason/contracts";
import { formatMoney } from "../core/select";
import { GameState } from "../core/types";

/**
 * The user's draft class against his cap room. Since #288 nothing fixes the
 * user's book at camp, so rookie deals signed by Finish the Draft can leave
 * him over the cap at Roster Cutdown. These lines warn before he spends the
 * room, and again before the deals land. They never block.
 *
 * Every figure is `projectedRoomAfterRookies`: the same bill as the FA camp
 * hold (`userFaCampHold`) on the meter the hub shows (`screenCap`).
 */

/**
 * Review-dialog warning for a deal that spends room (FA bid or signing,
 * re-sign, tag extension). Null when the deal frees room, when there is no
 * draft class left to pay, or when the room after it still covers the class.
 */
export function rookieBillSigningWarning(
  state: GameState, roomBefore: number, roomAfter: number,
): string | null {
  if (roomAfter >= roomBefore) return null;
  const { bill } = projectedRoomAfterRookies(state);
  if (bill <= 0 || roomAfter >= bill) return null;
  return `Leaves ${formatMoney(roomAfter)}; your draft class will cost about ${formatMoney(bill)}. `
    + `You'd be ${formatMoney(bill - roomAfter)} over at cutdown.`;
}

/** Finish the Draft confirm figures. Null when no pick of the user's is left. */
export interface DraftFinishCap extends RookieRoom {
  over: boolean;
  line: string;
}

export function draftFinishCap(state: GameState): DraftFinishCap | null {
  const r = projectedRoomAfterRookies(state);
  if (r.picks <= 0) return null;
  const over = r.roomAfter < 0;
  const picks = `${r.picks} remaining pick${r.picks === 1 ? "" : "s"}`;
  const line = `Rookie contracts for your ${picks}: ${formatMoney(r.bill)} cap charge. `
    + `Cap room ${formatMoney(r.room)} → ${formatMoney(r.roomAfter)}.`
    + (over
      ? ` That is ${formatMoney(-r.roomAfter)} over the cap; Roster Cutdown stays blocked until you release or restructure on /finances.`
      : "");
  return { ...r, over, line };
}
