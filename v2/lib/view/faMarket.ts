import {
  CONTENDER_PULL_PER_WIN, LostBid, OfferAppeal, leadingOfferByAppeal, offerAppeal, previewUserBid,
} from "../core/offseason/freeAgency";
import { teamOutlook } from "../core/frontOffice";
import { formatMoney } from "../core/select";
import { FaBid, GameState } from "../core/types";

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
    title: `Strongest offer on the board as he reads it: money against his asking price, how much is up front, and the club's last-season record (${wins(lead.appeal.wins)}).${
      lessMoney ? ` It leads a bigger ${formatMoney(top!.apy)}/yr offer from ${top!.teamId === state.userTeamId ? "you" : state.teams[top!.teamId]?.abbr ?? "CPU"}.` : ""
    } Clubs not on the board yet can still bid when the market advances.`,
    mine,
  };
}

function topApyBid(state: GameState, playerId: number): FaBid | undefined {
  return state.fa?.bids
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
  const head = `Money is not all he weighs. He also counts how much is up front and the bidding club's last-season record — each win is worth about ${perWin}% of salary to him (your club: ${wins(yourWins)}).`;
  const rivals = (state.fa?.bids ?? []).filter((b) => b.playerId === playerId && b.teamId !== uid);
  if (rivals.length === 0) return `${head} Rival clubs can still join when the market advances.`;
  const yours: OfferAppeal = offerAppeal(state, p, previewUserBid(state, p, years, apy));
  let best: { b: FaBid; a: OfferAppeal } | null = null;
  for (const b of rivals) {
    const a = offerAppeal(state, p, b);
    if (!best || a.appeal > best.a.appeal) best = { b, a };
  }
  const abbr = state.teams[best!.b.teamId]?.abbr ?? "CPU";
  const verdict = yours.appeal >= best!.a.appeal
    ? `As he reads it today, this beats ${abbr}'s ${formatMoney(best!.b.apy)}/yr (${wins(best!.a.wins)}), He adds a little of his own judgement, and clubs not on the board can still join.`
    : `As he reads it today, ${abbr}'s ${formatMoney(best!.b.apy)}/yr (${wins(best!.a.wins)}) still beats this — to lead it on money alone you need about ${formatMoney(Math.ceil(apy * best!.a.appeal / yours.appeal / 50_000) * 50_000)}/yr.`;
  return `${head} ${verdict}`;
}
