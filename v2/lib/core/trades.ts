import { currentInboxOffer } from "./tradeTiming";
import { recordDeparture } from "./cash";
import { postCharge } from "./accounting";
import { commissioner, factor } from "./difficulty";
import { Rng, clamp } from "./rng";
import { POSITION_VALUE } from "./ratings";
import {
  DraftPick, GameState, PICK_HORIZON, PickOwnership, Player, POSITION_MIN, POSITION_TARGET,
  Position, ROSTER_LIMIT, STARTERS, TRADE_DEADLINE_WEEK, TradeAsset, TradeOffer, isCampPhase, rosterLimit,
} from "./types";
import {
  deadMoney, formatMoney, departureBonus, annualCapHit, arrivingCapHit, capHit, departingPaidOut, isActiveRoster, positionCount,
  bonusCharge, remainingBonusProration, rosterCount, settlePaidWeeks, teamCap, teamRoster,
} from "./select";
import { Posture, REPLACEMENT_OVR, evaluate, frontOffice, teamOutlook } from "./frontOffice";
import { cutPlayer, pendingOffers, tradeRookieHold, askingPrice, transactionContract, tagWindowCap } from "./offseason/contracts";
import { draftOrder } from "./season/standings";
import { playerById, rosterMoved, teamPool } from "./rosterIndex";
import { assignJerseyOnJoin } from "./jersey";
import { cpuQbPlan } from "./qbPlan";
import { cpuVeteranView } from "./scouting";
import { contractApy, stampApy } from "./contractApy";
import { pushLog } from "./news";

/**
 * Trades.
 *
 * There was no trade system at all — `grep -ri trade` across the whole codebase
 * returned a single comment. `DraftPick.originalTeamId` existed and was never
 * used for anything.
 *
 * Two design commitments here:
 *
 *  1. **Valuation is asymmetric.** Both clubs price the deal in their OWN
 *     currency, using the same `evaluate()` the draft and free agency use. A
 *     trade happens precisely when two front offices disagree about what
 *     something is worth — a rebuilding analytics desk selling a 30-year-old
 *     back to a win-now ground-game team is not either side being fooled. A
 *     single league-wide value chart would mean no trade is ever mutually
 *     beneficial, and nothing would ever move.
 *
 *  2. **Trading a contract costs the sender.** The remaining signing-bonus
 *     proration accelerates onto the club that paid it, exactly as it does on a
 *     cut. Otherwise a bad contract is a free thing to give away and the cap
 *     stops being a constraint the moment the trade screen opens.
 */

// ---------------------------------------------------------------------------
// Pick inventory
// ---------------------------------------------------------------------------

const ROUNDS = 7;

/** Make sure every club owns its own picks for the next few classes. */
export function ensurePickInventory(state: GameState): void {
  if (!state.pickOwners) state.pickOwners = [];
  const have = new Set(state.pickOwners.map((p) => `${p.season}:${p.round}:${p.originalTeamId}`));

  for (let i = 0; i < PICK_HORIZON; i++) {
    const season = state.season + i;
    for (let round = 1; round <= ROUNDS; round++) {
      for (const t of state.teams) {
        const key = `${season}:${round}:${t.id}`;
        if (have.has(key)) continue;
        state.pickOwners.push({ season, round, originalTeamId: t.id, teamId: t.id });
      }
    }
  }
}

/** Append newly awarded rows (compensatory slots) without duplicating keys. */
export function appendPickOwners(state: GameState, rows: PickOwnership[]): void {
  if (!state.pickOwners) state.pickOwners = [];
  const have = new Set(state.pickOwners.map((p) => `${p.season}:${p.round}:${p.originalTeamId}`));
  for (const row of rows) {
    const key = `${row.season}:${row.round}:${row.originalTeamId}`;
    if (have.has(key)) continue;
    state.pickOwners.push(row);
    have.add(key);
  }
}

/** Drop rows for classes that have already been drafted. */
export function prunePickInventory(state: GameState, throughSeason: number): void {
  if (!state.pickOwners) return;
  state.pickOwners = state.pickOwners.filter((p) => p.season > throughSeason);
  // finalizeOffseason calls this after convertUndrafted and before the
  // 53-man reconcile — the real cutdown, and the only hook this file owns
  // on that spine. Child stream, not the parent: finalize holds its own
  // Rng copy and would overwrite a write-back of state.rngState.
  if (state.phase === "offseason-final") {
    const cutRng = new Rng((state.rngState ^ Math.imul(state.season, 0x9e3779b9) ^ 0x0c47d001) >>> 0);
    runCutdownTrades(state, cutRng);
  }
}

/**
 * The concrete board slot for a year+round row, when that class is on the
 * clock. Clock trades already reason in these slots (`liveAsset` in draft.ts);
 * mid-draft /trades inventory has to as well, or a spent pick stays listed as
 * a generic "2026 R1".
 */
export function liveDraftSlot(
  state: GameState,
  pick: { season: number; round: number; originalTeamId: number }
): DraftPick | undefined {
  const d = state.draft;
  if (!d || d.season !== pick.season) return undefined;
  return d.picks.find(
    (pk) => pk.round === pick.round && pk.originalTeamId === pick.originalTeamId
  );
}

/** A year+round aggregate that includes a used slot is a dead asset. */
export function isSpentPick(
  state: GameState,
  pick: { season: number; round: number; originalTeamId: number }
): boolean {
  // Prior-class rows are spent even when no draft is on the clock — otherwise
  // leftover pickOwners from a missed prune stay listed as live inventory.
  if (pick.season < state.season) return true;
  const d = state.draft;
  if (!d || d.season !== pick.season) return false;
  if (d.complete) return true;
  const slot = liveDraftSlot(state, pick);
  return slot != null && slot.playerId !== null;
}

/**
 * Once the deadline week is over, in-season calls are off the table.
 * They are not listed, not acceptable, and not left as a Reject chore
 * through the rest of the regular season and the playoffs.
 * Offseason still drops a prior deadline leftover (week <= deadline)
 * so it cannot reopen in the new league year.
 */
export function pruneStaleTradeInbox(state: GameState): void {
  if (!state.tradeOffers?.length) return;
  dropSpentInboxOffers(state);
  state.tradeOffers = state.tradeOffers.filter(o => currentInboxOffer(state, o));
}

export function picksOwnedBy(state: GameState, teamId: number, season?: number): PickOwnership[] {
  return (state.pickOwners ?? [])
    .filter((p) => p.teamId === teamId && (season === undefined || p.season === season))
    .filter((p) => !isSpentPick(state, p))
    .sort((a, b) => a.season - b.season || a.round - b.round || a.originalTeamId - b.originalTeamId);
}

function findPick(state: GameState, a: Extract<TradeAsset, { kind: "pick" }>): PickOwnership | undefined {
  return (state.pickOwners ?? []).find(
    (p) => p.season === a.season && p.round === a.round && p.originalTeamId === a.originalTeamId
  );
}

// ---------------------------------------------------------------------------
// Valuation
// ---------------------------------------------------------------------------

/**
 * Last year's final order. It does not move until `state.season` does, and
 * the same save object lives all year. Rebuilding it on every pick turned a
 * phone call into a sort of every game. Keyed by the save and the season.
 */
const pickSlotCache = new WeakMap<GameState, { season: number; order: number[] }>();

function pickSlots(state: GameState): readonly number[] {
  const season = state.season;
  const hit = pickSlotCache.get(state);
  if (hit && hit.season === season) return hit.order;
  const order = draftOrder(state, season - 1);
  pickSlotCache.set(state, { season, order });
  return order;
}

/**
 * What a pick is worth, in the same units `evaluate()` returns for players.
 *
 * Round is most of it, but WHOSE pick matters: a bad team's second is worth
 * more than a good team's second, which is the whole reason a rebuild trades
 * for other clubs' futures rather than its own.
 */
export function pickValue(
  state: GameState, teamId: number, pick: PickOwnership, slotIndex?: number
): number {
  const fo = frontOffice(state, teamId);

  // Round value, steeply convex — the top of a draft is not four seconds.
  //
  // Calibrated against what `evaluate()` returns for PLAYERS, since the two get
  // added together in a package. The scale is "ability above replacement times
  // positional value", so a first is priced around a good young starter (an 85
  // quarterback prices at ~92, a 78 receiver at ~28) and a seventh is priced at
  // roughly nothing, which is what a seventh is.
  const ROUND_BASE = [0, 90, 40, 22, 13, 8, 5, 3];
  let value = ROUND_BASE[pick.round] ?? 3;

  // Where in the round it falls. During the draft itself the slot is KNOWN —
  // callers on the clock pass it — otherwise it is estimated from the original
  // club's last finish. `draftOrder` is worst-first, so a low index is early.
  const order = pickSlots(state);
  const slot = slotIndex ?? order.indexOf(pick.originalTeamId);
  if (slot >= 0) {
    // +25% at the very top of a round, -25% at the bottom.
    value *= 1.25 - (slot / Math.max(1, order.length - 1)) * 0.5;
  }

  // How steeply this club's own board falls away.
  //
  // This is what makes a pick-for-pick trade possible at all, and it was
  // missing. Every club used to price picks on the same curve scaled by one
  // flat appetite multiplier — and a scalar cancels out of both sides of a
  // swap, so the proposer's "am I better off" test and the receiver's "do I
  // like this" test were exactly contradictory. Working it through: the
  // receiver needed the bundle to be worth more than 1.13x the target and the
  // proposer needed it to be worth less than 1.10x, so no bundle could ever
  // satisfy both and the league struck zero pick swaps.
  //
  // The real disagreement is not about picks in general, it is about EARLY
  // picks against LATE ones. A club with its window open wants the one player
  // and will send three Day 3 picks to get him; a club two years out wants the
  // three swings. That is the trade. `docs/nfl-reference.md` §1.4: rounds 5-7
  // are 55% of every pick that changes hands.
  //
  // Mean-preserving at `winNow = 0.5`, so a league of neutral clubs prices
  // picks exactly as before.
  const earliness = (8 - pick.round) / 7;
  const topHeavy = 0.8 + fo.winNow * 0.4;
  value *= Math.pow(topHeavy, earliness * 3);

  // A pick two years out is a promise, not a player — and how much of a promise
  // depends on whether you expect to be good when it lands.
  const yearsOut = Math.max(0, pick.season - state.season);
  value *= Math.pow(0.72 + (1 - fo.winNow) * 0.18, yearsOut);

  // Rebuilders and draft hoarders pay over the odds for picks; win-now clubs
  // treat them as loose change.
  const appetite = 0.72 + (1 - fo.winNow) * 0.5 + fo.bpaBias * 0.22;
  return value * appetite;
}

/**
 * What a player is worth to this club, net of what his contract costs.
 *
 * `evaluate()` already reads ability through the club's philosophy and its
 * point in the cycle. The contract term is what stops a 30-year-old on a
 * maximum deal from being an asset.
 */
/**
 * His annual cost to a club that trades for him: base salary, no bonus. An
 * annual rate, compared against an annual asking price; the weeks left this
 * season are `arrivingCapHit`.
 */
export function acquiredCapHit(c: Player["contract"]): number {
  return c && c.yearsRemaining > 0 ? c.baseSalary[0] ?? 0 : 0;
}

/**
 * Value points per share of the cap a trade pulls forward. Twice the 340 the
 * contract surplus uses: room spent on a man who is gone buys nothing, where
 * an overpaid man still plays. At 340 CPU clubs moved about 230 bonus deals
 * in four seasons and pulled $160M forward doing it.
 */
export const ACCEL_PRICE = 680;

export function playerTradeValue(
  state: GameState, teamId: number, p: Player, posture: Posture
): number {
  const raw = evaluate(state, teamId, p, posture, POSITION_VALUE[p.pos]);

  // Price the deal: paying under market is an asset, over market is a burden.
  // A club acquiring him pays base salary only; the bonus stays with the
  // sender (docs/nfl-reference.md, "Trade cap accounting").
  const deal = transactionContract(state, p);
  const market = askingPrice(state, p);
  const hit = p.teamId === teamId ? annualCapHit(deal) : acquiredCapHit(deal);
  const surplus = (market - hit) / Math.max(1, teamCap(state, teamId).cap);
  const contractAdj = clamp(surplus * 340, -70, 45);

  // Moving him puts every later year of his bonus on this year's books
  // (`moveAsset`). That room is a cost to the club that holds him, priced on
  // the same scale as the contract surplus, so the return has to pay for it.
  // Without it the proration above reads as a burden a trade would shed, and
  // a club signs a free agent and ships him for seventh-round picks in the
  // same window. The acquiring club does not carry the bonus, so its number
  // does not move.
  const accel = p.teamId === teamId ? acceleratedBonus(deal) : 0;
  const accelAdj = clamp(accel / Math.max(1, teamCap(state, teamId).cap) * ACCEL_PRICE, 0, 140);

  // Somebody who cannot stay on the field is worth less than his rating.
  const health = p.injuryWeeks > 0 ? 1 - clamp(p.injuryWeeks / 30, 0, 0.55) : 1;
  const durable = 0.85 + (p.durability / 100) * 0.3;

  const value = Math.max(0, (raw + contractAdj) * health * durable) + accelAdj;
  if (teamId === state.userTeamId || (state.economyVersion !== 2 &&
      (!state.settings?.difficulty || p.teamId !== state.userTeamId))) return value;

  // Every buyer prices the job it can offer. A cheap
  // backup cannot earn a starting QB premium or unlimited upside credit.
  const grade = cpuVeteranView(state, teamId, p).ovr;
  const years = Math.max(1, deal?.yearsRemaining ?? 1);
  const cost = (deal?.baseSalary.slice(0, years).reduce((n, x) => n + x, 0) ?? 0) / years;
  const age = Math.max(0, p.age - (p.pos === "QB" ? 31 : 28));
  const remainingValue = value / (1 + age * 0.18 + Math.max(0, cost / Math.max(market, 1) - 1));
  // Design values in the same units as the pick chart. The ceiling opens
  // up gradually as a depth player approaches starter quality.
  const depthPrice = (2 + Math.max(0, grade - 62) * 0.65 + Math.max(0, grade - 70) ** 2 * 0.65)
    * (p.age <= 24 ? 1.25 : p.age >= 30 ? 0.65 : 1);
  if (p.teamId === teamId) {
    // A rebuilding seller can dislike the remaining years and still solicit
    // bids from contenders. Price the salary that actually follows the player.
    const transfer = (market - acquiredCapHit(deal)) / Math.max(1, teamCap(state, teamId).cap);
    const bid = ((grade - REPLACEMENT_OVR) * POSITION_VALUE[p.pos] + clamp(transfer * 340, -70, 45))
      * health * durable / (1 + age * 0.18);
    const depth = state.teams[teamId].depthChart[p.pos]?.indexOf(p.id) ?? -1;
    const spare = depth < 0 || depth >= STARTERS[p.pos];
    const ask = Math.max(value - accelAdj, bid * 0.8);
    return Math.min(ask, depthPrice * health) * (spare ? 0.78 : 1) + accelAdj;
  }
  // Until another game changes demand, rivals know what this club just
  // paid. A quick resale remains possible, at the observed clearing price.
  const last = p.lastTrade;
  const recent = last && last.season === state.season && last.teamId === p.teamId &&
    last.week === marketWeek(state) ? last.price : Infinity;
  return Math.min(remainingValue, depthPrice * health, recent);
}

/** Bonus a trade would charge now that staying put would charge in later years. */
export function acceleratedBonus(c: Player["contract"]): number {
  if (!c) return 0;
  return Math.round(remainingBonusProration(c) - bonusCharge(c));
}

export function assetValue(
  state: GameState, teamId: number, a: TradeAsset, posture: Posture
): number {
  if (a.kind === "player") {
    const p = playerById(state, a.playerId);
    return p ? playerTradeValue(state, teamId, p, posture) : 0;
  }
  const pick = findPick(state, a);
  return pick ? pickValue(state, teamId, pick) : 0;
}

export function packageValue(
  state: GameState, teamId: number, assets: TradeAsset[], posture: Posture
): number {
  let total = 0;
  for (const a of assets) total += assetValue(state, teamId, a, posture);
  // Two good players are not quite worth one great one — you can only start so
  // many. Mild concavity keeps quantity from beating quality.
  //
  // Counted over PLAYERS only. Applying it to picks was quietly fatal to
  // pick-for-pick trading: a three-for-one swap took a 9% haircut on the side
  // sending three, which meant the receiving club needed the bundle to be worth
  // over 1.13x the target while the proposing club needed it to be worth under
  // 1.10x. No bundle satisfies both, so the league struck none. The rationale
  // does not apply to picks anyway — a club cannot start a draft pick, and
  // stockpiling them is the recognised rebuilding strategy rather than a
  // mistake the model should price against.
  const players = assets.filter((a) => a.kind === "player").length;
  return players > 1 ? total * (1 - Math.min(0.14, (players - 1) * 0.045)) : total;
}

// ---------------------------------------------------------------------------
// Legality
// ---------------------------------------------------------------------------

export interface TradeCheck {
  ok: boolean;
  reason?: string;
}

export function tradeWindowOpen(state: GameState): boolean {
  if (state.phase === "regular") return state.week <= TRADE_DEADLINE_WEEK;
  if (state.phase === "preseason") return true;
  return state.phase.startsWith("offseason");
}

/** Calls the desk, hub, and briefing may list. Closed-window leftovers are not among them. */
export function incomingOffersOnTheTable(state: GameState): TradeOffer[] {
  const offers = state.tradeOffers ?? [];
  return offers.filter(o => currentInboxOffer(state, o) && !offerNamesUnavailableAsset(state, o));
}

// Only a CPU buyer paying solely in picks may waive a surplus reserve.
// The same plan is checked without side effects, then committed after both
// clubs pass. Never spend guarantees, break a position floor or cut a starter.
function tradeRelease(state: GameState, offer: TradeOffer): Player | undefined {
  const id = offer.fromTeamId;
  if (state.economyVersion !== 2 || id === state.userTeamId || offer.toTeamId === state.userTeamId ||
      offer.get.filter(a => a.kind === "player").length !== 1 || offer.give.some(a => a.kind === "player") ||
      rosterCount(state, id) !== rosterLimit(state.phase)) return;
  const target = playerById(state, offer.get.find(a => a.kind === "player")!.playerId);
  if (!target || !isActiveRoster(target)) return;
  return teamRoster(state, id).filter(p => {
    if (!p.contract || !isActiveRoster(p) || p.injuryWeeks || deadMoney(p.contract) > 0 ||
        (p.lastTrade?.season === state.season && p.lastTrade.week === marketWeek(state)) ||
        p.pos === "QB" || p.pos === "K" || p.pos === "P" || p.ovr >= target.ovr ||
        (p.draftedRound && state.season - (p.draftClassSeason ?? 0) <= 1)) return false;
    const rank = state.teams[id].depthChart[p.pos]?.indexOf(p.id) ?? -1;
    return (rank < 0 || rank >= STARTERS[p.pos]) && positionCount(state, id, p.pos) > POSITION_MIN[p.pos];
  }).sort((a,b) => a.ovr - b.ovr || a.id - b.id)[0];
}

/**
 * Can this deal actually be executed.
 *
 * Checked here rather than in the UI, for the same reason `signPlayer` is: no
 * screen may be able to produce an illegal roster or an over-cap club.
 */
export function checkTrade(state: GameState, offer: TradeOffer): TradeCheck {
  if (!tradeWindowOpen(state)) {
    return { ok: false, reason: "The trade window is closed." };
  }
  if (!Number.isInteger(offer.fromTeamId) || !Number.isInteger(offer.toTeamId) ||
      offer.fromTeamId === offer.toTeamId || !state.teams[offer.fromTeamId] || !state.teams[offer.toTeamId]) {
    return { ok: false, reason: "Choose two different clubs." };
  }
  if (!Array.isArray(offer.give) || !Array.isArray(offer.get)) return { ok: false, reason: "Invalid trade package." };
  const seen = new Set<string>();
  for (const a of [...offer.give, ...offer.get]) {
    if (!a || (a.kind !== "player" && a.kind !== "pick")) return { ok: false, reason: "Invalid trade asset." };
    const key = a.kind === "player" ? "p" + a.playerId : [a.season, a.round, a.originalTeamId].join("/");
    if (seen.has(key)) return { ok: false, reason: "A player or pick can only be traded once per deal." };
    seen.add(key);
  }
  if (offer.give.length === 0 && offer.get.length === 0) {
    return { ok: false, reason: "Nothing is being traded." };
  }

  for (const [teamId, assets] of [
    [offer.fromTeamId, offer.give],
    [offer.toTeamId, offer.get],
  ] as [number, TradeAsset[]][]) {
    for (const a of assets) {
      if (a.kind === "player") {
        const p = playerById(state, a.playerId);
        if (!p) return { ok: false, reason: "A player in this deal no longer exists." };
        if (!p.contract) return { ok: false, reason: "A player in this deal has no contract." };
        if (p.teamId !== teamId) {
          return { ok: false, reason: `${p.lastName} is not on that roster.` };
        }
        if (state.economyVersion === 2 && p.status === "ps") {
          return {ok:false, reason:p.lastName + " is on the practice squad."};
        }
        const lock = p.contract?.extensionWindow;
        if (lock && lock.season === state.season && !commissioner(state) &&
            (lock.offseason ? state.phase.startsWith("offseason") :
              !state.phase.startsWith("offseason") && state.week <= lock.week)) {
          return { ok: false, reason: p.lastName + " just extended. Trade eligible " +
            (lock.offseason ? "when the new season opens." : "after the next game week.") };
        }
        if (state.phase === "offseason-tag" && !transactionContract(state,p)) {
          return { ok: false, reason: p.lastName + " has no contract for the coming league year." };
        }
        if (p.retired || p.prospect) {
          return { ok: false, reason: `${p.lastName} cannot be traded.` };
        }
      } else {
        const pick = findPick(state, a);
        if (!pick) return { ok: false, reason: "That pick does not exist." };
        if (pick.teamId !== teamId) return { ok: false, reason: "That pick belongs to someone else." };
        if (pick.season < state.season || isSpentPick(state, pick)) {
          return { ok: false, reason: "That pick has already been used." };
        }
      }
    }
  }

  // Roster and cap, both directions.
  for (const [teamId, out, incoming] of [
    [offer.fromTeamId, offer.give, offer.get],
    [offer.toTeamId, offer.get, offer.give],
  ] as [number, TradeAsset[], TradeAsset[]][]) {
    const leaving = out.filter((a) => {
      if (a.kind !== "player") return false;
      const p = playerById(state, a.playerId);
      return !!p && isActiveRoster(p);
    }).length;
    const arriving = incoming.filter((a) => {
      if (a.kind !== "player") return false;
      const p = playerById(state, a.playerId);
      return !!p && isActiveRoster(p);
    }).length;
    const after = rosterCount(state, teamId) - leaving + arriving;
    // Legacy offseasons predate the 90-man camp. New saves enforce the
    // active limit on the transaction itself, before final reconciliation.
    const excess = state.economyVersion === 2 ? after > rosterLimit(state.phase)
      : after > ROSTER_LIMIT && !state.phase.startsWith("offseason");
    if (excess && (teamId !== offer.fromTeamId || !tradeRelease(state, offer))) {
      return { ok: false, reason: `${state.teams[teamId].abbr} would be at ${after} players.` };
    }

    // Position minimums have to survive the trade during the season, when
    // there is no cutdown coming to fix them.
    if (state.phase === "regular" || state.phase === "playoffs") {
      const delta = new Map<Position, number>();
      for (const a of out) {
        if (a.kind !== "player") continue;
        const p = playerById(state, a.playerId)!;
        if (!isActiveRoster(p)) continue;
        delta.set(p.pos, (delta.get(p.pos) ?? 0) - 1);
      }
      for (const a of incoming) {
        if (a.kind !== "player") continue;
        const p = playerById(state, a.playerId)!;
        if (!isActiveRoster(p)) continue;
        delta.set(p.pos, (delta.get(p.pos) ?? 0) + 1);
      }
      for (const [pos, d] of delta) {
        if (positionCount(state, teamId, pos) + d < POSITION_MIN[pos]) {
          return { ok: false, reason: `${state.teams[teamId].abbr} would be short at ${pos}.` };
        }
      }
    }

    // Cap, priced as `moveAsset` posts it: the sender's uncharged bonus
    // accelerates (CBA Art. 13 §6(b)(ii)) and the base it already paid stays
    // on its books; the receiver takes on base for the weeks left. Guaranteed
    // base travels with the contract, so it is not the sender's.
    let change = 0;
    for (const a of out) {
      if (a.kind !== "player") continue;
      const p = playerById(state, a.playerId)!;
      const c = transactionContract(state,p);
      change += departureBonus(state,c).now + departingPaidOut(state, c) - capHit(c);
    }
    for (const a of incoming) {
      if (a.kind !== "player") continue;
      const p = playerById(state, a.playerId)!;
      change += arrivingCapHit(state, transactionContract(state,p));
    }
    const cap = state.phase === "offseason-tag" ? tagWindowCap(state,teamId) : teamCap(state,teamId);
    if (state.economyVersion === 2 && ["offseason-tag","offseason-fa","offseason-draft"].includes(state.phase)) {
      const reserve = tradeRookieHold(state,teamId,out,incoming);
      const room = cap.space - pendingOffers(state,teamId);
      if (room - change - reserve.after < Math.min(0,room - reserve.before))
        return {ok:false,reason:`${state.teams[teamId].abbr} needs ${formatMoney(reserve.after)} for its remaining draft picks.`};
    }
    if (cap.space - change < 0) {
      return { ok: false, reason: `${state.teams[teamId].abbr} cannot fit the contracts.` };
    }
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

function moveAsset(state: GameState, a: TradeAsset, toTeamId: number): void {
  if (a.kind === "pick") {
    const pick = findPick(state, a);
    if (pick) pick.teamId = toTeamId;
    return;
  }

  const p = playerById(state, a.playerId);
  if (!p || p.teamId === null || !p.contract) return;

  // The club that paid the signing bonus keeps what is left of it, and the
  // weeks of base it already paid.
  const from = p.teamId;
  const proration = Math.round(remainingBonusProration(transactionContract(state,p)));
  if (state.phase === "offseason-tag") {
    // FA opening wipes the closing year's dead cap, then posts the pending
    // ledger once. The outgoing club keeps only uncharged bonus dollars.
    if (proration > 0) postCharge(state,from,"rollover",proration,p.id,"trade");
  } else {
    recordDeparture(state,from,p.contract);
    const split = departureBonus(state,p.contract);
    settlePaidWeeks(state, p, from);
    postCharge(state,from,"dead",split.now,p.id,"trade");
    postCharge(state,from,"rollover",split.deferred,p.id,"trade");
  }

  // The receiving club inherits base salary and whatever of it is guaranteed
  // (docs/nfl-reference.md, "Trade cap accounting"); the bonus stays behind.
  p.contract = { ...stampApy(p.contract), signingBonus: 0, bonusProrationYears: 0, conversions: undefined };
  p.teamId = toTeamId;
  rosterMoved(state);
  assignJerseyOnJoin(state, p);
}

/** Re-point every unexercised slot at its current owner after a mid-draft swap. */
function syncLiveDraftOwners(state: GameState): void {
  const d = state.draft;
  if (!d || d.complete) return;
  const owners = new Map<string, number>();
  for (const row of state.pickOwners ?? []) {
    if (row.season === d.season) owners.set(`${row.round}:${row.originalTeamId}`, row.teamId);
  }
  for (let i = d.onClock; i < d.picks.length; i++) {
    const pk = d.picks[i];
    if (pk.playerId !== null) continue;
    pk.teamId = owners.get(`${pk.round}:${pk.originalTeamId}`) ?? pk.originalTeamId;
  }
}

/**
 * The underlying object behind an asset, so a screen can render a player the
 * same way every other table on the site does rather than as a flat string.
 */
export function resolveAsset(
  state: GameState, a: TradeAsset
): { kind: "player"; player: Player } | { kind: "pick"; pick: PickOwnership } | null {
  if (a.kind === "player") {
    const player = playerById(state, a.playerId);
    return player ? { kind: "player", player } : null;
  }
  const pick = findPick(state, a);
  return pick ? { kind: "pick", pick } : null;
}

export function describeAsset(state: GameState, a: TradeAsset): string {
  if (a.kind === "player") {
    const p = playerById(state, a.playerId);
    return p ? `${p.firstName} ${p.lastName} (${p.pos}, ${p.ovr})` : "a player";
  }
  const owner = state.teams[a.originalTeamId];
  const origin = owner ? ` (${owner.abbr})` : "";
  const pick = findPick(state, a);
  if (!pick || isSpentPick(state, a)) {
    return `${a.season} R${a.round}${origin} (used)`;
  }
  const slot = liveDraftSlot(state, pick);
  if (slot && slot.playerId === null) return `${pick.season} #${slot.pick}${origin}`;
  return `${pick.season} R${pick.round}${origin}`;
}

function marketWeek(state: GameState): number {
  return state.phase.startsWith("offseason") ? 0 : state.week;
}

// Price both directions before moving anyone. Deduct change and split the
// remaining consideration across players so a bundle cannot be resold at
// its full price once per player.
function recordTradePrices(state: GameState, offer: TradeOffer): void {
  const quotes = new Map<Player, NonNullable<Player["lastTrade"]>>();
  for (const [id, paid, received] of [
    [offer.fromTeamId, offer.give, offer.get],
    [offer.toTeamId, offer.get, offer.give],
  ] as const) {
    const players = received.filter(a => a.kind === "player");
    if (!players.length) continue;
    const { posture } = teamOutlook(state, id);
    const net = Math.max(0, packageValue(state, id, paid, posture) -
      packageValue(state, id, received.filter(a => a.kind === "pick"), posture));
    const weights = players.map(a => assetValue(state, id, a, posture));
    const total = weights.reduce((a,b) => a + b, 0);
    players.forEach((a,i) => quotes.set(playerById(state, a.playerId)!, {
      season: state.season, week: marketWeek(state), teamId: id, cutdown: state.phase === "offseason-final",
      price: total > 0 ? net * weights[i] / total : net / players.length,
    }));
  }
  for (const [p, quote] of quotes) p.lastTrade = quote;
}

export function executeTrade(state: GameState, offer: TradeOffer): TradeCheck {
  const check = checkTrade(state, offer);
  if (!check.ok) return check;

  const release = tradeRelease(state, offer);
  if (release && !cutPlayer(state, release.id).ok) return { ok: false, reason: "Unable to clear a roster spot." };
  if (state.economyVersion === 2) recordTradePrices(state, offer);
  for (const a of offer.give) moveAsset(state, a, offer.toTeamId);
  for (const a of offer.get) moveAsset(state, a, offer.fromTeamId);
  syncLiveDraftOwners(state);
  dropSpentInboxOffers(state);
  state.nextTradeId = Math.max(state.nextTradeId ?? 1, offer.id + 1);

  const from = state.teams[offer.fromTeamId];
  const to = state.teams[offer.toTeamId];
  pushLog(state, {
    season: state.season,
    // `state.week` is still sitting on the last playoff week all offseason.
    week: state.phase.startsWith("offseason") ? 0 : state.week,
    kind: "transaction",
    text:
      `Trade: ${to.abbr} receive ${offer.give.map((a) => describeAsset(state, a)).join(", ") || "nothing"} ` +
      `from ${from.abbr} for ${offer.get.map((a) => describeAsset(state, a)).join(", ") || "nothing"}`,
  });
  // Mechanical volume. The Trade: row stays for the GM history page;
  // drift reads this counter, not the log (Wave 3.7 Packet 2).
  if (!state.seasonCounters) state.seasonCounters = {};
  state.seasonCounters.tradesExecuted = (state.seasonCounters.tradesExecuted ?? 0) + 1;

  return { ok: true };
}

/** Close the league-year mechanical counters. Called at rollover after cutdown. */
export function rolloverTradeCounter(state: GameState): void {
  if (!state.seasonCounters) state.seasonCounters = {};
  const c = state.seasonCounters;
  c.tradesExecutedLast = c.tradesExecuted ?? 0;
  c.tradesExecuted = 0;
  c.hcFiresLast = c.hcFires ?? 0;
  c.hcFires = 0;
  c.hcExpiriesLast = c.hcExpiries ?? 0;
  c.hcExpiries = 0;
  c.hcFireTenureWinsLast = c.hcFireTenureWins ?? 0;
  c.hcFireTenureWins = 0;
  c.hcFireTenureSeasonsLast = c.hcFireTenureSeasons ?? 0;
  c.hcFireTenureSeasons = 0;
  c.hcFiredLastSeasonWinsLast = c.hcFiredLastSeasonWins ?? 0;
  c.hcFiredLastSeasonWins = 0;
  c.hcOneAndDoneLast = c.hcOneAndDone ?? 0;
  c.hcOneAndDone = 0;
  c.holdoutsLast = c.holdouts ?? 0;
  c.holdouts = 0;
  c.tradeRequestsLast = c.tradeRequests ?? 0;
  c.tradeRequests = 0;
  c.holdoutGamesMissedLast = c.holdoutGamesMissed ?? 0;
  c.holdoutGamesMissed = 0;
}

// ---------------------------------------------------------------------------
// The CPU side
// ---------------------------------------------------------------------------

export interface OfferVerdict {
  accept: boolean;
  margin: number;
  /** What the receiving club thinks it is getting and giving up. */
  incoming: number;
  outgoing: number;
  /**
   * Whether the deal is legal at all. Separate from `accept` on purpose: a club
   * can love an offer that happens to bust a roster limit, and telling the user
   * "they decline" when the real problem is a 54th man is a lie.
   */
  legal: boolean;
  illegalReason?: string;
}

/** Does the receiving club like this enough to say yes. */
export function evaluateOffer(state: GameState, offer: TradeOffer): OfferVerdict {
  const legality = checkTrade(state, offer);
  if (!legality.ok) return { accept: false, legal: false, illegalReason: legality.reason, incoming: 0, outgoing: 0, margin: 0 };
  const { posture } = teamOutlook(state, offer.toTeamId);
  const incoming = packageValue(state, offer.toTeamId, offer.give, posture);
  const outgoing = packageValue(state, offer.toTeamId, offer.get, posture);
  const userProposal = offer.fromTeamId === state.userTeamId;
  if (userProposal && commissioner(state)) {
    return { accept: legality.ok, margin: incoming - outgoing, incoming, outgoing, legal: legality.ok, illegalReason: legality.reason };
  }
  if (outgoing <= 0 && incoming <= 0 || takesPaidQbBehindStarter(state, offer.toTeamId, offer.give)) {
    return { accept: false, margin: 0, incoming, outgoing, legal: legality.ok, illegalReason: legality.reason };
  }

  // Clubs want to win a trade, not break even. The margin is small on purpose:
  // the PROPOSER also has to come out ahead in its own currency, so both tests
  // together already need the two front offices to disagree by a real amount.
  // At 1.08 the window was so narrow that a whole league managed one trade a
  // year.
  const margin = incoming - outgoing * (userProposal ? factor(state, "trade") : 1.03);
  return {
    accept: margin > 0 && legality.ok,
    margin,
    incoming,
    outgoing,
    legal: legality.ok,
    illegalReason: legality.reason,
  };
}

/**
 * A CPU club does not trade for a quarterback on more than backup money
 * when he would not start, or would start only by releasing a paid one
 * (`cpuQbPlan`). The user's club decides for itself.
 */
function wantsQbAtPrice(state: GameState, teamId: number, p: Player): boolean {
  if (p.pos !== "QB" || teamId === state.userTeamId) return true;
  const plan = cpuQbPlan(state, teamId, p, cpuVeteranView(state, teamId, p).ovr);
  return !plan.moveOn && contractApy(p.contract) <= plan.ceiling;
}

function takesPaidQbBehindStarter(state: GameState, teamId: number, assets: TradeAsset[]): boolean {
  for (const a of assets) {
    if (a.kind !== "player") continue;
    const p = playerById(state, a.playerId);
    if (p && !wantsQbAtPrice(state, teamId, p)) return true;
  }
  return false;
}

function tradeableFrom(state: GameState, teamId: number, posture: Posture): Player[] {
  const roster = teamRoster(state, teamId);
  const surplus = (p: Player) => positionCount(state, teamId, p.pos) > POSITION_MIN[p.pos];
  return roster.filter((p) => {
    if (state.economyVersion === 2 && !isActiveRoster(p)) return false;
    if (!p.contract || !surplus(p)) return false;
    if (state.economyVersion === 2 && teamId !== state.userTeamId &&
        (p.injuryWeeks || (p.lastTrade?.season === state.season && p.lastTrade.week === marketWeek(state)) || (p.draftedRound && p.draftedRound <= 3 && p.yearsPro === 0))) return false;
    // A rebuild will sell anyone who will not be here for the next good team —
    // including its best player, which is the only way a blockbuster ever
    // happens. A contender moves spare parts and surplus at stacked positions.
    if (posture === "rebuild") return p.age >= 28 || p.ovr < 72;
    if (posture === "contend") {
      return p.ovr < 72 || positionCount(state, teamId, p.pos) > POSITION_TARGET[p.pos];
    }
    return p.ovr < 76 || (p.age >= 30 && p.ovr < 84);
  });
}

/**
 * How weak a club's weakest STARTER at a position is, in points below
 * replacement level. Zero when the man holding the job is adequate.
 */
function starterDeficit(state: GameState, teamId: number, pos: Position): number {
  const group = teamRoster(state, teamId)
    .filter((p) => p.pos === pos)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, STARTERS[pos]);
  if (!group.length) return 20;
  const weakest = group[group.length - 1].ovr;
  return Math.max(0, REPLACEMENT_OVR + UPGRADE_APPETITE - weakest);
}

/**
 * How far above replacement a starter has to be before his club stops shopping
 * for his job. Six points, which is about the gap between a man who is merely
 * on the roster and one you would actually plan around.
 */
const UPGRADE_APPETITE = 6;

/** Positions a club would take help at, best-value first. */
const MAX_NEEDS = 5;

/**
 * Active bodies at or above replacement. Camp extras sit ~50 OVR and
 * fill `positionCount` without filling the 53; they must not hide a need.
 * Same line `evaluate()` uses.
 */
function qualityPositionCount(state: GameState, teamId: number, pos: Position): number {
  let n = 0;
  for (const p of teamPool(state, teamId)) {
    if (
      p.teamId === teamId &&
      p.pos === pos &&
      !p.retired &&
      !p.prospect &&
      isActiveRoster(p) &&
      p.ovr >= REPLACEMENT_OVR
    ) {
      n++;
    }
  }
  return n;
}

/** Camp extras only. A 53-man roster keeps the existing headcount. */
function needHeadcount(state: GameState, teamId: number, pos: Position): number {
  if (isCampPhase(state.phase) || rosterCount(state, teamId) > ROSTER_LIMIT) {
    return qualityPositionCount(state, teamId, pos);
  }
  return positionCount(state, teamId, pos);
}

/**
 * What a club is shopping for.
 *
 * Headcount under camp (or any roster over 53) is 53-man quality, not
 * every camp body. Street signings at ~50 OVR used to make
 * `positionCount` look full at every position once `fillCampRosters`
 * ran, so needs collapsed to starter-deficit only and CPU clubs stopped
 * shopping. In-season 53-man path is unchanged.
 *
 * A need is still either shape: a quality shortage against
 * `POSITION_TARGET`, or a starting job held by somebody the club would
 * replace. Capped at the five most valuable.
 */
export function needsOf(state: GameState, teamId: number): Position[] {
  return (Object.keys(POSITION_TARGET) as Position[])
    .map((pos) => ({
      pos,
      short: needHeadcount(state, teamId, pos) < POSITION_TARGET[pos],
      deficit: starterDeficit(state, teamId, pos),
    }))
    .filter((x) => x.short || x.deficit > 0)
    // Worst starting job first, weighted by how much the position matters.
    .sort((a, b) => (b.deficit + 1) * POSITION_VALUE[b.pos] - (a.deficit + 1) * POSITION_VALUE[a.pos])
    .slice(0, MAX_NEEDS)
    .map((x) => x.pos);
}

function rationaleFor(posture: Posture, wantsPlayer: boolean): string {
  if (posture === "rebuild") {
    return wantsPlayer
      ? "We like the age profile and we have the room to be patient with him."
      : "We are building through the draft. Picks are worth more to us than this contract.";
  }
  if (posture === "contend") {
    return wantsPlayer
      ? "Our window is open. We would rather have the player than the pick."
      : "We can afford to move future capital for help right now.";
  }
  return "This fits how we want the roster to look next year.";
}

/**
 * Build an offer from `fromTeamId` for a player the club actually wants.
 *
 * Returns null when nothing sensible is available, which is most of the time —
 * trades should be uncommon enough to be news.
 */
export function proposeTrade(
  state: GameState,
  fromTeamId: number,
  toTeamId: number,
  rng: Rng,
  pool: "shop" | "inquiry" = "shop",
): TradeOffer | null {
  if (fromTeamId === toTeamId) return null;
  const { posture } = teamOutlook(state, fromTeamId);
  const { posture: theirs } = teamOutlook(state, toTeamId);

  const wants = new Set(needsOf(state, fromTeamId));
  // CPU-CPU deals only move players that club is already willing to shop.
  // A call to the user is different: nothing executes until they accept, and
  // the shop is often empty once free agency has stripped expiring deals.
  // Asking about a real body at a position of need is the phone call. The
  // buyer's own books (`myGain`) still have to like it.
  let targets = tradeableFrom(state, toTeamId, theirs)
    .filter((p) => wants.has(p.pos) && wantsQbAtPrice(state, fromTeamId, p));
  if (state.economyVersion === 2 && state.phase === "regular" && toTeamId !== state.userTeamId) {
    // A nominal shortage does not justify buying another healthy reserve.
    // Spend in season for a starting upgrade or an injury replacement.
    const roster = teamRoster(state, fromTeamId);
    targets = targets.filter(p => {
      const group = roster.filter(q => q.pos === p.pos && isActiveRoster(q) && !q.injuryWeeks);
      const grade = cpuVeteranView(state, fromTeamId, p).ovr;
      return grade >= REPLACEMENT_OVR && group.filter(q =>
        cpuVeteranView(state, fromTeamId, q).ovr + 4 >= grade).length < STARTERS[p.pos];
    });
  }
  if (targets.length === 0 && pool === "inquiry") {
    const asked = new Set<number>();
    for (const o of state.tradeOffers ?? []) {
      for (const a of o.get) if (a.kind === "player") asked.add(a.playerId);
    }
    // Top-five needs miss the bodies still under contract after the purge.
    // Any real hole is enough for a call the user can refuse.
    const holes = new Set(
      (Object.keys(POSITION_TARGET) as Position[]).filter(
        (pos) =>
          needHeadcount(state, fromTeamId, pos) < POSITION_TARGET[pos] ||
          starterDeficit(state, fromTeamId, pos) > 0,
      ),
    );
    targets = teamRoster(state, toTeamId).filter((p) => {
      if (!p.contract || p.retired || p.prospect || !isActiveRoster(p)) return false;
      if (asked.has(p.id) || !holes.has(p.pos)) return false;
      if (!wantsQbAtPrice(state, fromTeamId, p)) return false;
      return p.ovr >= REPLACEMENT_OVR;
    });
  }
  targets = targets
    .sort(
      (a, b) =>
        playerTradeValue(state, fromTeamId, b, posture) -
        playerTradeValue(state, fromTeamId, a, posture)
    )
    .slice(0, 5);
  if (targets.length === 0) return null;

  const target = rng.weighted(targets, (_, i) => Math.max(0.1, 1 - i * 0.22));
  if (state.economyVersion === 2 && toTeamId !== state.userTeamId) {
    // Shop the same package shapes as the inbox. A club with a spare
    // reserve can also offer clean draft capital and open a slot itself.
    const shapes: IncomingShape[] = ["one", "two", "mixed", "player"];
    const shape = rng.weighted(shapes, k => k === "mixed" ? 2 : k === "player" ? 0.4 : 1);
    const give = rollIncomingGive(state, fromTeamId, toTeamId, target, rng, shape);
    if (!give) return null;
    return {
      id: state.nextTradeId ?? 1, fromTeamId, toTeamId, give,
      get: [{ kind: "player", playerId: target.id }],
      season: state.season, week: state.week, rationale: rationaleFor(posture, true),
    };
  }
  // Build the package a shade above what the seller thinks he is worth: the
  // seller then still has to come out ahead on his own books, so aiming at
  // exactly his valuation produced a deal that was rejected almost every time.
  const price = playerTradeValue(state, toTeamId, target, theirs) * 1.18;

  // Assemble a package: picks first, then a spare body if picks fall short.
  // Retain the original seed proposal for inbox reshaping and legacy saves.
  const give: TradeAsset[] = [];
  let offered = 0;

  const myPicks = picksOwnedBy(state, fromTeamId)
    .map((pk) => ({ pk, v: pickValue(state, toTeamId, pk) }))
    .sort((a, b) => a.v - b.v); // cheapest first, so we don't overpay wildly

  for (const { pk, v } of myPicks) {
    if (offered >= price) break;
    if (give.length >= 3) break;
    give.push({ kind: "pick", season: pk.season, round: pk.round, originalTeamId: pk.originalTeamId });
    offered += v;
  }

  if (offered < price) {
    // The CHEAPEST body that closes the gap, not the best one available.
    // Sorting the other way made clubs throw an 87 tackle into a deal for a 67
    // quarterback because the tackle was the most valuable thing they were
    // willing to move.
    const spare = tradeableFrom(state, fromTeamId, posture)
      .filter((p) => p.id !== target.id)
      .map((p) => ({ p, v: playerTradeValue(state, toTeamId, p, theirs) }))
      .filter((x) => offered + x.v >= price * 0.85)
      .sort((a, b) => a.v - b.v)[0];
    if (spare && offered + spare.v <= price * 1.45) {
      give.push({ kind: "player", playerId: spare.p.id });
      offered += spare.v;
    }
  }

  if (give.length === 0 || offered < price * 0.85) return null;

  // A 53-man club taking a player and sending only picks goes to 54.
  const except = new Set<number>([
    target.id,
    ...give.filter((a): a is Extract<TradeAsset, { kind: "player" }> => a.kind === "player").map((a) => a.playerId),
  ]);
  if (
    rosterCount(state, fromTeamId) - give.filter((a) => {
      if (a.kind !== "player") return false;
      const p = playerById(state, a.playerId);
      return !!p && isActiveRoster(p);
    }).length + 1 > ROSTER_LIMIT
    && !state.phase.startsWith("offseason")
  ) {
    const chip = pickDepthChip(state, fromTeamId, rng, except);
    if (!chip) return null;
    give.push({ kind: "player", playerId: chip.id });
  }

  // And the proposing club has to want it too.
  //
  // Without this, `proposeTrade` only ever asked "is this enough for them to
  // say yes" and would happily assemble a package worth far more to itself than
  // what it was getting back. A trade needs BOTH sides to come out ahead in
  // their own currency — that is the whole reason asymmetric valuation exists.
  const myGain =
    packageValue(state, fromTeamId, [{ kind: "player", playerId: target.id }], posture) -
    packageValue(state, fromTeamId, give, posture);
  if (myGain <= 0) return null;

  const offer: TradeOffer = {
    id: state.nextTradeId ?? 1,
    fromTeamId,
    toTeamId,
    give,
    get: [{ kind: "player", playerId: target.id }],
    season: state.season,
    week: state.week,
    rationale: rationaleFor(posture, true),
  };
  return offer;
}

/**
 * Move up or down the board — picks for picks, no player involved.
 *
 * This is the largest single category of real NFL trade and the model did not
 * have it at all. `docs/nfl-reference.md` §1.4: across 2018-2025, 36.6% of
 * trades were pick-for-pick, 32.1% player-for-pick, 27.6% mixed bundles, and
 * only 3.5% player-for-player. `proposeTrade` builds the 32% case and nothing
 * else, which is most of why the league struck 1.4 deals a year against a real
 * 90.
 *
 * Nothing new is needed to price it. `pickValue` is already club-specific — a
 * rebuilder pays up to 1.44x for a pick and a win-now club as little as 0.72x
 * — so two clubs at opposite ends of that range clear a swap the same way they
 * clear a player deal, by disagreeing.
 *
 * The target is drawn weighted toward cheap picks because that is what
 * actually moves: rounds 5-7 are 55% of every pick that changes hands and
 * round 1 is 8% (§1.4). Picking uniformly would trade far too many firsts.
 */
function proposePickSwap(
  state: GameState, fromTeamId: number, toTeamId: number, rng: Rng, draftWeekend = false
): TradeOffer | null {
  const { posture } = teamOutlook(state, fromTeamId);
  const { posture: theirs } = teamOutlook(state, toTeamId);

  const theirPicks = picksOwnedBy(state, toTeamId);
  if (!theirPicks.length) return null;

  // Buy what THEY rate less than we do.
  //
  // Target selection used to weight by round alone, which ignored the only
  // thing that makes a swap possible: whether these two clubs disagree about
  // this particular pick. Measured over 3,000 attempts, 84% died on the
  // proposer's own value test — the builder was shopping for picks its
  // counterparty happened to love.
  //
  // The round term stays because it keeps the mix close to reality (rounds 5-7
  // are 55% of picks that change hands, `docs/nfl-reference.md` §1.4). The gap
  // term is what finds a deal that can actually clear. Weighting by
  // disagreement ALONE produces a round mix within a couple of points of the
  // real one — the distribution genuinely falls out of the mechanism — but at
  // lower volume, so both terms are kept.
  const target = rng.weighted(theirPicks, (pk) => {
    const ours = pickValue(state, fromTeamId, pk);
    const theirs = pickValue(state, toTeamId, pk);
    const gap = theirs > 0.01 ? ours / theirs : 1;
    return Math.pow(pk.round, 1.6) * Math.pow(Math.max(0.2, gap), 3);
  });
  // Just past the 1.03 margin the receiving club demands. Anything more
  // generous and the proposer's own test rejects it; the two tests together
  // leave a narrow band that only opens when the clubs genuinely disagree
  // about early picks against late ones.
  const price = pickValue(state, toTeamId, target) * 1.06;

  // Offer what the other club rates higher than you do. Sorting by the ratio of
  // their price to ours — rather than by our price, or by theirs — is the whole
  // asymmetric-valuation idea applied to picks: a rebuilder hands a win-now
  // club the future seconds it is desperate for and keeps the ones it likes.
  const mine = picksOwnedBy(state, fromTeamId)
    .filter((pk) => !(pk.season === target.season && pk.round === target.round && pk.originalTeamId === target.originalTeamId))
    .map((pk) => ({
      pk,
      v: pickValue(state, toTeamId, pk),
      edge: pickValue(state, toTeamId, pk) / Math.max(0.01, pickValue(state, fromTeamId, pk)),
    }))
    .sort((a, b) => b.edge - a.edge);
  if (!mine.length) return null;

  // Fill toward the price without blowing past it.
  //
  // Taking the highest-edge picks in order, as this did, ignores SIZE — so a
  // club shopping for a seventh-rounder would open by offering a second,
  // because the second happened to be the pick the other club overvalued most.
  // Every one of those deals then failed the proposer's own test on the next
  // line, and it was 84% of all pick-swap attempts: 2,533 of 3,000.
  //
  // So each piece is chosen for edge from among the picks that still FIT what
  // is left to cover. A little overshoot on the last one is allowed and is what
  // really happens — somebody rounds up to close it.
  const give: TradeAsset[] = [];
  const used = new Set<PickOwnership>();
  let offered = 0;
  for (let slot = 0; slot < 3 && offered < price; slot++) {
    const need = price - offered;
    // Room to round up on the last piece — somebody always does, to close it.
    const slack = slot === 2 ? 3 : 1.5;
    // On draft weekend close a near-complete package with the cheapest
    // acceptable counter, instead of filling every slot with smaller picks.
    const close = state.economyVersion === 2 && draftWeekend && slot > 0
      ? mine.filter(m => !used.has(m.pk) && m.v >= need && m.v <= need * slack)
        .sort((a,b) => a.v / a.edge - b.v / b.edge)[0] : undefined;
    const fit = close ?? mine.find((m) => !used.has(m.pk) && m.v <= need * slack);
    if (!fit) break;
    used.add(fit.pk);
    give.push({ kind: "pick", season: fit.pk.season, round: fit.pk.round, originalTeamId: fit.pk.originalTeamId });
    offered += fit.v;
  }
  // A greedy bundle often misses a middle-round move by one small pick.
  // Before walking, quote a two-pick counter against BOTH clubs' budgets.
  if (draftWeekend && state.economyVersion === 2 && target.round >= 3) {
    let budget = pickValue(state, fromTeamId, target);
    if (offered >= price) budget = Math.min(budget, packageValue(state, fromTeamId, give, posture));
    for (let i = 0; i < mine.length; i++) {
      const a = mine[i];
      if (a.v >= price) continue;
      for (let j = i + 1; j < mine.length; j++) {
        const b = mine[j];
        const cost = a.v / a.edge + b.v / b.edge;
        if (cost >= budget || a.v + b.v < price) continue;
        budget = cost;
        offered = a.v + b.v;
        give.length = 0;
        for (const { pk } of [a,b]) give.push({kind:"pick", season:pk.season, round:pk.round, originalTeamId:pk.originalTeamId});
      }
    }
  }
  if (!give.length || offered < price) return null;

  const get: TradeAsset[] = [
    { kind: "pick", season: target.season, round: target.round, originalTeamId: target.originalTeamId },
  ];

  // Both clubs price it themselves, and both have to come out ahead. A club
  // that would be paying three real picks for one it does not rate walks.
  if (packageValue(state, fromTeamId, get, posture) <= packageValue(state, fromTeamId, give, posture)) {
    return null;
  }

  return {
    id: state.nextTradeId ?? 1,
    fromTeamId,
    toTeamId,
    give,
    get,
    season: state.season,
    week: state.week,
    rationale: rationaleFor(theirs, false),
  };
}

/**
 * One round of CPU trading.
 *
 * Two shapes, mixed at roughly the real ratio: pick-for-pick is the larger
 * category and also the one that clears most often, since no roster spot,
 * contract or cap hit has to work out for either side.
 */
export function runCpuTrades(state: GameState, rng: Rng, attempts = 120): number {
  if (!tradeWindowOpen(state)) return 0;
  ensurePickInventory(state);

  let done = 0;
  const ids = state.teams.map((t) => t.id).filter((id) => id !== state.userTeamId);

  // Pick-for-pick is a draft-window phenomenon. In 128 in-season trades
  // across 2018-2025, ZERO were pure pick swaps — every one moved a player
  // (docs/nfl-reference.md §1.4b). In-season proposals therefore always
  // start from a player; the offseason keeps the year-round mix.
  const pickSwapShare = state.phase === "regular" ? 0 : 0.55;

  for (let i = 0; i < attempts; i++) {
    const from = rng.pick(ids);
    const to = rng.pick(ids.filter((id) => id !== from));
    const offer = rng.next() < pickSwapShare
      ? proposePickSwap(state, from, to, rng)
      : proposeTrade(state, from, to, rng);
    if (!offer) continue;

    const verdict = evaluateOffer(state, offer);
    if (!verdict.accept) continue;

    state.nextTradeId = (state.nextTradeId ?? 1) + 1;
    if (executeTrade(state, offer).ok) done++;
  }

  // Same builder, more search: weeks 8-9 are 53% of in-season volume
  // (docs/nfl-reference.md §1.3b) and were measuring ~5 against ~9.
  if (state.phase === "regular" && state.week >= TRADE_DEADLINE_WEEK - 1) {
    const extra = state.week === TRADE_DEADLINE_WEEK ? 80 : 35;
    for (let i = 0; i < extra; i++) {
      const from = rng.pick(ids);
      const to = rng.pick(ids.filter((id) => id !== from));
      const offer = proposeTrade(state, from, to, rng);
      if (!offer) continue;
      if (!evaluateOffer(state, offer).accept) continue;
      state.nextTradeId = (state.nextTradeId ?? 1) + 1;
      if (executeTrade(state, offer).ok) done++;
    }
  }
  return done;
}

/**
 * Draft weekend.
 *
 * The single biggest window in the calendar and the model had nothing in it:
 * trades ran once before the draft opened and then stopped, so no club ever
 * moved on the clock. Real drafts see ~35 trades moving ~115 picks with 24-30
 * of 32 clubs involved, and that is 31-48% of all trade activity in the year
 * (`docs/nfl-reference.md` §1.5).
 *
 * Only pick-for-pick here. Draft-weekend player trades exist but they are the
 * minority, and a club reshaping its roster mid-draft is a different decision
 * from moving up the board.
 */
/** Default search length for the pre-draft pick-swap burst. */
export const DRAFT_DAY_TRADE_ATTEMPTS = 260;

export function runDraftDayTrades(state: GameState, rng: Rng, attempts = DRAFT_DAY_TRADE_ATTEMPTS): number {
  ensurePickInventory(state);
  return runDraftDayTradeAttempts(state, rng, attempts);
}

/**
 * One slice of the draft-weekend pick-swap search.
 * `attempts` calls in order match one `runDraftDayTrades` pass.
 */
export function runDraftDayTradeAttempts(state: GameState, rng: Rng, attempts: number): number {
  let done = 0;
  const ids = state.teams.map((t) => t.id).filter((id) => id !== state.userTeamId);
  if (ids.length < 2 || attempts <= 0) return 0;

  for (let i = 0; i < attempts; i++) {
    const from = rng.pick(ids);
    const to = rng.pick(ids.filter((id) => id !== from));
    const offer = proposePickSwap(state, from, to, rng, true);
    if (!offer) continue;
    if (!evaluateOffer(state, offer).accept) continue;
    state.nextTradeId = (state.nextTradeId ?? 1) + 1;
    if (executeTrade(state, offer).ok) done++;
  }
  return done;
}

/**
 * A man the depth chart does not start. Cutdown chips and roster-balancing
 * bodies come from here — never from an overall sort.
 */
function pickDepthChip(
  state: GameState, teamId: number, rng: Rng, except: Set<number>
): Player | null {
  const team = state.teams[teamId];
  const pool: { p: Player; depth: number }[] = [];
  for (const p of teamRoster(state, teamId)) {
    if (state.economyVersion === 2 && !isActiveRoster(p)) continue;
    if (!p.contract || except.has(p.id)) continue;
    if (positionCount(state, teamId, p.pos) <= POSITION_MIN[p.pos]) continue;
    const chart = team.depthChart[p.pos] ?? [];
    const idx = chart.indexOf(p.id);
    if (idx >= 0 && idx < STARTERS[p.pos]) continue;
    pool.push({ p, depth: idx < 0 ? STARTERS[p.pos] + 4 : idx });
  }
  if (!pool.length) return null;
  return rng.weighted(pool, (x) => x.depth).p;
}

function proposeCutdownDump(
  state: GameState, sellerId: number, buyerId: number, rng: Rng
): TradeOffer | null {
  if (sellerId === buyerId) return null;
  const { posture: buyerP } = teamOutlook(state, buyerId);
  const wants = new Set(needsOf(state, buyerId));
  const chips = teamRoster(state, sellerId).filter((p) => {
    if (!p.contract || !wants.has(p.pos)) return false;
    if (p.lastTrade?.season === state.season && p.lastTrade.week === marketWeek(state)) return false;
    // Current early picks are development investments, not final-cut dumps.
    if (state.economyVersion === 2 && (!isActiveRoster(p) ||
        (p.draftClassSeason === state.season && p.draftedRound && p.draftedRound <= 3))) return false;
    if (positionCount(state, sellerId, p.pos) <= POSITION_MIN[p.pos]) return false;
    const chart = state.teams[sellerId].depthChart[p.pos] ?? [];
    const idx = chart.indexOf(p.id);
    return idx < 0 || idx >= STARTERS[p.pos];
  });
  if (!chips.length) return null;

  // A bubble player still has to compete for the buyer's final roster.
  const pool = state.economyVersion === 2 ? chips.filter(p => !p.injuryWeeks &&
    playerTradeValue(state, buyerId, p, buyerP) > 1) : chips;
  if (!pool.length) return null;
  const target = rng.weighted(pool, (p) => {
    const chart = state.teams[sellerId].depthChart[p.pos] ?? [];
    const idx = chart.indexOf(p.id);
    return idx < 0 ? 8 : Math.max(0.5, idx);
  });

  // A Day-3 pick or a move up on Day 3. The seller is about to cut this man for nothing
  // (§1.4: 70% of veterans fetch a fifth or worse). Bundling three
  // late picks, as the regular builder does, emptied the pool that
  // in-season deals also spend.
  const buyerVal = playerTradeValue(state, buyerId, target, buyerP);
  const picks = picksOwnedBy(state, buyerId)
    .filter(pk => pk.round >= 5)
    .map(pk => ({ pk, cost: pickValue(state, buyerId, pk) }));
  const bid = state.economyVersion === 2 ? buyerVal / 2 : 0;
  let pick = picks.filter(x => x.cost > 0 && x.cost < buyerVal)
    .sort((a,b) => Math.abs(a.cost - bid) - Math.abs(b.cost - bid))[0];
  let change: PickOwnership | undefined;
  if (state.economyVersion === 2) {
    // A late pick coming back can bridge the gap between two whole rounds.
    // The seller must improve its own draft capital on its own board.
    // Prefer the simple offer if the compensation is already close.
    let miss = pick ? Math.abs(pick.cost - bid) * 0.5 : Infinity;
    for (const back of picksOwnedBy(state, sellerId).filter(pk => pk.round >= 6)) {
      for (const row of picks) {
        if (row.pk.round >= back.round) continue;
        const net = row.cost - pickValue(state, buyerId, back);
        if (net <= 0 || net >= buyerVal || Math.abs(net - bid) >= miss ||
            pickValue(state, sellerId, row.pk) <= pickValue(state, sellerId, back)) continue;
        miss = Math.abs(net - bid);
        pick = row;
        change = back;
      }
    }
  }
  if (!pick) return null;
  const asPick = ({season, round, originalTeamId}: PickOwnership): TradeAsset =>
    ({ kind: "pick", season, round, originalTeamId });
  const give = [asPick(pick.pk)];
  const get: TradeAsset[] = [{ kind: "player", playerId: target.id }];
  if (change) get.push(asPick(change));
  if (packageValue(state, buyerId, get, buyerP) <= packageValue(state, buyerId, give, buyerP)) {
    return null;
  }

  return {
    id: state.nextTradeId ?? 1,
    fromTeamId: buyerId,
    toTeamId: sellerId,
    give,
    get,
    season: state.season,
    week: state.week,
    rationale: rationaleFor(buyerP, true),
  };
}

/**
 * Late-August cutdown. docs/nfl-reference.md §1.2: ~17% of the year, ~16
 * trades. Clubs move depth-chart bubble bodies for a single Day-3 pick
 * rather than cut them for nothing. Hooked from prunePickInventory
 * during offseason-final.
 *
 * The seller does not run evaluateOffer's 1.03 margin: the alternative
 * is a release, so any pick is a win.
 */
export function runCutdownTrades(state: GameState, rng: Rng, attempts = 120): number {
  ensurePickInventory(state);
  let done = 0;
  const ids = state.teams.map((t) => t.id).filter((id) => id !== state.userTeamId);
  if (ids.length < 2) return 0;

  // §1.2: final cutdowns are ~16 trades a year. The one-pick dump
  // clears easily, and uncapped it spent the Day-3 pool in two seasons
  // (23 then 39) and the window went to zero.
  const cap = 16;
  for (let i = 0; i < attempts && done < cap; i++) {
    const seller = rng.pick(ids);
    const buyer = rng.pick(ids.filter((id) => id !== seller));
    const offer = proposeCutdownDump(state, seller, buyer, rng);
    if (!offer) continue;
    if (!checkTrade(state, offer).ok) continue;
    state.nextTradeId = (state.nextTradeId ?? 1) + 1;
    if (executeTrade(state, offer).ok) done++;
  }
  return done;
}

/**
 * A spent pick or an asset the sender no longer owns cannot be traded. Drop inbox rows and on-the-clock offers that still name one.
 * Cap, roster, and a closed window are different refusals — those rows stay
 * so Reject still works.
 */
function offerNamesUnavailableAsset(state: GameState, offer: TradeOffer): boolean {
  const sides: [number, TradeAsset[]][] = [
    [offer.fromTeamId, offer.give],
    [offer.toTeamId, offer.get],
  ];
  for (const [teamId, assets] of sides) {
    for (const a of assets) {
      if (a.kind === "player") {
        const player = playerById(state, a.playerId);
        if (!player || player.retired || player.teamId !== teamId) return true;
        continue;
      }
      if (isSpentPick(state, a)) return true;
      const pick = findPick(state, a);
      if (!pick || pick.teamId !== teamId) return true;
    }
  }
  return false;
}

export function dropSpentInboxOffers(state: GameState): void {
  if (state.tradeOffers?.length) {
    const next = state.tradeOffers.filter((o) => !offerNamesUnavailableAsset(state, o));
    if (next.length !== state.tradeOffers.length) state.tradeOffers = next;
  }
  const clock = state.draft?.clockOffers;
  if (clock?.length && state.draft) {
    const next = clock.filter((o) => !offerNamesUnavailableAsset(state, o));
    if (next.length !== clock.length) state.draft.clockOffers = next;
  }
}

/**
 * Child stream for a user-inbox search that the weekly parent must not see.
 * Keyed off the save, not off `rng`, so a failed shop pass can still place
 * a call without moving `state.rngState`.
 */
function userInquiryRng(state: GameState): Rng {
  let h = (state.seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (state.season + 1), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (state.week + 1), 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (state.userTeamId + 1), 0x27d4eb2f) >>> 0;
  h = Math.imul(h ^ (state.nextTradeId ?? 1), 0x165667b1) >>> 0;
  let phase = 0;
  for (let i = 0; i < state.phase.length; i++) {
    phase = (Math.imul(phase, 33) + state.phase.charCodeAt(i)) >>> 0;
  }
  h = Math.imul(h ^ phase, 0x27d4eb2f) >>> 0;
  return new Rng(h);
}

/**
 * Package shape for a call the user actually sees. Separate salt from the
 * inquiry stream: the shop pass must keep drawing `rng` exactly as before.
 */
function userOfferShapeRng(state: GameState): Rng {
  let h = (state.seed ^ 0x6c62272e) >>> 0;
  h = Math.imul(h ^ (state.season + 1), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (state.week + 1), 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (state.userTeamId + 1), 0x27d4eb2f) >>> 0;
  h = Math.imul(h ^ (state.nextTradeId ?? 1), 0x165667b1) >>> 0;
  let phase = 0;
  for (let i = 0; i < state.phase.length; i++) {
    phase = (Math.imul(phase, 33) + state.phase.charCodeAt(i)) >>> 0;
  }
  h = Math.imul(h ^ phase, 0x85ebca6b) >>> 0;
  return new Rng(h);
}

type IncomingShape = "one" | "two" | "mixed" | "player";

function giveShapeKey(give: TradeAsset[]): string {
  let players = 0;
  const rounds: number[] = [];
  for (const a of give) {
    if (a.kind === "player") players++;
    else if (a.kind === "pick") rounds.push(a.round);
  }
  rounds.sort((a, b) => a - b);
  return `${players}p:${rounds.join(",")}`;
}

/** Three Day-3 picks is the only package the cheapest-first builder knows. */
function isLateScrapBundle(give: TradeAsset[]): boolean {
  let picks = 0;
  for (const a of give) {
    if (a.kind !== "pick") continue;
    if (a.round < 5) return false;
    picks++;
  }
  return picks >= 3;
}

function incomingNeedsBody(state: GameState, fromTeamId: number, give: TradeAsset[]): boolean {
  if (state.phase.startsWith("offseason")) return false;
  let leaving = 0;
  for (const a of give) {
    if (a.kind !== "player") continue;
    const p = playerById(state, a.playerId);
    if (p && isActiveRoster(p)) leaving++;
  }
  return rosterCount(state, fromTeamId) - leaving + 1 > ROSTER_LIMIT;
}

/**
 * A call the user sees, in a shape other than three late picks plus a body.
 *
 * Same price band and same "both clubs come out ahead" test as `proposeTrade`.
 * The difference is which assets are allowed to pay that price: one pick, two
 * picks, a player, or a player and a pick (`docs/nfl-reference.md` §1.4).
 * Returns null when nothing else clears, and the caller keeps the original.
 */
function reshapeUserOffer(
  state: GameState, base: TradeOffer, rng: Rng, seen: Set<string>,
): TradeOffer | null {
  const got = base.get.find((a) => a.kind === "player");
  if (!got || got.kind !== "player") return null;
  const target = playerById(state, got.playerId);
  if (!target) return null;
  const { posture } = teamOutlook(state, base.fromTeamId);

  const bag: IncomingShape[] = ["one", "two", "mixed", "player"];
  const order: IncomingShape[] = [];
  while (bag.length) {
    const shape = rng.weighted(bag, (s) =>
      s === "player" ? 0.45 : s === "one" ? 1.3 : s === "mixed" ? 1.2 : 1
    );
    order.push(shape);
    bag.splice(bag.indexOf(shape), 1);
  }

  let repeat: TradeOffer | null = null;
  for (const shape of order) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = rng.state;
      const give = rollIncomingGive(state, base.fromTeamId, base.toTeamId, target, rng, shape);
      if (!give) {
        if (rng.state === before) break;
        continue;
      }
      const offer: TradeOffer = { ...base, give, rationale: rationaleFor(posture, true) };
      if (!checkTrade(state, offer).ok) continue;
      const key = giveShapeKey(give);
      if (seen.has(key)) {
        if (!repeat) repeat = offer;
        continue;
      }
      return offer;
    }
  }
  return repeat;
}

function rollIncomingGive(
  state: GameState,
  fromTeamId: number,
  toTeamId: number,
  target: Player,
  rng: Rng,
  shape: IncomingShape,
): TradeAsset[] | null {
  const { posture } = teamOutlook(state, fromTeamId);
  const { posture: theirs } = teamOutlook(state, toTeamId);
  const price = playerTradeValue(state, toTeamId, target, theirs) * 1.18;
  if (!(price > 0)) return null;

  const except = new Set<number>([target.id]);
  const inSeason = !state.phase.startsWith("offseason");
  const picks = picksOwnedBy(state, fromTeamId).map((pk) => ({
    pk,
    seller: pickValue(state, toTeamId, pk),
    buyer: Math.max(0.01, pickValue(state, fromTeamId, pk)),
  }));
  const pickW = (row: (typeof picks)[number]) =>
    Math.pow(row.pk.round, 1.25) * Math.pow(Math.max(0.2, row.seller / row.buyer), 2);
  const bodies = tradeableFrom(state, fromTeamId, posture)
    .filter((p) => !except.has(p.id) && (!inSeason || isActiveRoster(p)))
    .map((p) => ({
      p,
      v: playerTradeValue(state, toTeamId, p, theirs),
      ours: Math.max(0.01, playerTradeValue(state, fromTeamId, p, posture)),
    }));

  const chipAsset = (): TradeAsset | null => {
    const chip = pickDepthChip(state, fromTeamId, rng, except);
    return chip ? { kind: "player", playerId: chip.id } : null;
  };

  let give: TradeAsset[] | null = null;

  if (shape === "player") {
    const fit = bodies.filter((x) => x.v >= price * 0.85 && x.v <= price * 1.45);
    if (!fit.length) return null;
    const p = rng.weighted(fit, (x) => Math.pow(x.v / x.ours, 2)).p;
    give = [{ kind: "player", playerId: p.id }];
  } else if (shape === "one" || shape === "two") {
    const needChip = (state.economyVersion !== 2 || toTeamId === state.userTeamId) && incomingNeedsBody(state, fromTeamId, []);
    const chip = needChip ? chipAsset() : null;
    if (needChip && !chip) return null;
    const already = chip ? assetValue(state, toTeamId, chip, theirs) : 0;
    const lo = price * 0.85 - already;
    const hi = price * 1.45 - already;
    if (hi <= 0) return null;
    if (shape === "one") {
      const fit = picks.filter((row) => row.seller >= lo && row.seller <= hi);
      if (!fit.length) return null;
      const row = rng.weighted(fit, pickW);
      give = [{ kind: "pick", season: row.pk.season, round: row.pk.round, originalTeamId: row.pk.originalTeamId }];
    } else {
      const cands: { a: (typeof picks)[number]; b: (typeof picks)[number] }[] = [];
      for (let i = 0; i < picks.length; i++) {
        for (let j = i + 1; j < picks.length; j++) {
          const v = picks[i].seller + picks[j].seller;
          if (v >= lo && v <= hi) cands.push({ a: picks[i], b: picks[j] });
        }
      }
      if (!cands.length) return null;
      const pair = rng.weighted(cands, (c) => pickW(c.a) * pickW(c.b));
      give = [
        { kind: "pick", season: pair.a.pk.season, round: pair.a.pk.round, originalTeamId: pair.a.pk.originalTeamId },
        { kind: "pick", season: pair.b.pk.season, round: pair.b.pk.round, originalTeamId: pair.b.pk.originalTeamId },
      ];
    }
    if (chip) give.push(chip);
  } else {
    const fitBody = bodies.filter((x) => x.v >= price * 0.2 && x.v <= price * 0.9);
    if (!fitBody.length) return null;
    const body = rng.weighted(fitBody, (x) => Math.pow(Math.max(0.2, x.v / x.ours), 2));
    const lo = price * 0.85 - body.v;
    const hi = price * 1.45 - body.v;
    if (hi <= 0) return null;
    const fit = picks.filter((row) => row.seller >= lo && row.seller <= hi);
    if (!fit.length) return null;
    const row = rng.weighted(fit, pickW);
    except.add(body.p.id);
    const base: TradeAsset[] = [
      { kind: "player", playerId: body.p.id },
      { kind: "pick", season: row.pk.season, round: row.pk.round, originalTeamId: row.pk.originalTeamId },
    ];
    if (incomingNeedsBody(state, fromTeamId, base)) {
      const chip = chipAsset();
      if (!chip) return null;
      base.push(chip);
    }
    give = base;
  }

  if (!give || isLateScrapBundle(give)) return null;
  for (const a of give) {
    if (a.kind === "pick" && isSpentPick(state, a)) return null;
  }
  const offered = give.reduce((n, a) => n + assetValue(state, toTeamId, a, theirs), 0);
  if (offered < price * 0.85 || offered > price * 1.45) return null;
  const myGain =
    packageValue(state, fromTeamId, [{ kind: "player", playerId: target.id }], posture) -
    packageValue(state, fromTeamId, give, posture);
  if (myGain <= 0) return null;
  return give;
}

/**
 * The shop pass often finds nobody once expiring contracts are gone: the
 * user's posture is not shopping the players other clubs need. Walk the
 * league once on a child stream and ask. Still capped, still not executed.
 */
function fillUserInquiries(state: GameState, max: number, shapeRng: Rng, seen: Set<string>): void {
  if (!state.tradeOffers || state.tradeOffers.length >= max) return;
  const before = state.tradeOffers.length;
  placeInquiries(state, max, userInquiryRng(state), shapeRng, seen);
  if (state.tradeOffers.length > before || state.tradeOffers.length >= max) return;
  // The primary inquiry key includes nextTradeId. Replacing a stale call
  // moves that key, and that stream can miss every club. Further child
  // walks do not touch the parent.
  for (let salt = 1; salt <= 8 && (state.tradeOffers?.length ?? 0) < max; salt++) {
    const alt = userInquiryRng(state);
    placeInquiries(state, max, new Rng((Math.imul(alt.state, salt) ^ 0x5bd1e995) >>> 0), shapeRng, seen);
  }
}

function placeInquiries(
  state: GameState, max: number, rng: Rng, shapeRng: Rng, seen: Set<string>,
): void {
  if (!state.tradeOffers || state.tradeOffers.length >= max) return;
  const ids = rng.shuffle(state.teams.map((t) => t.id).filter((id) => id !== state.userTeamId));
  for (const from of ids) {
    if (state.tradeOffers.length >= max) break;
    if (state.tradeOffers.some((o) => o.fromTeamId === from)) continue;
    const built = proposeTrade(state, from, state.userTeamId, rng, "inquiry");
    if (!built || !checkTrade(state, built).ok) continue;
    const offer = reshapeUserOffer(state, built, shapeRng, seen) ?? built;
    if (!checkTrade(state, offer).ok || !proposerStillWants(state, offer)) continue;
    offer.id = state.nextTradeId ?? 1;
    state.nextTradeId = (state.nextTradeId ?? 1) + 1;
    seen.add(giveShapeKey(offer.give));
    state.tradeOffers.push(offer);
  }
}

/**
 * Offers put in front of the user.
 *
 * The CPU comes to the user for the same reasons it goes to anyone else — it
 * wants a player at a position of need and it is willing to pay. Kept to at
 * most a couple of live offers so the hub does not become a spam inbox.
 */
export function generateUserOffers(state: GameState, rng: Rng, max = 2): TradeOffer[] {
  pruneStaleTradeInbox(state);
  if (!tradeWindowOpen(state)) return [];
  ensurePickInventory(state);
  if (!state.tradeOffers) state.tradeOffers = [];

  // The time check above also runs on quiet weeks. Recheck deal terms before topping up.
  state.tradeOffers = state.tradeOffers.filter(o => checkTrade(state, o).ok);

  const ids = state.teams.map((t) => t.id).filter((id) => id !== state.userTeamId);
  const shapeRng = userOfferShapeRng(state);
  const seen = new Set<string>();
  for (const o of state.tradeOffers) seen.add(giveShapeKey(o.give));
  let guard = 0;
  while (state.tradeOffers.length < max && guard++ < 24) {
    const from = rng.pick(ids);
    const built = proposeTrade(state, from, state.userTeamId, rng);
    if (!built) continue;
    if (state.tradeOffers.some((o) => o.fromTeamId === from)) continue;
    // A call the calling club cannot complete is not a call. The inquiry
    // pass below already refuses one; this pass did not, so a club with
    // $6.5M of room could leave a $7.5M ask in the inbox that Accept then
    // refused. A legal call draws exactly as before.
    if (!checkTrade(state, built).ok) continue;
    const offer = reshapeUserOffer(state, built, shapeRng, seen) ?? built;
    if (!checkTrade(state, offer).ok || !proposerStillWants(state, offer)) continue;
    offer.id = state.nextTradeId ?? 1;
    state.nextTradeId = (state.nextTradeId ?? 1) + 1;
    seen.add(giveShapeKey(offer.give));
    state.tradeOffers.push(offer);
  }
  if (state.tradeOffers.length < max) fillUserInquiries(state, max, shapeRng, seen);
  return state.tradeOffers;
}

/**
 * The calling club's own test, run again when the user says yes. An offer can
 * sit for a week; a real deal is still subject to a physical. Same strict
 * gain-in-its-own-currency test the club ran when it made the call, so an
 * unchanged league keeps the offer and an injury since the call is priced in.
 */
export function proposerStillWants(state: GameState, offer: TradeOffer): boolean {
  // Quote and acceptance use the buyer's same threshold in either direction.
  const { posture } = teamOutlook(state, offer.fromTeamId);
  const floor = state.settings?.difficulty && offer.toTeamId === state.userTeamId ? factor(state, "trade") : 1;
  return !takesPaidQbBehindStarter(state, offer.fromTeamId, offer.get) &&
    packageValue(state, offer.fromTeamId, offer.get, posture) >
    packageValue(state, offer.fromTeamId, offer.give, posture) * floor;
}

export function acceptOffer(state: GameState, offerId: number): TradeCheck {
  const offer = (state.tradeOffers ?? []).find((o) => o.id === offerId);
  if (!offer) return { ok: false, reason: "That offer is no longer on the table." };
  if (tradeWindowOpen(state) && !currentInboxOffer(state, offer)) {
    return { ok: false, reason: "That offer has expired." };
  }
  const check = checkTrade(state, offer);
  if (!check.ok) return check;
  if (!proposerStillWants(state, offer)) {
    state.tradeOffers = (state.tradeOffers ?? []).filter((o) => o.id !== offerId);
    const club = state.teams[offer.fromTeamId]?.abbr ?? "They";
    const hurt = offer.get
      .map((a) => (a.kind === "player" ? playerById(state, a.playerId) : undefined))
      .find((p) => p && (p.injuryWeeks > 0 || p.status === "ir"));
    return {
      ok: false,
      reason: hurt
        ? `${club} pulled the offer after ${hurt.firstName} ${hurt.lastName}'s physical.`
        : `${club} pulled the offer. Their read on the deal has changed.`,
    };
  }
  const result = executeTrade(state, offer);
  if (result.ok) {
    state.tradeOffers = (state.tradeOffers ?? []).filter((o) => o.id !== offerId);
  }
  return result;
}

export function rejectOffer(state: GameState, offerId: number): void {
  state.tradeOffers = (state.tradeOffers ?? []).filter((o) => o.id !== offerId);
}

/**
 * The user's own proposal, priced by the club on the other end.
 *
 * `give` is what the USER sends, so from the engine's point of view the user is
 * `fromTeamId` and the counterparty evaluates normally.
 */
export function proposeFromUser(
  state: GameState, toTeamId: number, give: TradeAsset[], get: TradeAsset[]
): { offer: TradeOffer; verdict: { accept: boolean; margin: number }; check: TradeCheck } {
  const offer: TradeOffer = {
    id: state.nextTradeId ?? 1,
    fromTeamId: state.userTeamId,
    toTeamId,
    give,
    get,
    season: state.season,
    week: state.week,
    rationale: "",
  };
  return { offer, verdict: evaluateOffer(state, offer), check: checkTrade(state, offer) };
}
