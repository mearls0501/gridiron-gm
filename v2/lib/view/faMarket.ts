import {
  marketPriority, liveBids, userBids, bidCapHit, CONTENDER_PULL_PER_WIN, LostBid, OfferAppeal, leadingOfferByAppeal, offerAppeal, previewUserBid,
} from "../core/offseason/freeAgency";
import { teamOutlook } from "../core/frontOffice";
import { formatMoney } from "../core/select";
import { factor } from "../core/difficulty";
import { askingPrice, projectedRoomAfterRookies } from "../core/offseason/contracts";
import { FaBid, GameState, Player } from "../core/types";

/**
 * Free-agency wording on the player's own read of an offer (`offerAppeal`,
 * the deterministic part of `offerScore`).
 *
 * Playtest 2026-12-06 (M6): a 5yr/$37.0M user bid lost to JAX's 5yr/$35.6M
 * and the screen said "You were outbid". He took the contender. These
 * strings say what the decision actually weighed.
 */

const wins = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} win${n === 1 ? "" : "s"}`;
const pct = (x: number) => `${(Math.abs(x - 1) * 100).toFixed(1)}%`;

/**
 * Why a user bid lost, in one clause. `abbr` is the winning club.
 * - More money per year: plainly outbid.
 * - Less money, but a bigger contender or guarantee factor: name it and the
 *   dollars it outweighed.
 * - Less money, and his deterministic read still favoured the user: the
 *   offers were within his own noise (`CHOICE_NOISE_SD`), and he chose the
 *   other club anyway.
 */
export function lostBidReason(lost: Pick<LostBid, "apy" | "userBid" | "userAppeal" | "winnerAppeal">, abbr: string): string {
  const diff = lost.userBid.apy - lost.apy;
  if (diff < 0 && formatMoney(lost.apy) === formatMoney(lost.userBid.apy)) {
    return `outbid: ${abbr} offered $${Math.abs(diff).toLocaleString("en-US")} more per year`;
  }
  if (diff < 0) {
    return `outbid: ${abbr} offered ${formatMoney(lost.apy)}/yr to your ${formatMoney(lost.userBid.apy)}/yr`;
  }
  const u = lost.userAppeal;
  const w = lost.winnerAppeal;
  const more = diff > 0 ? `your ${formatMoney(diff)}/yr more` : "the same money";
  const reasons: string[] = [];
  if (w.contender > u.contender) {
    reasons.push(`contender pull (${abbr} ${wins(w.wins)} last season, you ${wins(u.wins)}; worth ${pct(w.contender / u.contender)} of salary to him)`);
  }
  if (w.guarantee > u.guarantee) {
    reasons.push(`more of the deal up front (worth ${pct(w.guarantee / u.guarantee)} to him)`);
  }
  if ((w.security ?? 1) > (u.security ?? 1)) reasons.push("more guaranteed pay beyond year one");
  if ((w.role ?? 1) > (u.role ?? 1)) reasons.push("a clearer path to playing time");
  if (w.appeal > u.appeal && reasons.length > 0) {
    return `chose ${abbr}: ${reasons.join(" and ")} outweighed ${more}`;
  }
  return `chose ${abbr}: the offers were close enough to be his call, and he took ${abbr} over ${more}`;
}

/** Row label for the board's leading offer, by the player's own read. */
export function leadingOfferCell(state: GameState, playerId: number): { text: string; title: string; mine: boolean } | null {
  const lead = leadingOfferByAppeal(state, playerId);
  if (!lead) return null;
  const mine = lead.bid.teamId === state.userTeamId;
  const abbr = mine ? "You" : state.teams[lead.bid.teamId]?.abbr ?? "CPU";
  const top = topApyBid(state, playerId);
  const lessMoney = top && top.apy > lead.bid.apy;
  return {
    text: `${abbr} ${formatMoney(lead.bid.apy)}${lessMoney ? " · team pull" : ""}`,
    title: `Strongest offer on the board as he reads it: money against his asking price, how much is up front, ${state.economyVersion === 2 ? "longer guarantees, playing time, " : ""}and the club's last-season record (${wins(lead.appeal.wins)}).${
      lessMoney ? ` It leads a bigger ${formatMoney(top!.apy)}/yr offer from ${top!.teamId === state.userTeamId ? "you" : state.teams[top!.teamId]?.abbr ?? "CPU"}.` : ""
    } The player decides when the wave advances.`,
    mine,
  };
}

function topApyBid(state: GameState, playerId: number): FaBid | undefined {
  return liveBids(state)
    .filter((b) => b.playerId === playerId)
    .sort((a, b) => b.apy - a.apy || a.teamId - b.teamId)[0];
}

/**
 * Bid dialog note: money is not the only thing he weighs. Uses the same
 * `offerAppeal` the wave decides on; compares this offer with the strongest
 * rival offer on the board (by his read), if there is one.
 */
export function bidPullNote(state: GameState, playerId: number, years: number, apy: number): string {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return "";
  const uid = state.userTeamId;
  const yourWins = teamOutlook(state, uid).wins;
  const perWin = (CONTENDER_PULL_PER_WIN * 100).toFixed(1);
  const head = state.economyVersion === 2
    ? `Priority · ${marketPriority(state,p)}. He weighs salary, signing bonus, guaranteed pay beyond year one, a path to starting and last season’s record. Your club had ${wins(yourWins)}.`
    : state.settings?.difficulty
    ? `He weighs salary, signing bonus and last season’s record. Losing teams need a larger offer to compete at equal guarantees. Your club had ${wins(yourWins)}.`
    : `Money is not all he weighs. He also counts how much is up front and the bidding club's last-season record — each win is worth about ${perWin}% of salary to him (your club: ${wins(yourWins)}).`;
  const rivals = liveBids(state).filter((b) => b.playerId === playerId && b.teamId !== uid);
  if (rivals.length === 0) return `${head} No other club has bid this wave.`;
  const yours: OfferAppeal = offerAppeal(state, p, previewUserBid(state, p, years, apy));
  let best: { b: FaBid; a: OfferAppeal } | null = null;
  for (const b of rivals) {
    const a = offerAppeal(state, p, b);
    if (!best || a.appeal > best.a.appeal) best = { b, a };
  }
  const abbr = state.teams[best!.b.teamId]?.abbr ?? "CPU";
  const verdict = yours.appeal >= best!.a.appeal
    ? `As he reads it today, this beats ${abbr}'s ${formatMoney(best!.b.apy)}/yr (${wins(best!.a.wins)}). His final choice can still differ.`
    : `As he reads it today, ${abbr}'s ${formatMoney(best!.b.apy)}/yr (${wins(best!.a.wins)}) still beats this — to lead it on money alone you need about ${formatMoney(Math.ceil(apy * best!.a.appeal / yours.appeal / 50_000) * 50_000)}/yr.`;
  return `${head} ${verdict}`;
}

// All-Pro opening auctions on the same 76 targets won 6 at +5%, 25 at
// +20%, and 53 at +35%. Use those as planning anchors for top targets,
// never as odds. Later waves and depth players use a smaller cushion.
export function bidGuide(state: GameState, p: Player, years: number, premium: boolean) {
  if (state.phase !== "offseason-fa" || !state.fa || state.fa.complete ||
      !Number.isInteger(years) || years < 1 || years > 6) return null;
  const ask = askingPrice(state, p);
  const ours = (apy: number) => previewUserBid(state, p, years, apy);
  const rivals = liveBids(state).filter(b => b.playerId === p.id && b.teamId !== state.userTeamId);
  const lead = Math.max(0, ...rivals.map(b => offerAppeal(state, p, b).appeal));
  const step = 50_000;
  const roundUp = (price: number) => Math.ceil(price / step) * step;
  const opening = premium && state.fa.round <= 1;
  const pressure = factor(state, "market");
  let low = roundUp(ask * Math.max(1, (opening ? 1.2 : 1) * pressure));
  // Match the strongest visible rival on the player's terms. A change in
  // salary also changes his bonus, so reprice the actual candidate bid.
  if (lead > 0) {
    let high = Math.max(low, roundUp(ask * lead * 2));
    while (low < high) {
      const mid = low + Math.floor((high - low) / (2 * step)) * step;
      if (offerAppeal(state, p, ours(mid)).appeal > lead) high = mid;
      else low = mid + step;
    }
  }
  const high = roundUp(Math.max(low * (rivals.length ? 1.06 : 1), ask * (opening ? 1.35 : 1.1) * pressure));
  const reserved = userBids(state).filter(b => b.playerId !== p.id)
    .reduce((sum, b) => sum + bidCapHit(state, b), 0);
  const room = projectedRoomAfterRookies(state).roomAfter - reserved;
  return { low, high, opening, rivals: rivals.length, room,
    roomAfter: (apy: number) => room - bidCapHit(state, ours(apy)),
    fits: (apy: number) => bidCapHit(state, ours(apy)) <= room };
}
