import { openJuneWindow, projectedRoomAfterRookies, type RookieRoom } from "../core/offseason/contracts";
import { rookieContract } from "../core/offseason/draft";
import { Rng } from "../core/rng";
import { settleWaivers, userHasClaim } from "../core/waivers";
import { campCharge, campCharges, teamCap, campTotal, formatMoney } from "../core/select";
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
 * Free agency prices the class from the slots on the save. Compensatory
 * picks are awarded when the draft opens (`awardCompensatoryPicks`), so the
 * FA figure can grow by those picks. Wording only: the bill is unchanged.
 */
export function rookieBillCompNote(state: GameState): string {
  if (state.phase !== "offseason-fa") return "";
  return state.settings?.difficulty ? " (including projected compensatory picks)" : " (before any compensatory picks)";
}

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
  return `Leaves ${formatMoney(roomAfter)}; your draft class will cost about ${formatMoney(bill)}${rookieBillCompNote(state)}. `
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
  // Finish settles the wire first. A cleared player's remaining guarantee
  // can hit our books here, even though the bonus was booked when waived.
  if (state.settings?.difficulty && state.phase === "offseason-draft" && state.draft) {
    const id = state.userTeamId;
    const pending = state.waivers?.some(w=>w.originalTeamId===id || userHasClaim(w,id));
    const deferred = state.teams[id].juneHolds?.length;
    const settled = pending || deferred ? structuredClone(state) : state;
    if (pending) settleWaivers(settled);
    if (deferred) openJuneWindow(settled);
    const rng = new Rng(1);
    const hits = campCharges(settled,id);
    const current = campTotal(hits);
    for (const slot of state.draft.picks.slice(state.draft.onClock)) {
      if (slot.teamId===id && slot.playerId===null)
        hits.push(campCharge(settled,{yearsPro:0,draftedRound:slot.round},rookieContract(state,slot.round,rng,slot.pick)));
    }
    const roomAfter = teamCap(settled,id).space - (campTotal(hits)-current);
    const fullRoom = teamCap(settled,id,true).space-r.bill;
    const line = "Remaining rookie deals (" + r.picks + ") total " + formatMoney(r.bill) +
      ". Camp top-51 room" + (pending ? " after waivers" : "") + " " + formatMoney(r.room) + " → " + formatMoney(roomAfter) +
      ". Counting all contracts before cuts, " + formatMoney(Math.abs(fullRoom)) + (fullRoom<0 ? " over the cap." : " available.");
    return {...r,roomAfter,line,over:fullRoom<0};
  }
  const over = r.roomAfter < 0;
  const picks = `${r.picks} remaining pick${r.picks === 1 ? "" : "s"}`;
  const line = `Rookie contracts for your ${picks}${rookieBillCompNote(state)}: ${formatMoney(r.bill)} cap charge. `
    + `Cap room ${formatMoney(r.room)} → ${formatMoney(r.roomAfter)}.`
    + (over
      ? ` That is ${formatMoney(-r.roomAfter)} over the cap; Roster Cutdown stays blocked until you release or restructure on /finances.`
      : "");
  return { ...r, over, line };
}
