/**
 * Free-agent offer guard rails (playtest 3, M3).
 *
 * A wrong-row bid of 36× asking ($28.5M a year for a $795K CB scouted 52–56)
 * went through with no warning: the review named neither position nor OVR,
 * and a TE with the same full name sat two rows above. About 19% of
 * generated players share a full name with someone.
 *
 * View only. Nothing here changes what the writer accepts: the asking floor,
 * the cap and the roster limit stay in core (`placeUserBid` / `signPlayer`).
 * These lines make a mistake visible and ask for an explicit yes before a
 * far-above-market amount is confirmed. They never block a legitimate
 * overpay.
 */
import { userBids } from "../core/offseason/freeAgency";
import { askingPrice, projectedRoomAfterRookies } from "../core/offseason/contracts";
import { marketApy } from "../core/generate";
import { knowsTrueRatings, veteranIntel, visibleOvr } from "../core/scouting";
import { rosterCount, startSeason } from "../core/select";
import { GameState, LEAGUE_MINIMUM, Player, Position, ROSTER_LIMIT } from "../core/types";
import { formatMoney } from "./format";

/**
 * Warn when the offer's APY is more than this multiple of his asking price
 * (the ask the user's scouts see, `askingPrice`).
 *
 * Why 3× and not 2×: CPU clubs price on their own read of a player, and the
 * user's ask comes from his. Across 2,152 CPU bids in 10 new leagues (all
 * four waves) the median was 1.36× the user's ask, 8.7% were above 2× (a
 * player the user's scouts underrate), and only 1.2% were above 3×. A 2×
 * line would flag about one market-rate bid in eleven and train the user to
 * tick the box without reading. Past 3× is beyond almost anything a rival
 * pays, and it still catches the playtest's 36× wrong-row bid and any
 * slipped decimal (10×) by a wide margin.
 */
export const OVERBID_MULTIPLE = 3;

/** The free agent as the user's scouts see him. */
export interface PlayerIdentity {
  pos: Position;
  age: number;
  /** What the screen may print for OVR (`visibleOvr`): a band for a free agent. */
  ovr: string;
  /** Club abbreviation, or "FA". */
  club: string;
}

export function playerIdentity(state: GameState, p: Player): PlayerIdentity {
  const club = p.teamId === null ? "FA" : state.teams[p.teamId]?.abbr ?? "FA";
  return { pos: p.pos, age: p.age, ovr: visibleOvr(state, p), club };
}

/** One line: "CB · age 25 · OVR 52-56 · FA". */
export function identityLine(state: GameState, p: Player): string {
  const id = playerIdentity(state, p);
  return `${id.pos} · age ${id.age} · OVR ${id.ovr} · ${id.club}`;
}

/** Short tag under a duplicated name in a list: "CB · 25 · 52-56". */
export function nameDisambiguator(state: GameState, p: Player): string {
  const id = playerIdentity(state, p);
  return `${id.pos} · ${id.age} · ${id.ovr}`;
}

const fullName = (p: Player) => `${p.firstName} ${p.lastName}`;

/** Ids of players in `list` whose full name appears more than once in it. */
export function duplicateNameIds(list: readonly Player[]): Set<number> {
  const byName = new Map<string, number[]>();
  for (const p of list) {
    const k = fullName(p);
    const ids = byName.get(k);
    if (ids) ids.push(p.id);
    else byName.set(k, [p.id]);
  }
  const out = new Set<number>();
  for (const ids of byName.values()) if (ids.length > 1) for (const id of ids) out.add(id);
  return out;
}

/**
 * Review note when another player in the same list has his name. Null when
 * the name is unique there.
 */
export function namesakeNote(state: GameState, p: Player, list: readonly Player[]): string | null {
  const others = list.filter((q) => q.id !== p.id && fullName(q) === fullName(p));
  if (others.length === 0) return null;
  const desc = others
    .map((q) => `${nameDisambiguator(state, q)}, asking ${formatMoney(askingPrice(state, q))}`)
    .join("; ");
  const who = others.length === 1 ? "Another free agent is" : `${others.length} other free agents are`;
  return `${who} also named ${fullName(p)} (${desc}). This offer is for the ${nameDisambiguator(state, p)}.`;
}

/** "36×" above ten, "2.5×" below. */
export function formatMultiple(m: number): string {
  if (!Number.isFinite(m)) return "—";
  return m >= 10 ? `${Math.round(m)}×` : `${(Math.round(m * 10) / 10).toFixed(1).replace(/\.0$/, "")}×`;
}

/**
 * The going rate for his position and scouted rating band, from the same
 * `marketApy` curve that sets every asking price. The band is what the
 * user's scouts see (`veteranIntel`); his own players are known exactly.
 */
export function marketRange(state: GameState, p: Player): { low: number; high: number } {
  const [lo, hi] = knowsTrueRatings(state, p)
    ? [p.ovr, p.ovr]
    : (() => { const i = veteranIntel(state, p); return [i.ovrLow, i.ovrHigh]; })();
  const price = (ovr: number) => marketApy(ovr, p.pos, p.age, state.season, startSeason(state), state.economyVersion);
  const ask = askingPrice(state, p);
  return {
    low: Math.min(price(lo), ask),
    high: Math.max(price(hi), ask),
  };
}

export interface OverbidWarning {
  asking: number;
  apy: number;
  years: number;
  /** apy / asking. */
  multiple: number;
  marketLow: number;
  marketHigh: number;
  /** The warning paragraph. */
  message: string;
  /** Checkbox label for the explicit yes. */
  confirmLabel: string;
}

/**
 * Null when the offer is at or under `OVERBID_MULTIPLE` × asking. Over it,
 * the warning names the multiple, his ask, the total and the market range
 * for his position and scouted band.
 */
export function overbidWarning(state: GameState, p: Player, years: number, apy: number): OverbidWarning | null {
  const asking = askingPrice(state, p);
  if (!(asking > 0) || !(apy > 0)) return null;
  const multiple = apy / asking;
  if (multiple <= OVERBID_MULTIPLE) return null;
  const { low, high } = marketRange(state, p);
  const id = playerIdentity(state, p);
  const range = low === high ? `is about ${formatMoney(low)}` : `runs ${formatMoney(low)}–${formatMoney(high)}`;
  const x = formatMultiple(multiple);
  const total = apy * years;
  const message =
    `He is asking ${formatMoney(asking)} a year; you are offering ${formatMoney(apy)}, ${x} asking `
    + `(${formatMoney(total)} over ${years} year${years === 1 ? "" : "s"}). `
    + `The market for a ${id.pos} scouted ${id.ovr} at ${id.age} ${range} a year, and rival bids almost never go past 3× asking. `
    + `Check this is the player you meant.`;
  return {
    asking, apy, years, multiple, marketLow: low, marketHigh: high, message,
    confirmLabel: `Yes, pay ${x} asking (${formatMoney(apy)} a year)`,
  };
}

/**
 * Whether the room left can still fill the 53. Every open spot left after
 * this offer (and, for a bid, the user's other outstanding bids) costs at
 * least the league minimum; picks still to be made cost their rookie bill.
 * Null when the room covers it, or when the rookie-bill warning already
 * says he is short (`rookieBillSigningWarning`).
 *
 * `rosterAfter` counts this deal and every outstanding bid as signed.
 */
export function rosterFillWarning(
  state: GameState, rosterAfter: number, roomAfter: number,
): string | null {
  const open = ROSTER_LIMIT - rosterAfter;
  if (open <= 0) return null;
  const { picks, bill } = projectedRoomAfterRookies(state);
  if (bill > 0 && roomAfter < bill) return null;
  const draftSpots = Math.min(picks, open);
  const minSpots = open - draftSpots;
  if (minSpots <= 0) return null;
  const need = bill + minSpots * LEAGUE_MINIMUM;
  if (roomAfter >= need) return null;
  const fill = draftSpots > 0
    ? `Your ${draftSpots} draft pick${draftSpots === 1 ? "" : "s"} (about ${formatMoney(bill)}) plus ${minSpots} more at the league minimum (${formatMoney(LEAGUE_MINIMUM)} each) need`
    : `Filling them at the league minimum (${formatMoney(LEAGUE_MINIMUM)} each) needs`;
  return `Leaves ${formatMoney(roomAfter)} for ${open} open roster spot${open === 1 ? "" : "s"}. `
    + `${fill} ${formatMoney(need)}, ${formatMoney(need - roomAfter)} more than that. You need ${ROSTER_LIMIT} to start the season.`;
}

/** Roster count once this offer and the user's other outstanding bids all land. */
export function rosterAfterOffer(state: GameState, playerId: number, bidding: boolean): number {
  const now = rosterCount(state, state.userTeamId);
  if (!bidding) return now + 1;
  const others = userBids(state).filter(b => b.playerId !== playerId).length;
  return now + others + 1;
}
