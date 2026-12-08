/**
 * The CPU front office's one-line reason on an incoming offer.
 *
 * The stored `rationale` is chosen by posture alone, so every rebuilding
 * club said "We like the age profile…" about every player, a 29-year-old
 * included. The line is rebuilt here from the deal itself: who they are
 * asking for, his age, whether his position is on their needs list, and
 * what they are paying with. Display only: deterministic, no RNG, no
 * writes. Offers for picks keep the stored line.
 */
import { needsOf } from "../core/trades";
import { teamOutlook } from "../core/frontOffice";
import { GameState, Player, TradeOffer } from "../core/types";

const YOUNG = 25;
const VETERAN = 29;

/** The user's player the club most wants out of this offer (highest grade), if any. */
function target(state: GameState, offer: TradeOffer): Player | null {
  let best: Player | null = null;
  for (const a of offer.get) {
    if (a.kind !== "player") continue;
    const p = state.players.find((x) => x.id === a.playerId);
    if (p && (!best || p.ovr > best.ovr)) best = p;
  }
  return best;
}

export function offerReason(state: GameState, offer: TradeOffer): string {
  const p = target(state, offer);
  if (!p) return offer.rationale;
  const { posture } = teamOutlook(state, offer.fromTeamId);
  const need = needsOf(state, offer.fromTeamId).includes(p.pos);
  const paysPicks = offer.give.some((a) => a.kind === "pick");
  const paysPlayers = offer.give.some((a) => a.kind === "player");

  if (posture === "contend") {
    if (need) return `${p.pos} is the hole in our lineup, and our window is open now.`;
    if (p.age >= VETERAN) return `We want a proven ${p.pos} for this run; his age does not worry us.`;
    return `Our window is open. We would rather have a ${p.pos} who plays now than ${paysPicks ? "the pick" : "what we are sending"}.`;
  }
  if (posture === "rebuild") {
    if (p.age <= YOUNG) {
      return need
        ? `He is ${p.age} and ${p.pos} is a need: we can build around him.`
        : `He is ${p.age}. We like the age profile and we have the room to be patient with him.`;
    }
    if (need) return `${p.pos} is a need for us, and we would rather fill it by trade than overpay in free agency.`;
    return paysPlayers
      ? `We think he is worth more to us than what we are sending.`
      : `We would pay in picks for a ${p.pos} at the right price, and this is it.`;
  }
  if (need) return `${p.pos} is a need for us, and he fills it.`;
  if (p.age <= YOUNG) return `He is ${p.age}, and this fits how we want the roster to look next year.`;
  return `A ${p.pos} with his experience fits how we want the roster to look next year.`;
}
