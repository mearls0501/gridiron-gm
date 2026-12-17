import { GameState, TRADE_DEADLINE_WEEK, TradeOffer } from "./types";

type Calendar = Pick<GameState, "phase" | "season" | "week">;

// Inbox offers live for the week made and two more, at most through
// deadline week. Draft-clock proposals have their own lifetime.
export function lastOfferWeek(offer: TradeOffer): number {
  return Math.min(offer.week + 2, TRADE_DEADLINE_WEEK);
}

export function currentInboxOffer(state: Calendar, offer: TradeOffer): boolean {
  if (offer.season !== state.season || offer.week > state.week) return false;
  if (state.phase === "regular") return state.week <= lastOfferWeek(offer);
  if (state.phase === "preseason") return offer.week === 0;
  // Offseason stages keep the final playoff week on the season clock.
  return state.phase.startsWith("offseason") &&
    (offer.week > TRADE_DEADLINE_WEEK || (state.week === 0 && offer.week === 0));
}

export function tradeDeadlineText(week: number): string {
  if (week > TRADE_DEADLINE_WEEK) return "Trades reopen at season review.";
  const when = week === TRADE_DEADLINE_WEEK ? "this week" :
    week === TRADE_DEADLINE_WEEK - 1 ? "next week" : "";
  return when ? `Trade deadline ${when}, after Week ${TRADE_DEADLINE_WEEK}.`
    : `Trades close after Week ${TRADE_DEADLINE_WEEK}.`;
}

export function offerExpiryText(state: Calendar, offer: TradeOffer): string {
  if (state.phase !== "regular") return "";
  const last = lastOfferWeek(offer);
  return state.week === last ? `Last chance · expires after Week ${last}` : `Expires after Week ${last}`;
}
