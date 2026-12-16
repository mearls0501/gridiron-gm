import { picksOwnedBy, proposeFromUser } from "../core/trades";
import type { GameState, TradeOffer } from "../core/types";

/** A high percentage margin on a late pick need not buy a whole round. */
export function pickCeilingRead(state: GameState, offer: TradeOffer): string | null {
  const [pick] = offer.get;
  if (offer.give.length !== 1 || offer.give[0].kind !== "player" ||
      offer.get.length !== 1 || pick.kind !== "pick") return null;
  const better = picksOwnedBy(state, offer.toTeamId, pick.season).filter(p => p.round < pick.round);
  const upgrade = better.find(p => proposeFromUser(state, offer.toTeamId, offer.give,
    [{kind:"pick", season:p.season, originalTeamId:p.originalTeamId, round:p.round}]).verdict.accept);
  if (upgrade) return "They would also accept a round " + upgrade.round + " pick from their holdings that year.";
  return better.length ? "This is the best round they’ll give for him alone that year." :
    "They hold no earlier round that year.";
}

/** Added when the other club's margin is at least 15% of the deal. */
export const OVERPAYING_LINE = "You're overpaying — try a smaller sweetener.";

/**
 * The overpaying line for the deal on the table. "Sweetener" only makes sense
 * when you are sending something on top of the main piece; with a single
 * asset going out, the room is on the other side of the deal.
 */
export function overpayingLine(sending: number): string {
  if (sending >= 2) return OVERPAYING_LINE;
  return "You're overpaying — ask for more in return.";
}

/**
 * The other club's read, in the language a GM would actually get.
 *
 * `scale` is the total value of both packages in that club's currency,
 * so the margin is a share of the deal.
 */
export function readOfMargin(
  margin: number,
  scale: number,
): { text: string; tone: "good" | "warn" | "bad"; overpaying: boolean } {
  const r = scale > 0 ? margin / scale : 0;
  if (margin > 0) {
    if (r >= 0.15) return { text: "They would jump at this.", tone: "good", overpaying: true };
    if (r >= 0.05) return { text: "They like this. It gets done.", tone: "good", overpaying: false };
    return { text: "They would take it, but only just.", tone: "good", overpaying: false };
  }
  if (r >= -0.05) return { text: "Close, but they want a little more.", tone: "warn", overpaying: false };
  if (r >= -0.2) return { text: "Not close yet — they want considerably more.", tone: "bad", overpaying: false };
  return { text: "Not interested. This is nowhere near enough.", tone: "bad", overpaying: false };
}
