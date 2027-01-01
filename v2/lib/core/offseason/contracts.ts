import { isFranchiseTagged, nextSeasonCapHit, comingYearCapHit, rolloverDeadAtExpiry, tagWindowCap } from "../select";
export { isFranchiseTagged, comingYearCapHit, rolloverDeadAtExpiry, tagWindowCap } from "../select";
import { financialYear, cashStatus, recordDeparture } from "../cash";
import { postCharge } from "../accounting";
import { namePool } from "../playerNames";
import { capCredit, commissioner, factor } from "../difficulty";
import { campNudge } from "../campGrade";
import { Rng, clamp } from "../rng";
import { defaultGuaranteedYears, leagueContract, makePlayer, marketApy, positionalCeiling, establishedDepthPremium, veteranMinimum } from "../generate";
import {
  CAMP_ROSTER_LIMIT, PRESEASON_WEEKS, Contract, DraftPick, ROOKIE_WINDOW_SEASONS, FranchiseTagSnapshot, GameState, LEAGUE_MINIMUM, MAX_CONTRACT_SHARE, Player,
  PRACTICE_SQUAD_LIMIT, REGULAR_SEASON_WEEKS, ROSTER_LIMIT, Position,
  POSITION_ACTIVE_MAX, POSITION_MIN, POSITION_TARGET, STARTERS, POSITIONS, rosterLimit, salaryCap,
} from "../types";
import {
  departureBonus, releaseDead, priorEarnings, chargedBase, bonusCharge, releaseRoom, teamRoster, campCharge, changeInRoom, top51Applies, annualCapHit, capHit, deadMoney, departingPaidOut, expiresAtRollover, formatMoney,
  isActiveRoster, isOnWaivers,
  positionCount, practiceSquadCount, regularWeeksPaid, remainingBonusProration, rosterCount,
  settlePaidWeeks, startContractNow, startSeason, teamCap, capCarryoverBank, unusedCapSpace,
} from "../select";
import { isHoldoutInactive, resolveDemand } from "../psychology";
import { THIN_QB2_OVR } from "../qbRoom";
import { cpuQbPlan } from "../qbPlan";
import { estimateSigningApy, stampApy } from "../contractApy";
import { canDesignateIr, designateIr, elevateFromPs, elevationsLeft, promotionCost, clearRosterSlot, isPracticeSquadContract, placeOnPs, practiceSquadContract, practiceSquadEligible, signPracticeSquadContract } from "../rosterStatus";
import { POSITION_VALUE, presentedOvr } from "../ratings";
import { evaluate, frontOffice, spendBudget, teamOutlook, SPEND_FLOOR, payroll, type Posture } from "../frontOffice";
import { cpuVeteranView } from "../scouting";
import { rosterMoved } from "../rosterIndex";
import { assignJerseyOnJoin, hasFreeJersey } from "../jersey";
import { pushLog } from "../news";

/** Next-season committed + add must stay at or under this share of the cap. */
const COMMITTED_HEADROOM = 0.90;

/**
 * Dummy years a deal may carry for bonus proration. CBA term can run longer;
 * nobody uses more than four. See `docs/nfl-reference.md` §4.
 */
export const MAX_VOID_YEARS = 4;

/**
 * The most void-year bonus a CPU club leaves to accelerate when a deal ends
 * (or he retires), as a share of the cap. Real void-year accelerations
 * 2019–2025 run 3.6–5.9% of the cap apart from two quarterbacks (Brady 2023
 * 15.6%, Cousins 2024 11.2%); `docs/nfl-reference.md` §4 "Retirement
 * acceleration". Playtest 3 (m9): CPU clubs put four void years on their
 * quarterback's deal, leaving 10–24% of the cap to land at once. The user's
 * desk is not limited.
 */
export const CPU_VOID_TAIL_SHARE = 0.06;

/**
 * How many void years a CPU club adds to this deal: the most, up to the
 * cap of four, whose remainder stays within {@link CPU_VOID_TAIL_SHARE}.
 * Zero when even one would leave more. No draw.
 */
export function cpuVoidYearsFor(state: GameState, teamId: number, p: Player): number {
  const c = p.contract;
  if (!c || c.yearsRemaining < 1) return 0;
  const have = c.voidYears ?? 0;
  const leftover = remainingBonus(c);
  const ceiling = teamCap(state, teamId).cap * CPU_VOID_TAIL_SHARE;
  for (let n = MAX_VOID_YEARS - have; n >= 1; n--) {
    if (state.economyVersion) {
      if (c.yearsRemaining + have + n > 5) continue;
      const deal = convertedDeal(state, teamId, c, n, p.yearsPro);
      if (deal && remainingBonusProration({...deal, yearsRemaining:0}) <= ceiling) return n;
      continue;
    }
    const perYear = leftover / (c.yearsRemaining + have + n);
    if (perYear * (have + n) <= ceiling) return n;
  }
  return 0;
}

/**
 * Dollars → evaluate() units. Same factor `playerTradeValue` uses in trades.ts
 * (`surplus * 340`). Do not retune.
 */
const CAP_TO_VALUE = 340;

/**
 * Contracts, cuts and re-signings.
 *
 * Cap hit = base salary + prorated signing bonus. Cutting accelerates the
 * remaining proration into dead money. Those two rules are what make roster
 * building a real constraint — the old build summed a single "year 1" column,
 * so cutting anyone was free and the cap never bit.
 */

export function contractYearsRemainingAfterRollover(p: Player): number {
  if (!p.contract) return 0;
  if (p.contract.startsNextLeagueYear) return p.contract.yearsRemaining;
  return Math.max(0, p.contract.yearsRemaining - 1);
}

/** Players whose deals expire when this offseason's FA wave opens. */
export function expiringPlayers(state: GameState, teamId: number): Player[] {
  const out: Player[] = [];
  for (const p of state.players) {
    if (p.teamId !== teamId || p.retired || p.prospect || !p.contract) continue;
    if (!expiresAtRollover(p.contract)) continue;
    out.push(p);
  }
  return out;
}

export function clubHasFranchiseTag(state: GameState, teamId: number): boolean {
  return !!state.franchiseTags?.some((t) => t.season === state.season && t.teamId === teamId);
}

/** This club's tagged player this season, or null. Team-scoped — not the first league-wide tag. */
export function clubFranchiseTaggedPlayer(state: GameState, teamId: number): Player | null {
  const tag = state.franchiseTags?.find((t) => t.season === state.season && t.teamId === teamId);
  if (!tag) return null;
  return state.players.find((p) => p.id === tag.playerId) ?? null;
}

function liveTopFiveAverage(state: GameState, pos: Position): number | null {
  const hits: number[] = [];
  for (const x of state.players) {
    if (x.retired || x.prospect || x.pos !== pos || !x.contract) continue;
    const h = annualCapHit(x.contract);
    if (h > 0) hits.push(h);
  }
  hits.sort((a, b) => b - a);
  const top = hits.slice(0, 5);
  if (!top.length) return null;
  return Math.round(top.reduce((a, b) => a + b, 0) / top.length);
}

/** Freeze top-five averages as they stand now. A later tag cannot move them. */
export function ensureFranchiseTagSnapshot(state: GameState): FranchiseTagSnapshot {
  if (state.franchiseTagSnapshot && state.franchiseTagSnapshot.season === state.season) {
    return state.franchiseTagSnapshot;
  }
  const averages: Partial<Record<Position, number>> = {};
  for (const pos of POSITIONS) {
    const avg = liveTopFiveAverage(state, pos);
    if (avg !== null) averages[pos] = avg;
  }
  state.franchiseTagSnapshot = { season: state.season, averages };
  return state.franchiseTagSnapshot;
}

function snapshotAverage(state: GameState, pos: Position, fallback: number): number {
  const snap = ensureFranchiseTagSnapshot(state);
  return snap.averages[pos] ?? fallback;
}

/** First-tag shape: max(position top-five snapshot, 120% of last year's hit). */
function firstTagSalary(state: GameState, pos: Position, lastYear: number): number {
  const avg = snapshotAverage(state, pos, lastYear);
  return Math.max(LEAGUE_MINIMUM, Math.max(avg, Math.round(lastYear * 1.2)));
}

/**
 * How many consecutive tags this club has already applied to this player.
 * A missing / 0 field on last year's record still counts as one tag.
 */
export function previousConsecutiveTags(state: GameState, teamId: number, playerId: number): number {
  const prev = state.franchiseTags?.find(
    (t) => t.playerId === playerId && t.teamId === teamId && t.season === state.season - 1
  );
  if (!prev) return 0;
  return Math.max(1, prev.consecutiveTags ?? 0);
}

/**
 * Exclusive franchise-tag tender. First tag keeps the published CBA shape
 * (snapshot top-five or 120% of last year). Second consecutive = 120% of
 * the first tender. Third = max(144% of the second, the QB tender).
 * See `docs/nfl-reference.md` §4.
 */
export function franchiseTagSalary(state: GameState, p: Player): number {
  const lastYear = p.contract ? annualCapHit(p.contract) : LEAGUE_MINIMUM;
  const prev = p.teamId === null ? 0 : previousConsecutiveTags(state, p.teamId, p.id);
  const n = prev + 1;
  if (n === 2) {
    return Math.max(LEAGUE_MINIMUM, Math.round(lastYear * 1.2));
  }
  if (n === 3) {
    const qbTender = snapshotAverage(state, "QB", lastYear);
    return Math.max(LEAGUE_MINIMUM, Math.max(Math.round(lastYear * 1.44), qbTender));
  }
  return firstTagSalary(state, p.pos, lastYear);
}

/** Apply this club's one exclusive tag for the year. Same cap block as Sign. */
export function applyFranchiseTag(
  state: GameState, teamId: number, playerId: number, rng: Rng,
  meter: "closing" | "comingYear" = "closing",
): SignResult {
  if (clubHasFranchiseTag(state, teamId)) {
    return { ok: false, reason: "This club has already used its franchise tag this year." };
  }
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.retired) return { ok: false, reason: "Player has retired" };
  if (p.teamId !== teamId) return { ok: false, reason: "Player is not on this roster" };
  if (!p.contract || !expiresAtRollover(p.contract)) {
    return { ok: false, reason: "Only a player entering free agency can be tagged." };
  }
  const consecutive = previousConsecutiveTags(state, teamId, playerId) + 1;
  if (consecutive > 3) {
    return { ok: false, reason: "This club has already tagged this player three consecutive years." };
  }

  ensureFranchiseTagSnapshot(state);
  const currentHit = capHit(p.contract);
  const apy = franchiseTagSalary(state, p);
  // A tender is one year of salary. No signing bonus: a bonus stays with the
  // club that paid it when he is traded (`moveAsset`), so a tag-and-trade left
  // a quarter of the tender behind as dead money and moved him at a discount.
  const tender = leagueContract(state, rng, apy, 1, state.season, defaultGuaranteedYears(apy, 1));
  const contract = startContractNow(state, {
    ...tender, baseSalary: [apy], signingBonus: 0, bonusProrationYears: 0,
  });
  // The user's Tag button reads the coming-year meter the header shows
  // (`tagWindowCap`), where the expiring deal is already $0. CPU tags keep
  // the closing-year check.
  const comingYear = state.economyVersion === 2 || meter === "comingYear";
  const hit = comingYear ? annualCapHit(contract) : capHit(contract);
  const available = comingYear
    ? tagWindowCap(state, teamId).space
    : teamCap(state, teamId).space + currentHit;
  const reserve = state.economyVersion === 2 ? projectedRookieBill(state,teamId).bill : 0;
  if (hit > available - reserve && reserve > 0)
    return {ok:false,reason:`Keep ${formatMoney(reserve)} available for your draft class.`};
  if (hit > available - reserve) {
    return {
      ok: false,
      reason: `Not enough cap space. That tender costs $${(hit / 1e6).toFixed(1)}M against $${(available / 1e6).toFixed(1)}M available.`,
    };
  }

  const testingMarket = extensionResponse(state,teamId,p) === "market";
  if (comingYear || state.economyVersion) bookRolloverDead(state, teamId, p);
  p.contract = contract;
  if (!state.franchiseTags) state.franchiseTags = [];
  state.franchiseTags.push({
    season: state.season, teamId, playerId: p.id, consecutiveTags: consecutive, ...(testingMarket ? {testingMarket:true} : {}),
  });
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} franchise-tagged ${p.firstName} ${p.lastName} (${p.pos}) — 1yr / $${(apy / 1e6).toFixed(1)}M`,
  });
  return { ok: true };
}

/**
 * What the club will have on the books next season.
 * Tag window (pre-expire): remaining years of multi-year deals.
 * After expire: current `teamCap` committed (hits already rolled).
 */
function upcomingSeasonCommitted(state: GameState, teamId: number): number {
  if (state.phase === "offseason-tag" || state.phase === "offseason-recap") {
    let sum = 0;
    for (const p of state.players) {
      if (p.teamId !== teamId || p.retired || p.prospect) continue;
      sum += nextSeasonCapHit(p.contract);
    }
    return sum;
  }
  return teamCap(state, teamId).committed;
}

/** The contract in force on the cap ledger used for this transaction. */
export function transactionContract(state: GameState, p: Player): Contract | null {
  const c = p.contract;
  if (!c || state.phase !== "offseason-tag") return c;
  if (isFranchiseTagged(state, p.id) || c.startsNextLeagueYear)
    return { ...c, startsNextLeagueYear: false, weeksBefore: 0 };
  return rolledContract(c);
}

export function rolledContract(c: Contract): Contract | null {
  if (c.yearsRemaining <= 1) return null;
  return { ...c, yearsRemaining: c.yearsRemaining - 1, baseSalary: c.baseSalary.slice(1),
    partialGuarantee: c.guaranteedYears ? c.partialGuarantee : undefined,
    guaranteedYears: Math.max(0, c.guaranteedYears - 1), weeksBefore: 0 };
}

/** Tag-stage amendments already describe the coming year. Expiry must
 * neither charge another year nor consume another guarantee on these. */
function amendedDeal(state: GameState, p: Player): Contract {
  if (state.phase !== "offseason-tag") return stampApy(p.contract!);
  const projected = transactionContract(state, p)!;
  const deal = stampApy({ ...projected, baseSalary: [...projected.baseSalary] });
  deal.startsNextLeagueYear = true;
  p.contract = deal;
  return deal;
}

/**
 * A user-replaced expiring deal (tag-window re-sign or Tag) still owes the
 * void remainder the roll would have accelerated. It posts on the new
 * league year in `reapplyRetirementDead`.
 */
function bookRolloverDead(state: GameState, teamId: number, p: Player): void {
  const leftover = rolloverDeadAtExpiry(state, p);
  const t = state.teams[teamId];
  if (leftover > 0 && t) postCharge(state,teamId,"rollover",leftover,p.id,"replacement");
}

function clubAboveCommitHeadroom(state: GameState, teamId: number): boolean {
  const cap = teamCap(state, teamId).cap;
  return upcomingSeasonCommitted(state, teamId) > cap * COMMITTED_HEADROOM;
}

function tenderFitsHeadroom(state: GameState, teamId: number, tender: number): boolean {
  const cap = teamCap(state, teamId).cap;
  return upcomingSeasonCommitted(state, teamId) + tender <= cap * COMMITTED_HEADROOM;
}

/**
 * evaluate() surplus vs tender dollars in the same units trades use.
 * `surplus * cap / 340` is dollars; invert: tender * 340 / cap.
 */
function surplusExceedsTender(
  state: GameState, teamId: number, p: Player, tender: number
): boolean {
  const { posture } = teamOutlook(state, teamId);
  const surplus = evaluate(state, teamId, p, posture, POSITION_VALUE[p.pos]);
  const cap = teamCap(state, teamId).cap;
  const tenderCost = (tender / Math.max(1, cap)) * CAP_TO_VALUE;
  return surplus > tenderCost;
}

/** Child stream keyed (seed, season, week, feature). Does not touch parent. */
function featureChildRng(state: GameState, feature: string): Rng {
  let h = state.seed >>> 0;
  h = Math.imul(h ^ state.season, 0x9e3779b9);
  h = Math.imul(h ^ ((state.week + 1) * 0xc2b2ae35), 0x85ebca6b);
  for (let i = 0; i < feature.length; i++) h = Math.imul(h ^ feature.charCodeAt(i), 0x27d4eb2f);
  return new Rng((h >>> 0) || 0x9e3779b9);
}

/**
 * Each CPU club may apply at most one exclusive tag on this window.
 * Priced, not automatic: tender must fit ~90% next-season committed,
 * evaluate() surplus must exceed the tender in trade currency, and
 * rebuild clubs do not tag. User club is skipped. If the top
 * candidate's tender is above MAX_CONTRACT_SHARE, that club tags
 * nobody this window (extend or walk) — do not tag a lesser man.
 */
export function runCpuFranchiseTags(
  state: GameState, _rng: Rng, skipTeamIds?: readonly number[],
): void {
  ensureFranchiseTagSnapshot(state);
  const skip = new Set(skipTeamIds ?? []);
  const rng = featureChildRng(state, "franchiseTags");
  for (const t of state.teams) {
    if (t.id === state.userTeamId || skip.has(t.id)) continue;
    if (clubHasFranchiseTag(state, t.id)) continue;
    const { posture } = teamOutlook(state, t.id);
    if (posture === "rebuild") continue;
    const ranked = expiringPlayers(state, t.id).slice().sort(
      (a, b) =>
        evaluate(state, t.id, b, posture, POSITION_VALUE[b.pos]) -
        evaluate(state, t.id, a, posture, POSITION_VALUE[a.pos])
    );
    // Census #112 rec 1: the ceiling skips the club, not one player.
    // A later name over the ceiling is still skipped on his own.
    let topCandidate = true;
    for (const p of ranked) {
      if (previousConsecutiveTags(state, t.id, p.id) >= 3) continue;
      const tender = franchiseTagSalary(state, p);
      if (tender > MAX_CONTRACT_SHARE * teamCap(state, t.id).cap) {
        if (topCandidate) break;
        continue;
      }
      topCandidate = false;
      // Not a second starter's tender: a backup QB is not tagged, and a
      // better one is re-signed (and the paid incumbent released) instead.
      const plan = cpuQbPlan(state, t.id, p, p.ovr);
      if (tender > plan.ceiling || plan.moveOn) continue;
      if (!tenderFitsHeadroom(state, t.id, tender)) continue;
      if (!surplusExceedsTender(state, t.id, p, tender)) continue;
      if (applyFranchiseTag(state, t.id, p.id, rng).ok) break;
    }
  }
}

export function fifthYearOptionDecided(state: GameState, playerId: number): boolean {
  return !!state.fifthYearOptions?.some((o) => o.season === state.season && o.playerId === playerId);
}

export function campDeadlinesPassed(state: GameState): boolean {
  // The game calendar groups the spring and July desks before exhibition 1.
  // Use the saved games as well as the week for imported camps.
  if (state.phase === "regular" || state.phase === "playoffs" || state.phase === "offseason-recap" ||
      state.phase === "offseason-tag" || (state.phase === "preseason" && state.history.length > 0)) return true;
  const ps = state.preseason;
  return !!ps && ps.season === state.season + 1 && ps.contractWindow !== "review" &&
    (ps.week > 0 || ps.games.length > 0);
}

export function legacyCampReview(state: GameState): boolean {
  return state.phase === "offseason-final" && state.preseason?.season === state.season + 1 &&
    state.preseason.contractWindow === "review";
}

/**
 * First-rounder still on the original 4-year rookie deal, one year
 * remaining (entering year 4). Rounds 2–7 and UDFAs have no option.
 * `yearsPro` is seasons elapsed, not accrued; do not invent a vest.
 */
export function isFifthYearOptionEligible(state: GameState, p: Player): boolean {
  if (campDeadlinesPassed(state) || (legacyCampReview(state) && p.teamId !== state.userTeamId)) return false;
  if (p.retired || p.prospect || p.teamId === null || !p.contract) return false;
  if (p.draftedRound !== 1 || p.draftClassSeason === null) return false;
  if (p.contract.years !== 4 || p.contract.yearsRemaining !== 1) return false;
  if (p.contract.signedSeason !== p.draftClassSeason) return false;
  if (fifthYearOptionDecided(state, p.id)) return false;
  return true;
}

export function fifthYearOptionPlayers(state: GameState, teamId: number): Player[] {
  const out: Player[] = [];
  for (const p of state.players) {
    if (p.teamId !== teamId) continue;
    if (isFifthYearOptionEligible(state, p)) out.push(p);
  }
  return out;
}

/**
 * Fifth-year option tender. Slot split on `draftedPick` using existing
 * `capHit` averages — picks 1–10: top ten at the position (transition-
 * shaped); picks 11–32: 3rd through 20th. Not the exclusive franchise
 * tag (top five or 120%). Pro Bowl escalators omitted; no Pro Bowl flag.
 * See `docs/nfl-reference.md` §4.
 */
export function fifthYearOptionSalary(state: GameState, p: Player): number {
  const lastYear = p.contract ? annualCapHit(p.contract) : LEAGUE_MINIMUM;
  const hits: number[] = [];
  for (const x of state.players) {
    if (x.retired || x.prospect || x.pos !== p.pos || !x.contract) continue;
    const h = annualCapHit(x.contract);
    if (h > 0) hits.push(h);
  }
  hits.sort((a, b) => b - a);
  const pick = p.draftedPick ?? 33;
  const slice = pick <= 10 ? hits.slice(0, 10) : hits.slice(2, 20);
  const avg = slice.length ? Math.round(slice.reduce((a, b) => a + b, 0) / slice.length) : lastYear;
  const ceiling = state.settings?.difficulty && p.teamId !== null
    ? officeExtensionTerms(state,p.teamId,p).apy : Infinity;
  return Math.max(LEAGUE_MINIMUM, Math.min(avg,ceiling));
}

/** Review already added this season to history, so startSeason has shifted
 * by one year. One further growth step prices year five. */
export function optionRoom(state: GameState, teamId: number): number {
  let room = salaryCap(state.season + 1, startSeason(state)) + capCredit(state, teamId);
  if (state.economyVersion === 2) {
    room += unusedCapSpace(state,teamId) - (state.teams[teamId].rolloverDeadPending ?? 0);
  } else if (state.settings?.difficulty) {
    room += capCarryoverBank(unusedCapSpace(state,teamId),teamCap(state,teamId).cap);
  }
  for (const p of state.players) {
    if (p.teamId !== teamId || p.retired || p.prospect) continue;
    room -= nextSeasonCapHit(p.contract);
    if (expiresAtRollover(p.contract))
      room -= Math.round(remainingBonusProration({ ...p.contract!, yearsRemaining: 0 }));
  }
  return room;
}

function recordFifthYearOption(
  state: GameState, teamId: number, playerId: number, pickedUp: boolean
): void {
  if (!state.fifthYearOptions) state.fifthYearOptions = [];
  state.fifthYearOptions.push({ season: state.season, teamId, playerId, pickedUp });
}

/** Pick up the fifth-year option. Appends a guaranteed year-5 at the tender. */
export function applyFifthYearOption(
  state: GameState, teamId: number, playerId: number
): SignResult {
  if (campDeadlinesPassed(state)) return { ok: false, reason: "The fifth-year option window closed before the first preseason game." };
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.retired) return { ok: false, reason: "Player has retired" };
  if (p.teamId !== teamId) return { ok: false, reason: "Player is not on this roster" };
  if (fifthYearOptionDecided(state, playerId)) {
    return { ok: false, reason: "This club has already decided this player's fifth-year option." };
  }
  if (!isFifthYearOptionEligible(state, p) || !p.contract) {
    return { ok: false, reason: "Only a first-rounder entering year 4 of his rookie deal has a fifth-year option." };
  }

  const tender = fifthYearOptionSalary(state, p);
  const available = optionRoom(state, teamId);
  if (tender > available) {
    return { ok: false, reason: `Not enough cap space in year 5. The tender costs ${formatMoney(tender)} against ${formatMoney(available)} projected.` };
  }
  if (teamCap(state, teamId).space < 0 && state.phase !== "offseason-final") {
    return { ok: false, reason: "Not enough cap space. Resolve the current cap violation first." };
  }

  p.contract.years += 1;
  p.contract.yearsRemaining += 1;
  p.contract.baseSalary = [...p.contract.baseSalary, tender];
  delete p.contract.partialGuarantee;
  p.contract.guaranteedYears = p.contract.yearsRemaining;
  // New money: the option year is a raise, so the deal's APY is re-read from
  // what is now left on it (the #310 value left, as before).
  delete p.contract.apy;
  p.contract.apy = estimateSigningApy(p.contract);
  recordFifthYearOption(state, teamId, p.id, true);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} picked up the fifth-year option on ${p.firstName} ${p.lastName} (${p.pos}) — yr 5 / $${(tender / 1e6).toFixed(1)}M`,
  });
  return { ok: true };
}

/** Decline. The 4-year deal runs out as today; he hits FA after year 4. */
export function declineFifthYearOption(
  state: GameState, teamId: number, playerId: number
): SignResult {
  if (campDeadlinesPassed(state)) return { ok: false, reason: "The fifth-year option window closed before the first preseason game." };
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.teamId !== teamId) return { ok: false, reason: "Player is not on this roster" };
  if (fifthYearOptionDecided(state, playerId)) {
    return { ok: false, reason: "This club has already decided this player's fifth-year option." };
  }
  if (!isFifthYearOptionEligible(state, p)) {
    return { ok: false, reason: "Only a first-rounder entering year 4 of his rookie deal has a fifth-year option." };
  }
  recordFifthYearOption(state, teamId, p.id, false);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} declined the fifth-year option on ${p.firstName} ${p.lastName} (${p.pos})`,
  });
  return { ok: true };
}

/**
 * CPU clubs may pick up every eligible R1 they can afford on this
 * window, via evaluate / cap / posture. Rebuild clubs do not add.
 * A club already above ~90% committed next season does not add.
 * User club is skipped.
 */
export function runCpuFifthYearOptions(state: GameState): void {
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    const { posture } = teamOutlook(state, t.id);
    if (posture === "rebuild") continue;
    if (clubAboveCommitHeadroom(state, t.id)) continue;
    const ranked = fifthYearOptionPlayers(state, t.id).slice().sort(
      (a, b) =>
        evaluate(state, t.id, b, posture, POSITION_VALUE[b.pos]) -
        evaluate(state, t.id, a, posture, POSITION_VALUE[a.pos])
    );
    for (const p of ranked) {
      if (evaluate(state, t.id, p, posture, POSITION_VALUE[p.pos]) <= 0) continue;
      // A first-round QB sitting behind a paid starter: the option is a
      // starter's tender, and a backup's is declined.
      if (fifthYearOptionSalary(state, p) > cpuQbPlan(state, t.id, p, p.ovr).ceiling) continue;
      applyFifthYearOption(state, t.id, p.id);
    }
  }
}

export function tagExtensionDecided(state: GameState, playerId: number): boolean {
  return !!state.tagExtensions?.some((e) => e.season === state.season && e.playerId === playerId);
}

/**
 * Tagged this season, still on that club on the 1-year tender.
 * Not a fifth-year option and not an untagged veteran.
 */
export function isTagExtensionEligible(state: GameState, p: Player): boolean {
  if (campDeadlinesPassed(state) || (legacyCampReview(state) && p.teamId !== state.userTeamId)) return false;
  if (p.retired || p.prospect || p.teamId === null || !p.contract) return false;
  if (!isFranchiseTagged(state, p.id)) return false;
  const tag = state.franchiseTags?.find((t) => t.season === state.season && t.playerId === p.id);
  if (!tag || tag.teamId !== p.teamId) return false;
  if (p.contract.years !== 1 || p.contract.yearsRemaining !== 1) return false;
  if (tagExtensionDecided(state, p.id)) return false;
  return true;
}

export function tagExtensionPlayers(state: GameState, teamId: number): Player[] {
  const out: Player[] = [];
  for (const p of state.players) {
    if (p.teamId !== teamId) continue;
    if (isTagExtensionEligible(state, p)) out.push(p);
  }
  return out;
}

/** Multi-year terms for a tagged-player extension. True-OVR negotiatedApy. */
export function tagExtensionTerms(state: GameState, teamId: number, p: Player): { years: number; apy: number } {
  if (state.settings?.difficulty) {
    const terms = officeExtensionTerms(state,teamId,p);
    return {years: terms.years + 1, apy: extensionResponse(state,teamId,p) === "counter"
      ? counterApy(state,teamId,p) : terms.apy};
  }
  return { years: Math.max(2, suggestedYears(p)), apy: negotiatedApy(state, teamId, p, extensionRate(state, teamId)) };
}

function recordTagExtension(
  state: GameState, teamId: number, playerId: number, extended: boolean
): void {
  if (!state.tagExtensions) state.tagExtensions = [];
  state.tagExtensions.push({ season: state.season, teamId, playerId, extended });
}

/** Replace the 1-year tag tender with a multi-year deal. Same cap block as Sign. */
export function applyTagExtension(
  state: GameState, teamId: number, playerId: number, rng: Rng
): SignResult {
  if (campDeadlinesPassed(state)) return { ok: false, reason: "The tag extension window closed before the first preseason game." };
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.retired) return { ok: false, reason: "Player has retired" };
  if (p.teamId !== teamId) return { ok: false, reason: "Player is not on this roster" };
  if (tagExtensionDecided(state, playerId)) {
    return { ok: false, reason: "This club has already decided this player's tag-year extension." };
  }
  if (!isTagExtensionEligible(state, p) || !p.contract) {
    return { ok: false, reason: "Only a tagged player on a 1-year tender can be extended." };
  }

  if (extensionResponse(state,teamId,p) === "market") {
    return {ok:false, reason:p.lastName + " still wants to test free agency. Keep him on the one-year tender."};
  }
  const currentHit = capHit(p.contract);
  const { years: yrs, apy } = tagExtensionTerms(state, teamId, p);
  // Keep the guaranteed tag salary and append only the new years.
  const contract = state.settings?.difficulty ? officeDeal(state,p,yrs-1,apy,false)
    : startContractNow(state, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
  const hit = capHit(contract);
  const cap = teamCap(state, teamId);
  // In legacy saves the extension replaces the tender, so what it costs is the net change.
  // Playtest 2 (2026-12-08) minor 2: a $31.5M extension replacing a $34.9M
  // tender frees $3.44M, but over the cap it was blocked on gross figures.
  // User seat: a deal that does not add to the cap is never blocked, and the
  // block names the net. CPU clubs keep the old test, which is the same
  // arithmetic except for that over-cap saving case.
  const net = hit - currentHit;
  if (teamId === state.userTeamId) {
    if (net > 0 && net > cap.space) {
      const room = Math.max(0, cap.space);
      return {
        ok: false,
        reason: `Not enough cap space. Replacing the $${(currentHit / 1e6).toFixed(1)}M tender, that deal adds $${(net / 1e6).toFixed(2)}M against $${(room / 1e6).toFixed(2)}M of room.`,
      };
    }
  } else if (hit > cap.space + currentHit) {
    return {
      ok: false,
      reason: `Not enough cap space. That deal costs $${(hit / 1e6).toFixed(1)}M against $${((cap.space + currentHit) / 1e6).toFixed(1)}M available.`,
    };
  }

  if (state.settings?.difficulty || state.economyVersion) markExtension(state, contract);
  p.contract = contract;
  recordTagExtension(state, teamId, p.id, true);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} extended ${p.firstName} ${p.lastName} (${p.pos}) — ${state.settings?.difficulty ? (yrs-1) + " new years after the tender" : yrs+"yr"} / $${(apy / 1e6).toFixed(1)}M per year`,
  });
  return { ok: true };
}

/** Skip. He plays the tag year on the 1-year tender. */
export function skipTagExtension(
  state: GameState, teamId: number, playerId: number
): SignResult {
  if (campDeadlinesPassed(state)) return { ok: false, reason: "The tag extension window closed before the first preseason game." };
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.teamId !== teamId) return { ok: false, reason: "Player is not on this roster" };
  if (tagExtensionDecided(state, playerId)) {
    return { ok: false, reason: "This club has already decided this player's tag-year extension." };
  }
  if (!isTagExtensionEligible(state, p)) {
    return { ok: false, reason: "Only a tagged player on a 1-year tender can be extended." };
  }
  recordTagExtension(state, teamId, p.id, false);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} declined to extend ${p.firstName} ${p.lastName} (${p.pos}) — plays the tag year`,
  });
  return { ok: true };
}

/**
 * CPU clubs may extend their own tagged man on this window, via
 * evaluate / cap / posture. Rebuild clubs do not add. A club already
 * above ~90% committed next season does not add. User club is skipped.
 */
export function runCpuTagExtensions(state: GameState, _rng: Rng): void {
  const rng = featureChildRng(state, "tagExtensions");
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    const { posture } = teamOutlook(state, t.id);
    if (posture === "rebuild") continue;
    if (clubAboveCommitHeadroom(state, t.id)) continue;
    const ranked = tagExtensionPlayers(state, t.id).slice().sort(
      (a, b) =>
        evaluate(state, t.id, b, posture, POSITION_VALUE[b.pos]) -
        evaluate(state, t.id, a, posture, POSITION_VALUE[a.pos])
    );
    for (const p of ranked) {
      if (evaluate(state, t.id, p, posture, POSITION_VALUE[p.pos]) <= 0) continue;
      applyTagExtension(state, t.id, p.id, rng);
    }
  }
}

/** The CPU has evaluated its candidates at camp entry. Record passes
 * without adding transaction news or drawing another negotiation. */
export function closeCpuCampDecisions(state: GameState): void {
  for (const club of state.teams) {
    if (club.id === state.userTeamId) continue;
    for (const p of fifthYearOptionPlayers(state,club.id)) recordFifthYearOption(state,club.id,p.id,false);
    for (const p of tagExtensionPlayers(state,club.id)) recordTagExtension(state,club.id,p.id,false);
  }
}

/** Roll every contract forward one season. Returns players who hit free agency. */
export function expireContracts(state: GameState): Player[] {
  const expiring: Player[] = [];

  for (const p of state.players) {
    if (p.retired || p.prospect || !p.contract) continue;
    if (isFranchiseTagged(state, p.id)) continue;
    // A playoff signing starts now: this roll is its first league year.
    if (p.contract.startsNextLeagueYear) {
      delete p.contract.startsNextLeagueYear;
      // A postseason promotion settled the previous squad deal through week 18.
      // The active contract starts with a full year of unpaid base.
      if (state.economyVersion === 2) delete p.contract.weeksBefore;
      continue;
    }

    // A CPU club keeps a drafted man from its practice squad for next season
    // on the league's reserve/future contract, a one-year deal at the minimum
    // signed when the season ends (playtest 3 round 2). A squad deal is one
    // year (Article 33); before it existed a stashed rookie kept his rookie
    // deal, and without this he walked each spring, which cut the drafted
    // roster-survival rates (`careers.survivalMae`). Only a drafted man inside
    // his rookie window (`ROOKIE_WINDOW_SEASONS`): re-signing every squad man
    // filled CPU rosters before free agency and cut CPU signings by two
    // thirds. The user's club re-signs its own.
    if (p.teamId !== null && p.teamId !== state.userTeamId && p.status === "ps"
      && isPracticeSquadContract(p.contract) && p.contract.yearsRemaining <= 1
      && p.draftedRound != null && p.draftClassSeason != null
      && state.season - p.draftClassSeason < ROOKIE_WINDOW_SEASONS) {
      p.contract = {
        years: 1, yearsRemaining: 1, baseSalary: [LEAGUE_MINIMUM], signingBonus: 0, bonusProrationYears: 0,
        signedSeason: state.season, guaranteedYears: 0, apy: LEAGUE_MINIMUM,
      };
      // Reserve/future players still cost their full minimum. Keep them
      // off the active 53 until the expanded draft roster opens.
      if (state.economyVersion === 2) p.status = "future";
      else delete p.status;
      continue;
    }

    p.contract.yearsRemaining -= 1;
    p.contract.baseSalary = p.contract.baseSalary.slice(1);
    if (p.contract.weeksBefore !== undefined) delete p.contract.weeksBefore;
    // bonusProrationYears is the TERM of the proration, fixed at signing. How
    // much of it is left is derived from `years - yearsRemaining`; decrementing
    // it here made the annual bonus charge grow every season.
    if (!p.contract.guaranteedYears) delete p.contract.partialGuarantee;
    p.contract.guaranteedYears = Math.max(0, p.contract.guaranteedYears - 1);

    if (p.contract.yearsRemaining <= 0 || p.contract.baseSalary.length === 0) {
      const leftover = remainingBonusProration(p.contract);
      const teamId = p.teamId;
      if (teamId !== null && leftover > 0) postCharge(state,teamId,"dead",leftover,p.id,"expiry");
      p.contract = null;
      if (teamId !== null) {
        expiring.push(p);
        p.teamId = null;
        rosterMoved(state);
        clearRosterSlot(p);
      }
    }
  }

  return expiring;
}

export interface CutResult {
  ok: boolean;
  reason?: string;
  dead: number;
  savings: number;
}

/**
 * A club cannot make a move that leaves it over the cap. A cut that saves
 * room is always allowed (it is how a club over the cap gets back under);
 * one whose dead money exceeds his hit must fit the room left once he is off
 * the books. Prices the worst case: he clears, and the bonus and the
 * guarantee both land here. docs/waiver-clearing-design-2026-10-23.md
 */
export function cutAffordable(state: GameState, p: Player): boolean {
  if (p.teamId === null || !p.contract) return true;
  const savings = state.economyVersion === 2 || state.settings?.difficulty && p.teamId === state.userTeamId
    ? releaseRoom(state,p) : capHit(p.contract) - deadMoney(p.contract);
  return savings >= 0 || teamCap(state, p.teamId).space + savings >= 0;
}

/** Why the user cannot cut him, or null. */
export function cutRefusal(state: GameState, p: Player): string | null {
  if (cutAffordable(state, p)) return null;
  const room = teamCap(state, p.teamId!).space + (state.settings?.difficulty && p.teamId === state.userTeamId
    ? releaseRoom(state,p) + releaseDead(state,p.contract) : capHit(p.contract));
  return `Cutting him costs ${formatMoney(releaseDead(state,p.contract))} of dead money, and you would have ` +
    `${formatMoney(Math.max(0, room))} of room. Clear cap space first.`;
}

/**
 * Waiving him frees no room: bonus and guarantee together are at least his
 * hit. The club pays the same or more to have him gone, so he is not the
 * surplus body while anybody else is.
 */
export function cutFreesNothing(p: Player): boolean {
  if (!p.contract) return false;
  const dead = deadMoney(p.contract);
  return dead > 0 && capHit(p.contract) - dead <= 0;
}

/**
 * The first player in `sorted` (worst first) whose cut frees room, else the
 * first the club can afford to cut, else the first.
 */
function firstAffordable(state: GameState, sorted: Player[]): Player | undefined {
  return sorted.find((p) => !cutFreesNothing(p) && cutAffordable(state, p))
    ?? sorted.find((p) => cutAffordable(state, p)) ?? sorted[0];
}

export function juneDesignation(state: GameState,p: Player) {
  const c = p.contract;
  if (state.economyVersion !== 2 || p.teamId === null || !c || state.season + 1 === 2030 ||
      !["offseason-fa","offseason-draft"].includes(state.phase) ||
      (state.teams[p.teamId].juneHolds?.length ?? 0) >= 2 ||
      c.cashYear === state.season+1 || c.extensionWindow?.season === state.season && c.extensionWindow.offseason ||
      c.conversions?.some(b => b.season === state.season+1)) return null;
  const {now,deferred} = departureBonus(state,c,true);
  if (!deferred || !cutAffordableForJune(state,p,c,deferred)) return null;
  return {playerId:p.id,hit:capHit(c),bonus:now,deferred,exempt:campCharge(state,p,c).exempt};
}

function cutAffordableForJune(state: GameState,p: Player,c: Contract,deferred: number) {
  const room = teamCap(state,p.teamId!).space;
  return room >= 0 && room + releaseRoom(state,p) + deferred >= 0;
}

export function openJuneWindow(state: GameState): void {
  for (const t of state.teams) {
    if (!t.juneHolds) continue;
    for (const h of t.juneHolds) {
      postCharge(state,t.id,"dead",h.bonus,h.playerId,"cut");
      postCharge(state,t.id,"rollover",h.deferred,h.playerId,"cut");
    }
    delete t.juneHolds;
  }
}

export function cutPlayer(state: GameState, playerId: number, designate = false): CutResult {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player", dead: 0, savings: 0 };
  if (p.teamId === null) return { ok: false, reason: "Player is not on a roster", dead: 0, savings: 0 };

  const teamId = p.teamId;
  const hold = designate ? juneDesignation(state,p) : null;
  if (designate && !hold) return {ok:false,reason:"June designation unavailable.",dead:0,savings:0};
  if (p.contract) recordDeparture(state,teamId,p.contract);
  // The weeks he was paid here stay here; whoever is next starts at this week.
  settlePaidWeeks(state, p, teamId);
  const split = departureBonus(state,p.contract);
  const dead = hold ? hold.hit : deadMoney(p.contract) - split.deferred;
  const savings = capHit(p.contract) - dead;

  // The unamortized signing bonus accelerates on the waiving club now,
  // claimed or not (CBA Art. 13 §6(b)(ii)), the same split a trade makes.
  // A claiming club takes base and guarantee; if he clears, the guarantee
  // lands here too (`stashOrFreeAgent`).
  // docs/waiver-clearing-design-2026-10-23.md
  if (p.contract) {
    if (hold) (state.teams[teamId].juneHolds ??= []).push(hold);
    else {
      postCharge(state,teamId,"dead",split.now,p.id,"cut");
      postCharge(state,teamId,"rollover",split.deferred,p.id,"cut");
    }
    p.contract = { ...stampApy(p.contract), signingBonus: 0, bonusProrationYears: 0, conversions: undefined };
  }

  p.teamId = null;
  rosterMoved(state);
  p.waivedSeason = state.season;
  clearRosterSlot(p);
  if (!state.waivers) state.waivers = [];
  if (!state.waivers.some((w) => w.playerId === p.id)) {
    state.waivers.push({ playerId: p.id, originalTeamId: teamId, bookedAtCut: true });
  }

  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} waived ${p.firstName} ${p.lastName} (${p.pos})`,
    cut: true,
    playerId: p.id,
  });

  return { ok: true, dead, savings };
}

export interface SignResult {
  ok: boolean;
  reason?: string;
}

export function pendingOffers(state: GameState, id: number): number {
  if (state.phase !== "offseason-fa" || id !== state.userTeamId || !state.fa) return 0;
  const {liveBids,bidCapHit} = require("./freeAgency") as typeof import("./freeAgency");
  return liveBids(state).reduce((sum,b) => sum + (b.teamId === id ? bidCapHit(state,b) : 0),0);
}

/**
 * Sign a free agent. Enforced server-side of the UI, not just in it: roster
 * limit, cap space and the player's own willingness are all checked here so no
 * screen can bypass them.
 */
export function signPlayer(
  state: GameState, playerId: number, teamId: number, years: number, apy: number, rng: Rng
): SignResult {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (state.phase === "offseason-fa" && !state.fa?.complete)
    return {ok:false,reason:"Place a bid while free agency is open."};
  if (p.prospect) return {ok:false,reason:"Draft prospects cannot sign as free agents."};
  if (!Number.isFinite(apy) || apy <= 0 || !Number.isFinite(years)) return {ok:false,reason:"Invalid offer."};
  if (p.retired) return { ok: false, reason: "Player has retired" };
  if (p.teamId !== null) return { ok: false, reason: "Player is already under contract" };
  if (isOnWaivers(state, p.id)) return { ok: false, reason: "Player is on waivers." };
  const hold = rosterLimit(state.phase);
  if (rosterCount(state, teamId) >= hold) {
    return { ok: false, reason: `Roster is full (${hold}). Release someone first.` };
  }

  const yrs = clamp(Math.round(years), 1, 6);
  const offer = Math.max(LEAGUE_MINIMUM, Math.round(apy));

  const floor = minimumAcceptableApy(state, p);
  if (offer < floor) {
    return { ok: false, reason: `${p.lastName} wants at least ${formatFloor(floor)} per year.` };
  }

  const contract = startDealFor(state, teamId, freeAgentContract(state,p,rng,offer,yrs));
  const gross = signingHit(state, contract);
  const hit = top51Applies(state.phase) && (state.economyVersion===2 || state.settings?.difficulty && teamId===state.userTeamId)
    ? -changeInRoom(state,teamId,p,contract) : gross;
  const room = signingRoom(state, teamId);
  if (state.economyVersion === 2 && hit > 0) {
    const reserve = projectedRookieBill(state,teamId).bill + pendingOffers(state,teamId);
    if (reserve && hit > room - reserve) return {ok:false,reason:`Keep ${formatMoney(reserve)} available for draft picks and outstanding offers.`};
  }
  if (hit > room) {
    return {
      ok: false,
      reason: `Not enough cap space. That deal costs $${(hit / 1e6).toFixed(1)}M against $${(room / 1e6).toFixed(1)}M available.`,
    };
  }

  p.teamId = teamId;
  rosterMoved(state);
  assignJerseyOnJoin(state, p);
  p.contract = contract;
  clearRosterSlot(p);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} signed ${p.firstName} ${p.lastName} (${p.pos}) — ${yrs}yr / $${(offer / 1e6).toFixed(1)}M per year`,
  });
  return { ok: true };
}

/** Only unsigned minimum-market players will take a reserve deal. */
export function practiceMarketOpen(state: GameState): boolean {
  return state.phase === "preseason" || state.phase === "regular" || state.phase === "playoffs";
}

export function practiceCandidate(state: GameState, p: Player): boolean {
  return practiceMarketOpen(state) && p.teamId === null && !p.retired && !p.prospect
    && !isOnWaivers(state, p.id) && veteranAsk(state,p,believedOvr(state,state.userTeamId,p)) <= LEAGUE_MINIMUM
    && practiceSquadEligible(state, p, state.userTeamId);
}

export function signPracticeFreeAgent(state: GameState, playerId: number): SignResult {
  const p = state.players.find(x => x.id === playerId);
  const id = state.userTeamId;
  if (!p || !practiceCandidate(state, p)) return { ok: false, reason: "Unavailable for a practice-squad deal." };
  if (practiceSquadCount(state, id) >= PRACTICE_SQUAD_LIMIT) return { ok: false, reason: "Practice squad full." };
  const contract = practiceSquadContract(state, p);
  if (capHit(contract) > teamCap(state, id).space) return { ok: false, reason: "Not enough cap space for the practice-squad deal." };
  if (!hasFreeJersey(state, id, p)) return { ok: false, reason: "No available jersey number." };
  addPracticePlayer(state,id,p,contract);
  return { ok: true };
}

function addPracticePlayer(state: GameState, id: number, p: Player, contract: Contract): void {
  clearRosterSlot(p);
  p.teamId = id;
  p.contract = contract;
  p.status = "ps";
  rosterMoved(state);
  assignJerseyOnJoin(state, p);
  pushLog(state, { season: state.season, week: state.week, kind: "transaction",
    text: state.teams[id].abbr + " signed " + p.firstName + " " + p.lastName + " to the practice squad." });
}

// Refill from cleared minimum-market players only. Give thin rooms first
// choice and spread signings across positions before doubling up.
export function replenishCpuSquads(state: GameState): void {
  if (state.economyVersion !== 2 || !practiceMarketOpen(state)) return;
  const clubs = state.teams.filter(t => t.id !== state.userTeamId &&
    practiceSquadCount(state,t.id) < PRACTICE_SQUAD_LIMIT);
  if (!clubs.length) return;
  const available = state.players.filter(p => p.teamId === null && !p.retired && !p.prospect &&
    !p.injuryWeeks && !isOnWaivers(state,p.id) && trueAskingPrice(state,p) <= LEAGUE_MINIMUM)
    .sort((a,b) => b.ovr-a.ovr || a.age-b.age || a.id-b.id);
  for (const {id} of clubs) {
    const roster = teamRoster(state,id);
    const counts = activeAt(roster.filter(p => p.status === "ps"));
    const depth = activeAt(roster.filter(p => isActiveRoster(p) && !p.injuryWeeks));
    let slots = PRACTICE_SQUAD_LIMIT - practiceSquadCount(state,id);
    let room = teamCap(state,id,true).space;
    const rate = capHit(practiceSquadContract(state));
    // Rebuild at cutdown. During the season defer salary only when the
    // squad has fallen below half strength and there are actual candidates.
    const depleted = slots > PRACTICE_SQUAD_LIMIT / (state.phase === "preseason" ? 4 : 2);
    if (depleted && room < slots * rate && hasFreeJersey(state,id) &&
        available.some(p => p.teamId === null && practiceSquadEligible(state,p,id))) {
      const option = roster.filter(isActiveRoster)
        .map(p => ({p, quote:restructurePreview(state,id,p)}))
        .filter(x => x.quote.ok && x.quote.savings + room >= slots * rate)
        .sort((a,b) => a.quote.savings-b.quote.savings)[0];
      if (option && applyRestructure(state,id,option.p.id).ok) room = teamCap(state,id,true).space;
    }
    while (slots-- > 0 && room >= rate && hasFreeJersey(state,id)) {
      const priority = (pos: Position) => (counts.get(pos) ?? 0)*10 +
        ((depth.get(pos) ?? 0) - POSITION_MIN[pos]) + (pos === "K" || pos === "P" ? 5 : 0);
      let best: Player | undefined;
      for (const p of available) {
        if (p.teamId !== null || (best && priority(p.pos) >= priority(best.pos))) continue;
        if (!practiceSquadEligible(state,p,id) || capHit(practiceSquadContract(state,p)) > room) continue;
        best = p;
      }
      if (!best) break;
      addPracticePlayer(state,id,best,practiceSquadContract(state,best));
      room -= capHit(best.contract);
      counts.set(best.pos,(counts.get(best.pos) ?? 0)+1);
    }
  }
}

/** Share of his asking price below which a free agent will not listen. */
export const FA_ASKING_FLOOR = 0.92;

/** The service band at signing, scaled to the first payable league year. */
export function freeAgentMinimum(state: GameState, p: Player): number {
  if (state.economyVersion !== 2 || !p.yearsPro) return LEAGUE_MINIMUM;
  const season = state.season + Number(state.phase === "playoffs" ||
    (state.phase.startsWith("offseason-") && state.phase !== "offseason-recap"));
  return Math.round(veteranMinimum(p.yearsPro) * salaryCap(season,startSeason(state)) / salaryCap(0,0));
}

export function freeAgentContract(state: GameState, p: Player, rng: Rng, apy: number, years: number) {
  return leagueContract(state,rng,apy,years,state.season,defaultGuaranteedYears(apy,years),
    false,undefined,freeAgentMinimum(state,p));
}

export function minimumAcceptableApy(state: GameState, p: Player): number {
  return Math.max(freeAgentMinimum(state,p), Math.ceil(askingPrice(state, p) * FA_ASKING_FLOOR));
}

/**
 * A floor for a refusal message, rounded UP to the shown precision ($10K, or
 * $1K under $1M), so offering the quoted figure is always accepted.
 * (`formatMoney` rounds to the nearest $100K above $10M: a $9.05M ask read
 * "$9.1M" while $8.35M was accepted.)
 */
export function formatFloor(v: number): string {
  if (v >= 1_000_000) return `$${(Math.ceil(v / 10_000) / 100).toFixed(2)}M`;
  return `$${Math.ceil(v / 1_000)}K`;
}

/** True-OVR market. CPU / trades / 2-arg rostered callers stay here so the parent stream cannot move. */
function veteranAsk(state: GameState, p: Player, rating: number): number {
  const ask = marketApy(rating,p.pos,p.age,state.season,startSeason(state),state.economyVersion);
  if (state.economyVersion !== 2 || !state.veteranPremium || ask === LEAGUE_MINIMUM) return ask;
  const cap = salaryCap(state.season,startSeason(state));
  const ceiling = Math.min(positionalCeiling(p.pos,p.age,cap),cap * MAX_CONTRACT_SHARE);
  return Math.round(Math.min(ceiling,ask * (1 + state.veteranPremium)));
}

function trueAskingPrice(state: GameState, p: Player): number {
  return veteranAsk(state,p,p.ovr);
}

/** What this club believes a veteran is worth. Own-roster men are known (same as `cpuVeteranView`). */
function believedOvr(state: GameState, teamId: number, p: Player): number {
  if (!p.prospect && p.teamId === teamId) return p.ovr;
  return cpuVeteranView(state, teamId, p).ovr;
}

/**
 * What this player expects per year on the open market.
 *
 * Two-arg, rostered: true OVR — `trades.ts` / `verify` / CPU own-men stay
 * stream-stable. Two-arg, street FA: the user's veteran belief, so the FA
 * board cannot invert true OVR from the ask. Pass `forTeamId` for that
 * club's belief (own roster = truth). CPU `negotiatedApy` stays on truth.
 */
export function askingPrice(state: GameState, p: Player, forTeamId?: number): number {
  if (forTeamId === undefined && p.teamId !== null) return trueAskingPrice(state, p);
  const club = forTeamId ?? state.userTeamId;
  const ask = veteranAsk(state,p,believedOvr(state,club,p));
  return p.teamId === null && !p.prospect ? Math.max(ask,freeAgentMinimum(state,p)) : ask;
}

/**
 * The most any one contract may charge against the cap.
 *
 * `marketApy` already saturates near 26% for a quarterback, but clubs then
 * apply premiums on top — eagerness in free agency, a loyalty bump on their own
 * players, an overpay to clear the spending floor — and those stacked back over
 * the line. This is the backstop: no negotiation, for any reason, produces a
 * deal worth more than a quarter of the cap.
 */
export { MAX_CONTRACT_SHARE } from "../types";

/*
 * KNOWN OPEN: `drift.ts` reports a peak single-season cap hit of 30% against a
 * 28% guard, in 1 season of 20. It is NOT this ceiling leaking — dropping it to
 * 0.22 changed the peak by exactly nothing, so the offending contract's AVERAGE
 * is already well inside the limit. The peak comes from `makeContract`'s salary
 * profile: base salaries are back-loaded and the prorated signing bonus rides
 * on top, so a late year of a long deal can charge ~1.4x the APY.
 *
 * That was always true (the guard read 26% before the development work) and the
 * bigger spread in player quality simply pushed one deal over the line. The fix
 * belongs in the salary profile, not in this constant.
 */

/**
 * Premium over a price that has already saturated. Matt SIGNED 2026-10-14.
 * 1.10× the positional ceiling, then MAX_CONTRACT_SHARE (0.22) outside that.
 */
const PREMIUM_OVER_CEILING = 1.10;

function apyFromAsk(state: GameState, teamId: number, p: Player, ask: number, premium: number): number {
  const cap = teamCap(state, teamId).cap;
  const outer = Math.round(cap * MAX_CONTRACT_SHARE);
  const premiumCeiling = Math.round(positionalCeiling(p.pos, p.age, cap) * PREMIUM_OVER_CEILING);
  return Math.max(
    LEAGUE_MINIMUM,
    Math.min(Math.round(ask * premium), premiumCeiling, outer)
  );
}

/**
 * Asking price with a club-specific premium, held under the hard ceiling.
 *
 * Stays on true OVR. Flipping this onto belief moves the FA parent stream
 * (`freeAgency.ts` early-continues and `offerScore` draw counts). The desk
 * uses `beliefNegotiatedApy`.
 */
export function negotiatedApy(
  state: GameState, teamId: number, p: Player, premium: number
): number {
  return apyFromAsk(state, teamId, p, trueAskingPrice(state, p), premium);
}

/** Same ceiling as `negotiatedApy`, priced on this club's veteran belief. */
export function beliefNegotiatedApy(
  state: GameState, teamId: number, p: Player, premium: number
): number {
  return apyFromAsk(state, teamId, p, askingPrice(state, p, teamId), premium);
}

function yearsForAgeAndOvr(age: number, ovr: number): number {
  if (age >= 33) return 1;
  if (age >= 30) return 2;
  if (ovr >= 80) return 5;
  if (ovr >= 72) return 4;
  return 3;
}

/** Cost of losing a starter after the season. Count only teammates
 * already under contract next year. A guard behind two locked-in
 * starters has a different market inside the club than its only tackle. */
export function renewalPriority(p: Player, returning: Player[], posture: Posture, bias: number) {
  const next = returning.filter(q => q.id !== p.id && q.pos === p.pos && !q.retired)
    .sort((a,b) => b.ovr-a.ovr)[STARTERS[p.pos]-1];
  const grade = presentedOvr(p.pos,p.ovr);
  const gap = clamp(grade - (next ? presentedOvr(p.pos,next.ovr) : 58), -10, 16);
  const horizon = posture === "rebuild" ? 1 : posture === "retool" ? .5 : 0;
  const runway = clamp(26-p.age,-3,3) * horizon;
  return grade + gap * .7 + runway + (bias-1)*6;
}

/** Keep established starters before their walk year. Reserve room for
 * next year's class and replacements without assuming another rollover.
 * The contract office appends new years and leaves current pay intact. */
export function retainCpuStarters(state: GameState, id: number,
  observe?: (p: Player, reason: string, budget: number, apy?: number) => void): void {
  if (state.economyVersion !== 2 || id === state.userTeamId || state.phase !== "preseason") return;
  const team = state.teams[id];
  const roster = teamRoster(state, id);
  const nextCap = salaryCap(state.season + 1, startSeason(state));
  const signed = roster.filter(p => nextSeasonCapHit(p.contract) > 0);
  let available = nextCap * .87 - signed.reduce((s,p) => s + nextSeasonCapHit(p.contract), 0)
    - Math.max(0, ROSTER_LIMIT - signed.length) * LEAGUE_MINIMUM;
  const candidates = roster.filter(p => {
    const c = p.contract;
    if (!c || c.yearsRemaining !== 1 || c.signedSeason >= state.season || c.voidYears ||
        !isActiveRoster(p) || p.injuryWeeks) return false;
    const skip = (reason: string) => { observe?.(p,reason,available); return false; };
    const last = p.stats.find(l => l.season === state.season - 1);
    // A productive QB can earn another bridge even after the usual age
    // cutoff. He still has to hold the job and clear the succession plan.
    if (p.age > 33 && !(p.pos === "QB" && last && last.passAtt >= 400 &&
        last.passYds >= 3000 && p.ovr >= 70)) return skip("age");
    if (presentedOvr(p.pos,p.ovr) < 60) return skip("grade");
    if (!isOfficeExtensionEligible(state,p)) return skip("ineligible");
    if (wantsRoleOnMarket(state,p)) return skip("role");
    if (!last || last.teamId !== id) return skip("no prior club season");
    // Consider a proven QB2 only behind a returning starter and when
    // another signed reserve cannot provide comparable cover.
    if (p.pos === "QB" && team.depthChart.QB[1] === p.id && p.ovr >= 65 &&
        last.passAtt > 0 && last.passAtt < 200 && p.age <= 33 &&
        signed.some(q => q.id === team.depthChart.QB[0] && q.ovr > p.ovr) &&
        !signed.some(q => q.pos === "QB" && q.id !== team.depthChart.QB[0] && q.ovr >= p.ovr-2))
      return true;
    if (last.gamesStarted < 8 || !team.depthChart[p.pos].slice(0,STARTERS[p.pos]).includes(p.id))
      return skip("not established starter");
    return true;
  });
  if (!candidates.length) return;
  const {posture} = teamOutlook(state,id);
  const office = frontOffice(state,id);
  const priority = (p: Player) => renewalPriority(p,signed,posture,office.posBias[p.pos] ?? 1);
  const cap = teamCap(state, id);
  const surplus = Math.min(cap.space, cap.carryover) / cap.cap;
  let extended = 0;
  while (candidates.length) {
    candidates.sort((a,b) => priority(b)-priority(a) || a.id-b.id);
    const p = candidates.shift()!;
    const decline = (reason: string, price?: number) => observe?.(p,reason,available,price);
    // A successor already better than the incumbent can take the job.
    if (p.pos !== "QB") {
      const returning = signed.filter(q=>q.pos===p.pos).sort((a,b)=>b.ovr-a.ovr)[STARTERS[p.pos]-1];
      if (returning && returning.ovr >= p.ovr) { decline("successor"); continue; }
      // A short bridge should protect an exposed job. Avoid tying up
      // future room when a younger replacement is already close.
      if (p.age >= 30 && p.pos !== "K" && p.pos !== "P") {
        const floor = posture === "contend" ? 72 : posture === "retool" ? 74 : 77;
        if (p.ovr < floor || (returning && returning.age < 30 && returning.ovr >= p.ovr-4)) { decline("bridge"); continue; }
      }
    }
    const {years,apy: offer} = officeExtensionTerms(state,id,p);
    // Match a starter's asking price for a flat extension when the club
    // has banked room. This avoids pushing pay into the last years.
    const flat = surplus > .08;
    const response = extensionResponse(state,id,p);
    if (response === "market") { decline("market",offer); continue; }
    const apy = flat ? Math.max(offer, extensionAskingApy(state,id,p))
      : response === "counter" ? counterApy(state,id,p) : offer;
    const plan = cpuQbPlan(state,id,p,p.ovr);
    if (!years || apy > available) { decline("budget",apy); continue; }
    if (apy > plan.ceiling || plan.moveOn) { decline("QB plan",apy); continue; }
    if (!applyOfficeExtension(state,id,p.id,apy,flat).ok) { decline("rejected",apy); continue; }
    observe?.(p,"signed",available,apy);
    signed.push(p);
    available -= nextSeasonCapHit(p.contract);
    if (++extended === 3) {
      if (observe) for (const q of candidates) observe(q,"club limit",available);
      break;
    }
  }
}

/** Reasonable contract length for a player of this age and true overall. Sim paths stay here. */
/** Observed 2020–25 UFA one-year shares by APY as a fraction of cap.
 * A stable player/club draw keeps refreshed offers consistent. */
export function marketTerm(state: GameState, id: number, p: Player, apy: number, usual: number): number {
  if (state.economyVersion !== 2 || p.yearsPro < 4) return usual;
  // Preserve a proven contributor when the club has room for continuity.
  // Street depth and older players still use the ordinary UFA distribution.
  if (id !== state.userTeamId && p.age <= 29 && p.ovr >= 67 && usual >= 2 &&
      p.stats.some(l => l.season === state.season && l.snaps >= 400)) {
    const cap = teamCap(state, id);
    if (cap.space > cap.cap * .15 && cap.carryover > cap.cap * .05)
      return Math.min(usual, p.ovr >= 75 ? 4 : 2);
  }
  const share = apy / salaryCap(state.season,startSeason(state));
  const rate = share < 0.01 ? 0.93 : share < 0.05 ? 0.41 : 0.061;
  const draw = new Rng(Math.imul(p.id,0x9e3779b1) ^ Math.imul(id+1,0x85ebca6b) ^ state.season);
  if (draw.chance(rate)) return 1;
  if (share < 0.01) return 2;
  return clamp(usual,2,share < 0.05 ? 3 : 6);
}

export function suggestedYears(p: Player): number {
  return yearsForAgeAndOvr(p.age, p.ovr);
}

/**
 * FA desk "Sug. Yrs". A street free agent follows this club's veteran belief.
 * `suggestedYears` and `negotiatedApy` stay on true overall so the sim stream does not move.
 */
export function deskSuggestedYears(state: GameState, p: Player): number {
  return marketTerm(state,state.userTeamId,p,askingPrice(state,p),yearsForAgeAndOvr(p.age, believedOvr(state,state.userTeamId,p)));
}

// ---------------------------------------------------------------------------
// Contract office — user extend / restructure on /finances
// ---------------------------------------------------------------------------

/**
 * Child stream keyed (seed, season, week, 'contractOffice').
 * Same mix as coaches / psychology / owner — a distinct key, not the
 * coaches stream. Does not read or write `state.rngState`.
 */
export function contractOfficeChildRng(state: GameState): Rng {
  let h = state.seed >>> 0;
  h = Math.imul(h ^ state.season, 0x9e3779b9);
  h = Math.imul(h ^ (state.week + 1), 0x85ebca6b);
  const tag = "contractOffice";
  for (let i = 0; i < tag.length; i++) h = Math.imul(h ^ tag.charCodeAt(i), 0xc2b2ae35);
  return new Rng((h >>> 0) || 0x9e3779b9);
}

function remainingBonus(c: NonNullable<Player["contract"]>): number {
  return remainingBonusProration(c);
}

/** The clock follows the original agreement, including a trade or claim.
 * Older saves did not stamp the origin. Only infer it on the class-year deal. */
export function rookieLock(state: GameState, p: Player): string | null {
  const c = p.contract;
  if (!c || !state.economyVersion) return null;
  const origin = c.rookieOrigin ?? (p.draftClassSeason !== null && c.signedSeason === p.draftClassSeason
    ? (p.draftedRound !== null && c.years === 4 ? "draft" :
      p.draftedRound === null && c.years === 3 && c.apy === LEAGUE_MINIMUM ? "udfa" : null) : null);
  if (!origin) return null;
  const required = origin === "draft" ? 3 : 2;
  // Progression increments service between recap and the tag desk.
  const finished = state.phase === "playoffs" || state.phase === "offseason-recap" ||
    (state.phase === "regular" && regularWeeksPaid(state) === REGULAR_SEASON_WEEKS);
  return p.yearsPro + Number(finished) >= required ? null :
    `Rookie contract locked until the end of regular season ${required}.`;
}

function markExtension(state: GameState, deal: Contract) {
  deal.extensionWindow = {season:state.season, week:state.week,
    offseason:state.phase.startsWith("offseason"), leagueYear:financialYear(state)};
}

// A tender is recorded in the closing season. After rollover, its
// restriction follows the player even if he changes clubs.
function lockedTender(state: GameState, p: Player): boolean {
  const c = p.contract;
  if (!c || c.years !== 1) return false;
  const season = state.phase.startsWith("offseason") ? state.season : state.season - 1;
  return c.signedSeason === season && !!state.franchiseTags?.some(t => t.playerId === p.id && t.season === season);
}

/** One extension per league year. Old saves only recorded the trade window. */
export function extensionLock(state: GameState, p: Player): string | null {
  if (lockedTender(state,p)) return campDeadlinesPassed(state)
    ? "The tagged player must finish the season on his one-year tender."
    : "Review the tagged player on the Hub before the first preseason game.";
  const lock = p.contract?.extensionWindow;
  if (lock) {
    const year = lock.leagueYear ?? lock.season + Number(lock.offseason);
    if (year >= financialYear(state)) return `Already extended. Negotiations reopen in the ${year+1} league year.`;
  }
  return rookieLock(state,p);
}

/** Tagged 1-year tender stays on the Hub July 15 desk. */
export function isOfficeExtensionEligible(state: GameState, p: Player): boolean {
  if (p.retired || p.prospect || p.teamId === null || !p.contract) return false;
  if (extensionLock(state,p)) return false;
  if (isTagExtensionEligible(state, p) || (state.settings?.difficulty && isFranchiseTagged(state,p.id) &&
      p.contract.years === 1)) return false;
  return p.contract.yearsRemaining >= 1 && (!keepsExistingDeal(state,p) || p.contract.yearsRemaining < 6);
}

/**
 * Premium Meet asking pays over the club's market number.
 * A player can counter between the two prices, or decline to negotiate.
 */
export const EXTENSION_ASK_PREMIUM = 1.08;

function extensionRate(state: GameState, teamId: number) {
  return teamId === state.userTeamId ? factor(state, "contract") : 1;
}

/** A tag-window free agent has finished his deal. Active players in
 * preset leagues negotiate new money only, after the signed seasons. */
export function keepsExistingDeal(state: GameState, p: Player): boolean {
  return !!(state.economyVersion || state.settings?.difficulty) && !!p.contract &&
    !(state.phase === "offseason-tag" && expiresAtRollover(p.contract) && !isFranchiseTagged(state,p.id));
}

/** Price the first new season, not the last year of the old deal.
 * Starters have an outside market, especially if they are still developing. */
function extensionPremium(state: GameState, teamId: number, p: Player): number {
  const rate = extensionRate(state,teamId);
  if (!state.settings?.difficulty) return rate;
  const rating = presentedOvr(p.pos,p.ovr);
  const demand = clamp((rating-70)/15,0,1);
  const wait = keepsExistingDeal(state,p) ? p.contract!.yearsRemaining : 0;
  const growth = salaryCap(state.season + wait,startSeason(state)) / teamCap(state,teamId).cap;
  return rate * growth * (1 + demand * 0.16 + (p.age <= 25 && wait > 0 ? 0.06 : 0));
}

/** Leverage affects the negotiation, never the underlying market quote.
 * Use facts visible to the incumbent GM. No extra roll on reopening. */
export function extensionLeverage(state: GameState, _teamId: number, p: Player) {
  const left = p.contract?.yearsRemaining ?? 0;
  // Combine stints across clubs. Keep last year's role until four games
  // provide a current sample, including during camp and after a trade.
  let games = 0, starts = 0, previousGames = 0, previousStarts = 0;
  for (const line of p.stats) {
    if (line.season === state.season) {
      games += line.games;
      starts += line.gamesStarted;
    } else if (line.season === state.season-1) {
      previousGames += line.games;
      previousStarts += line.gamesStarted;
    }
  }
  // The opening franchise stores the simulated year outside career totals.
  if (!previousGames && p.priorSeason?.season === state.season - 1) {
    previousGames = p.priorSeason.games;
    previousStarts = p.priorSeason.gamesStarted;
  }
  if (games < 4) {
    games = previousGames;
    starts = previousStarts;
  }
  const starter = games >= 4 && starts * 2 >= games;
  const nearMarket = left <= 1;
  const prime = p.age + left <= (p.pos === "RB" ? 28 : p.pos === "QB" ? 34 : 30);
  const quality = clamp((presentedOvr(p.pos,p.ovr)-65)/25,0,1);
  const level = clamp(.35 * quality + (starter ? .25 : 0) +
    (nearMarket ? .25 : left === 2 ? .12 : 0) + (prime ? .15 : 0),0,1);
  return {
    spread: .03 + level * .09,
    counterShare: .28 + level * .48,
    factors: [starter ? "Established starter" : games >= 4 ? "Reserve usage" : "Limited playing history", nearMarket ? "Final year" : "Multiple years left",
      prime ? "Prime earning years" : "Age at renewal"].join(" · "),
  };
}

// Signed 2020–25 extension medians, see docs/nfl-reference.md § Section 1.
// Use only a completed season. A short hot streak or a depth-chart edit
// cannot turn an unproven player into a high-volume comparable.
function provenRenewal(state: GameState, p: Player, value: number, signingCap: number): number {
  if (p.pos !== "QB" && p.pos !== "WR") return value;
  const complete = state.phase === "playoffs" || state.phase.startsWith("offseason-") ||
    (state.phase === "regular" && regularWeeksPaid(state) === REGULAR_SEASON_WEEKS);
  const year = state.season - Number(!complete);
  const line = p.stats.find(l => l.season === year) ??
    (p.priorSeason?.season === year ? p.priorSeason : undefined);
  if (!line) return value;
  const qb = p.pos === "QB";
  const usage = qb
    ? Math.min((line.passAtt - 300) / 150, (line.passYds - 2300) / 1000,
        (line.passYds / Math.max(1, line.passAtt) - 6) / 1.5)
    : Math.min((line.targets - 70) / 40, (line.recYds - 650) / 400);
  // The club opens below the signed comparable, leaving room for the
  // agent's counter. Preserve the rating curve for stronger offers.
  const qbShare = (.2079 - (.2079 - .1801) * clamp((p.age - 29) / 5, 0, 1))
    * clamp(1 - .05 * Math.max(0, p.age - 34), .5, 1);
  const comparable = signingCap * (qb ? qbShare : .1091) * .95;
  return value + .8 * clamp(usage, 0, 1) * Math.max(0, comparable - value);
}

// Value the player at the start of the added term. The general market
// already prices ability. Do not compound another star premium on top.
function renewalPrice(state: GameState, teamId: number, p: Player, asking: boolean) {
  const wait = keepsExistingDeal(state,p) ? p.contract!.yearsRemaining : 0;
  const age = p.age + wait;
  const year = state.season + wait;
  const cap = salaryCap(year,startSeason(state));
  const rating = believedOvr(state,teamId,p);
  const market = marketApy(rating,p.pos,age,year,startSeason(state),state.economyVersion);
  const premium = market === LEAGUE_MINIMUM ? 0 : state.veteranPremium ?? 0;
  const signingCap = teamCap(state,teamId).cap;
  const base = market * (1 + premium) + establishedDepthPremium(p.pos,rating,market,cap);
  const floor = veteranMinimum(p.yearsPro+wait) * (cap / salaryCap(0,0));
  // Keep the negotiated ask inside the specialist ceiling, including
  // agent markup. The premium above the curve belongs to other positions.
  const markup = p.pos === "K" || p.pos === "P" ? 1 : PREMIUM_OVER_CEILING;
  const premiumAsk = 1 + extensionLeverage(state,teamId,p).spread;
  const ceiling = positionalCeiling(p.pos,age,cap) * markup;
  // The ordinary age ceiling still binds the rating component. Only a
  // demonstrated QB workload can support a quote above that ceiling.
  const bounded = p.pos === "QB" ? Math.min(base,ceiling / premiumAsk) : base;
  const supported = provenRenewal(state,p,bounded,signingCap);
  const value = Math.max(base,supported);
  const limit = Math.min(p.pos === "QB" ? Math.max(ceiling,supported * premiumAsk) : ceiling,
    signingCap * MAX_CONTRACT_SHARE);
  const club = Math.max(floor, Math.min(value * extensionRate(state,teamId),limit / premiumAsk));
  return Math.round(Math.min(limit,asking ? club * premiumAsk : club));
}

export function officeExtensionTerms(
  state: GameState, teamId: number, p: Player
): { years: number; apy: number } {
  const left = p.contract?.yearsRemaining ?? 1;
  const renewal = state.economyVersion === 2 && keepsExistingDeal(state,p);
  const firstAge = p.age + left;
  // Price and term start in the same season. Short bridges for fringe
  // depth and older backs, with a longer runway for starting quarterbacks.
  const grade = presentedOvr(p.pos,p.ovr);
  const term = !renewal ? suggestedYears(p)
    : grade < 60 ? 1
    : p.pos === "K" || p.pos === "P"
      ? firstAge >= 38 ? 1 : firstAge >= 35 || grade < 67 ? 2 : grade >= 75 ? 4 : 3
    : p.pos === "QB" && grade >= 80 && firstAge <= 33 ? 4
    : p.pos === "RB" ? (firstAge >= 31 || grade < 67 ? 1
      : firstAge >= 29 ? (grade >= 80 ? 2 : 1) : grade >= 85 ? 4 : 3)
    : grade < 68 ? 1
    : firstAge >= 33 && firstAge <= 35 && grade >= 76 ? 2
    : firstAge >= 30 && firstAge <= 32 && grade >= 75 ? 3
    : Math.min(firstAge >= 26 && grade < 80 ? 3 : 4, yearsForAgeAndOvr(firstAge,grade));
  const years = keepsExistingDeal(state,p)
    ? Math.max(0, Math.min(term, 6 - left))
    : clamp(Math.max(suggestedYears(p), left + 1), 2, 6);
  if (state.economyVersion === 2 && keepsExistingDeal(state,p)) {
    return {years,apy:renewalPrice(state,teamId,p,false)};
  }
  return { years, apy: beliefNegotiatedApy(state, teamId, p, extensionPremium(state,teamId,p)) };
}

export function extensionAskingApy(state: GameState, teamId: number, p: Player): number {
  if (state.economyVersion === 2 && keepsExistingDeal(state,p)) return renewalPrice(state,teamId,p,true);
  const ask = askingPrice(state, p, teamId);
  const ceiling = teamCap(state, teamId).cap * MAX_CONTRACT_SHARE;
  return Math.max(LEAGUE_MINIMUM, Math.min(Math.round(ask * EXTENSION_ASK_PREMIUM * extensionPremium(state,teamId,p)), Math.round(ceiling)));
}

/** An expiring player with an unresolved starting-role request wants a
 * market opportunity. A pay-only request can still be negotiated. */
export function wantsRoleOnMarket(state: GameState, p: Player): boolean {
  if (state.economyVersion !== 2 || !p.psychology?.tradeRequest || !expiresAtRollover(p.contract)) return false;
  const request = p.psychology;
  if (request.teamId !== undefined && request.teamId !== p.teamId) return false;
  // A chart change is a promise until the next weekly evaluation. Older
  // saves carry only the original reason for the outstanding request.
  return request.rolePending ?? (request.reason === "role" || request.reason === "roleAndMoney");
}

/** One agent stance per club, player and season. Reopening a dialog or
 * reloading a save cannot roll a different negotiation. Gameplay choices,
 * independent of the parent simulation stream. */
export function extensionResponse(state: GameState, teamId: number, p: Player) {
  const level = state.settings?.difficulty?.contract ?? 0;
  const cpu = teamId !== state.userTeamId;
  // Keep pre-difficulty careers on their original rules. Sandbox overrides
  // belong to the GM, never to the other 31 teams.
  if (!state.settings?.difficulty || (cpu ? state.economyVersion !== 2 : commissioner(state))) return "accept";
  if (wantsRoleOnMarket(state, p)) return "market";
  const refusal = p.contract?.marketRefusal;
  if (refusal?.season === state.season && refusal.teamId === teamId) return "market";
  if (state.franchiseTags?.some(t => t.season === state.season && t.teamId === teamId &&
      t.playerId === p.id && t.testingMarket)) return "market";
  if (!cpu && level === 0) return "accept";
  const seed = state.seed ^ Math.imul(p.id, 0x9e3779b9) ^ Math.imul(state.season, 0x85ebca6b) ^ Math.imul(teamId + 1, 0xc2b2ae35);
  const roll = new Rng(seed).next();
  const demand = clamp((presentedOvr(p.pos, p.ovr) - 68) / 22, 0, 1);
  const expiring = p.contract?.yearsRemaining === 1;
  // CPU agents use neutral pressure. Preserve the user's preset and
  // existing commitments, including an explicit request for a new role.
  const grade = presentedOvr(p.pos,p.ovr);
  const outsideOptions = state.economyVersion === 2 ? clamp((grade-59)/9,0,1) : 1;
  const pressure = (cpu ? 1 : [0, 0.52, 1, 1.22, 1.42][level]) * outsideOptions;
  if (expiring && roll < pressure * (0.06 + demand * 0.31)) return "market";
  if (roll < Math.min(0.94, pressure * (0.24 + demand * 0.55 + (expiring ? 0.10 : 0))) &&
      counterApy(state, teamId, p) > officeExtensionTerms(state, teamId, p).apy) return "counter";
  return "accept";
}

export function counterApy(state: GameState, teamId: number, p: Player): number {
  const club = officeExtensionTerms(state, teamId, p).apy;
  const ask = extensionAskingApy(state, teamId, p);
  const share = state.economyVersion === 2 && keepsExistingDeal(state,p)
    ? extensionLeverage(state,teamId,p).counterShare : .5;
  return Math.max(club, Math.round(club + (ask-club) * share));
}

/** Flat pay removes bonus acceleration. Larger deals still guarantee salary. */
export function extensionStructure(state: GameState, years: number, apy: number, flexible: boolean): Contract {
  const deal = leagueContract(state, contractOfficeChildRng(state), apy, years, state.season, defaultGuaranteedYears(apy, years));
  if (flexible) {
    deal.signingBonus = 0;
    deal.baseSalary = Array(years).fill(apy);
    deal.guaranteedYears = state.economyVersion === 2 ? Math.max(1, defaultGuaranteedYears(apy, years)) : 1;
  }
  return deal;
}

/** Preserve the old salary schedule, elapsed bonus years, paid weeks and
 * guarantees. Existing void slots become real years first. */
export function officeDeal(state: GameState, p: Player, years: number, apy: number, flexible: boolean): Contract {
  if (!keepsExistingDeal(state,p)) return extensionStructure(state,years,apy,flexible);
  const old = p.contract!;
  const step = flexible ? 0 : Math.min(Math.round(apy * 0.02),
    Math.floor((apy - LEAGUE_MINIMUM) / Math.max(1,years - 1)));
  const added = Array.from({length:years}, (_,i) => apy + (2*i - years + 1)*step);
  const baseSalary = [...old.baseSalary, ...added];
  let guaranteedYears = old.guaranteedYears;
  let partialGuarantee = old.partialGuarantee ?? 0;
  if (state.economyVersion === 2) {
    // Protect the outstanding partial year first. Count only new dollars
    // against the budget, and price each year at its actual scheduled base.
    // A fixed dollar cutoff eventually classifies ordinary starters as
    // premium deals. Use signing-year cap share and a gradual increase.
    const rate = apy / salaryCap(state.season,startSeason(state));
    const share = .45 + .15 * clamp((rate - .052) / .028,0,1);
    partialGuarantee += Math.round(apy * years * share);
    while (guaranteedYears < baseSalary.length && partialGuarantee >= baseSalary[guaranteedYears]) {
      partialGuarantee -= baseSalary[guaranteedYears++];
    }
  } else if (!flexible) {
    guaranteedYears = Math.max(guaranteedYears,old.yearsRemaining+1);
  }
  return {
    ...old, years: old.years + years, yearsRemaining: old.yearsRemaining + years,
    baseSalary, apy, partialGuarantee: partialGuarantee || undefined,
    voidYears: Math.max(0,(old.voidYears ?? 0) - years),
    guaranteedYears,
  };
}

/** An agent who counters can exchange the raise for more guaranteed base.
 * Require strictly more guaranteed cash than the higher-priced deal. */
export function securityTerms(state: GameState, teamId: number, p: Player) {
  if (extensionResponse(state, teamId, p) !== "counter") return null;
  const { years, apy } = officeExtensionTerms(state, teamId, p);
  if (!years) return null;
  const counter = officeDeal(state, p, years, counterApy(state, teamId, p), false);
  const deal = officeDeal(state, p, years, apy, false);
  if (counter.guaranteedYears >= deal.yearsRemaining) return null;
  delete deal.partialGuarantee;
  deal.guaranteedYears = Math.max(2, counter.guaranteedYears + 1);
  if (state.economyVersion === 2 && keepsExistingDeal(state,p)) {
    const extra = deal.baseSalary.slice(p.contract!.guaranteedYears,deal.guaranteedYears)
      .reduce((sum,v) => sum + v,0) - (p.contract!.partialGuarantee ?? 0);
    if (extra > .75 * years * apy) return null;
  }
  const cash = (c: Contract) => c.signingBonus + (c.partialGuarantee ?? 0) + c.baseSalary.slice(0,c.guaranteedYears).reduce((a,b) => a+b, 0);
  return cash(deal) > cash(counter) ? deal : null;
}

export function applyOfficeExtension(
  state: GameState, teamId: number, playerId: number, offeredApy?: number, flexible = false, security = false
): SignResult {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.retired) return { ok: false, reason: "Player has retired" };
  if (p.teamId !== teamId) return { ok: false, reason: "Player is not on this roster" };
  const lock = extensionLock(state,p);
  if (lock) return { ok: false, reason: lock };
  if (keepsExistingDeal(state,p) && p.contract!.yearsRemaining >= 6)
    return {ok:false, reason:"Already under contract for six seasons."};
  if (!isOfficeExtensionEligible(state, p) || !p.contract) {
    return { ok: false, reason: "Only a player on this club's own deal can be extended here. A tagged tender is extended on the Hub." };
  }

  const { years: yrs, apy: clubOffer } = officeExtensionTerms(state, teamId, p);
  const apy = offeredApy ?? clubOffer;
  if (flexible && apy < extensionAskingApy(state, teamId, p)) {
    return { ok: false, reason: "A flat deal requires the player's asking price." };
  }
  const response = extensionResponse(state, teamId, p);
  if (response === "market") {
    if (wantsRoleOnMarket(state, p)) return { ok: false, reason: p.lastName + " wants a starting role and plans to test free agency. A larger salary alone will not resolve his trade request." };
    return { ok: false, reason: p.lastName + " wants to test free agency and will not extend this season. You can still use an available franchise tag in the tag window." };
  }
  const secured = security && !flexible && apy === clubOffer ? securityTerms(state, teamId, p) : null;
  if (security && !secured) return { ok:false, reason:"The agent will not exchange salary for guarantees." };
  if (!secured && response === "counter" && apy < counterApy(state, teamId, p)) {
    return { ok: false, reason: p.lastName + " counters at " + formatMoney(counterApy(state, teamId, p)) + " per year. Review the counter or meet his flat salary request." };
  }
  if (apy < clubOffer) {
    return {
      ok: false,
      reason: `${p.lastName} turned down ${formatMoney(apy)}. The offer has to be at least ${formatMoney(clubOffer)} per year.`,
    };
  }

  const tagWindow = state.phase === "offseason-tag";
  const deal = secured ?? officeDeal(state, p, yrs, apy, flexible);
  if (keepsExistingDeal(state,p)) {
    const room = tagWindow ? tagWindowCap(state, teamId).space : teamCap(state, teamId).space;
    if (room < 0) return { ok:false, reason:"Clear cap space before extending this contract." };
    // Do not settle paid weeks or roll the deal early. This year's pay stays put.
    markExtension(state, deal);
    p.contract = deal;
    if (p.psychology?.holdout) resolveDemand(state,p.id);
    pushLog(state, {season:state.season,week:state.week,kind:"transaction",
      text:state.teams[teamId].abbr + " extended " + p.firstName + " " + p.lastName + " (" + p.pos + ") for " + yrs + " additional years at " + formatMoney(apy) + " per year"});
    return {ok:true};
  }
  const currentHit = capHit(p.contract);
  const paidOld = tagWindow ? 0 : departingPaidOut(state, p.contract);
  const contract = startContractNow(state, deal);
  // Legacy saves use replacement deals. Do not allow a replacement to
  // erase an existing charge, including salary already paid this year.
  if (!state.settings?.difficulty && (tagWindow
    ? annualCapHit(contract) < comingYearCapHit(state,p)
    : capHit(contract) + paidOld < currentHit)) {
    return {ok:false,reason:"This offer would reduce an existing cap charge. Use Restructure for cap relief or negotiate at expiry."};
  }
  if (tagWindow) contract.startsNextLeagueYear = true;
  if (state.settings?.difficulty || state.economyVersion) markExtension(state, contract);
  const hit = tagWindow ? annualCapHit(contract) : capHit(contract);
  const available = tagWindow
    ? tagWindowCap(state, teamId).space
    : teamCap(state, teamId).space + currentHit - paidOld;
  if (tagWindow && state.economyVersion === 2) {
    const reserve = projectedRookieBill(state,teamId).bill;
    if (reserve && hit > available-reserve) return {ok:false,reason:`Keep ${formatMoney(reserve)} available for your draft class.`};
  }
  if (hit > available) {
    return {
      ok: false,
      reason: `Not enough cap space. That deal costs $${(hit / 1e6).toFixed(1)}M against $${(available / 1e6).toFixed(1)}M available.`,
    };
  }

  if (tagWindow) bookRolloverDead(state, teamId, p);
  if (!tagWindow) settlePaidWeeks(state, p, teamId);
  p.contract = contract;
  if (p.psychology?.holdout) resolveDemand(state, p.id);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} extended ${p.firstName} ${p.lastName} (${p.pos}) — ${yrs}yr / $${(apy / 1e6).toFixed(1)}M per year`,
  });
  return { ok: true };
}

/**
 * /finances Offer and Meet asking. Offer sends the club's market number.
 * Meet asking sends the premium (`extensionAskingApy`), which is never
 * under that number. Under the club number is a refusal. Not a second desk.
 */
export function submitOfficeOffer(
  state: GameState, teamId: number, playerId: number, meetAsk: boolean, counter = false, security = false,
): { ok: boolean; message: string } {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, message: "No such player" };
  const terms = officeExtensionTerms(state, teamId, p);
  const ask = extensionAskingApy(state, teamId, p);
  const apy = meetAsk ? Math.max(ask, terms.apy) : counter ? counterApy(state, teamId, p) : terms.apy;
  const adding = keepsExistingDeal(state,p);
  const r = applyOfficeExtension(state, teamId, p.id, apy, meetAsk, security);
  if (!r.ok) return { ok: false, message: r.reason ?? "That extension was turned down." };
  return {
    ok: true,
    message: `Extended ${p.firstName} ${p.lastName} — ${adding ? "+" : ""}${terms.years}yr / ${formatMoney(apy)} per year`,
  };
}

/**
 * A new payment has its own clock. Never move an older bonus into new slots.
 */
/**
 * How much of this year's base a restructure can turn into bonus. Only base
 * not yet paid converts: in season, the excess over the minimum for the weeks
 * left. `newBase` is the annual figure that lowers this holder's charge by
 * exactly `convert`. Out of season it is the whole excess, as before.
 */
function restructureConversion(
  state: GameState, c: NonNullable<Player["contract"]>
): { convert: number; newBase: number } {
  const base = c.baseSalary[0] ?? 0;
  const before = c.weeksBefore ?? 0;
  const left = REGULAR_SEASON_WEEKS - Math.max(before, regularWeeksPaid(state));
  if (left <= 0 || c.startsNextLeagueYear) return { convert: 0, newBase: base };
  const convert = Math.round(Math.max(0, base - LEAGUE_MINIMUM) * left / REGULAR_SEASON_WEEKS);
  const newBase = Math.round(base - convert * REGULAR_SEASON_WEEKS / (REGULAR_SEASON_WEEKS - before));
  return { convert, newBase };
}

function convertedDeal(state: GameState, teamId: number, c: Contract, add: number, service: number): Contract | null {
  const start = c.years - c.yearsRemaining;
  if (c.conversions?.some(part => part.start === start)) return null;
  const voidYears = (c.voidYears ?? 0) + add;
  const years = Math.min(5, c.yearsRemaining + voidYears);
  const before = c.weeksBefore ?? 0;
  const paid = Math.max(before, regularWeeksPaid(state));
  if (years < 2 || paid >= REGULAR_SEASON_WEEKS || c.startsNextLeagueYear) return null;
  const earned = departingPaidOut(state,c);
  // Use the same service bands as opening deals and renewals. The
  // post-recap desk is already pricing the next league year.
  const season = state.season + Number(state.phase.startsWith("offseason-") && state.phase !== "offseason-recap");
  const minimum = state.economyVersion === 2 && service > 0
    ? Math.round(veteranMinimum(service) * salaryCap(season,startSeason(state)) / salaryCap(0,0))
    : LEAGUE_MINIMUM;
  const rest = Math.round(minimum * (REGULAR_SEASON_WEEKS - paid) / REGULAR_SEASON_WEEKS);
  const amount = chargedBase(c) - earned - rest;
  if (amount <= 0) return null;
  return { ...stampApy({ ...c }), baseSalary: [minimum, ...c.baseSalary.slice(1)],
    partialGuarantee: c.guaranteedYears ? c.partialGuarantee : Math.max(0,(c.partialGuarantee ?? 0) - (c.baseSalary[0] - minimum)) || undefined,
    voidYears, weeksBefore: paid, earningsSettled:false, conversions: [...(c.conversions ?? []), {start, amount, years, teamId, season, earned}] };
}

function commitConversion(state: GameState, teamId: number, p: Player, add: number): SignResult {
  const next = convertedDeal(state, teamId, transactionContract(state,p)!, add, p.yearsPro);
  if (!next) return {ok:false, reason:"No convertible salary remaining."};
  if (state.phase === "offseason-tag") next.startsNextLeagueYear = true;
  p.contract = next;
  const amount = next.conversions!.at(-1)!.amount;
  pushLog(state, {season:state.season, week:state.week, kind:"transaction",
    text:`${state.teams[teamId].abbr} restructured ${p.firstName} ${p.lastName} — converted ${formatMoney(amount)} of base salary${add ? " with " + add + " void year" + (add === 1 ? "" : "s") : ""}.`});
  return {ok:true};
}

export function restructurePreview(
  state: GameState, teamId: number, p: Player
): { ok: boolean; reason?: string; convert: number; savings: number; oldHit: number; newHit: number } {
  const empty = { convert: 0, savings: 0, oldHit: 0, newHit: 0 };
  if (p.retired || p.prospect || p.teamId !== teamId || !p.contract) {
    return { ok: false, reason: "Player is not on this roster", ...empty };
  }
  if (lockedTender(state,p) || isTagExtensionEligible(state, p) || (state.settings?.difficulty && isFranchiseTagged(state,p.id) && p.contract?.years === 1)) {
    return { ok: false, reason: "A tagged tender is extended on the Hub, not restructured here.", ...empty };
  }
  const lock = rookieLock(state,p);
  if (lock) return { ok: false, reason: lock, ...empty };
  const c = transactionContract(state,p);
  if (!c) return { ok: false, reason: "No playing years remain after rollover.", ...empty };
  if (c.yearsRemaining < 2) {
    return { ok: false, reason: "Need at least two years left to restructure.", ...empty };
  }
  if (state.economyVersion) {
    const deal = convertedDeal(state,teamId,c,0,p.yearsPro);
    if (!deal) return {ok:false, reason:"No convertible salary remaining.", ...empty};
    const oldHit = capHit(c), newHit = capHit(deal);
    const savings = top51Applies(state.phase) ? changeInRoom(state,teamId,p,deal) : oldHit-newHit;
    if (savings <= 0) return {ok:false, reason:"No additional cap room.", ...empty};
    return {ok:true, oldHit, newHit, savings, convert:deal.conversions!.at(-1)!.amount};
  }
  const { convert, newBase } = restructureConversion(state, c);
  if (convert <= 0) {
    return { ok: false, reason: "This year's unpaid base is already at the league minimum.", ...empty };
  }
  const oldHit = capHit(c);
  const leftover = remainingBonus(c);
  const voids = c.voidYears ?? 0;
  const spread = Math.min(c.yearsRemaining, 5) + voids;
  const years = Math.max(0, c.years - c.yearsRemaining) + spread;
  const newHit = capHit({ ...c, baseSalary: [newBase, ...c.baseSalary.slice(1)],
    signingBonus: Math.round((leftover + convert) * years / spread), bonusProrationYears: years });
  if (state.phase === "offseason-tag" && oldHit <= newHit)
    return { ok: false, reason: "No coming-year savings from this conversion.", ...empty };
  return { ok: true, convert, savings: oldHit - newHit, oldHit, newHit };
}

export function applyRestructure(
  state: GameState, teamId: number, playerId: number
): SignResult {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  const preview = restructurePreview(state, teamId, p);
  if (!preview.ok || !p.contract) {
    return { ok: false, reason: preview.reason ?? "That deal cannot be restructured." };
  }

  if (state.economyVersion) return commitConversion(state,teamId,p,0);
  const c = amendedDeal(state,p);
  const leftover = remainingBonus(c);
  const elapsed = Math.max(0, c.years - c.yearsRemaining);
  const voids = c.voidYears ?? 0;
  const spread = Math.min(c.yearsRemaining, 5) + voids;
  const convert = preview.convert;
  const newBonusPool = leftover + convert;
  const newProrationYears = elapsed + spread;

  const basis = state.phase === "offseason-tag" ? { ...c, startsNextLeagueYear: false } : c;
  c.baseSalary[0] = restructureConversion(state, basis).newBase;
  c.signingBonus = Math.round(newBonusPool * newProrationYears / spread);
  c.bonusProrationYears = newProrationYears;

  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} restructured ${p.firstName} ${p.lastName} (${p.pos}) — converted $${(convert / 1e6).toFixed(1)}M of base salary, saved $${(preview.savings / 1e6).toFixed(1)}M ${state.phase === "offseason-tag" ? "next season" : "this season"}`,
  });
  return { ok: true };
}

/**
 * Add dummy years so leftover bonus spreads further. Default N=4, cap 4.
 * A one-year deal can take voids — that is the usual last-year restructure.
 */
export function addVoidYearsPreview(
  state: GameState, teamId: number, p: Player, n = MAX_VOID_YEARS
): { ok: boolean; reason?: string; add: number; savings: number; oldHit: number; newHit: number } {
  const empty = { add: 0, savings: 0, oldHit: 0, newHit: 0 };
  if (p.retired || p.prospect || p.teamId !== teamId || !p.contract) {
    return { ok: false, reason: "Player is not on this roster", ...empty };
  }
  if (lockedTender(state,p) || isTagExtensionEligible(state, p) || (state.settings?.difficulty && isFranchiseTagged(state,p.id) && p.contract?.years === 1)) {
    return { ok: false, reason: "A tagged tender is extended on the Hub, not restructured here.", ...empty };
  }
  const lock = rookieLock(state,p);
  if (lock) return { ok: false, reason: lock, ...empty };
  const c = transactionContract(state,p);
  if (!c) return { ok: false, reason: "No playing years remain after rollover.", ...empty };
  if (c.yearsRemaining < 1) {
    return { ok: false, reason: "This deal has already expired.", ...empty };
  }
  const have = c.voidYears ?? 0;
  if (state.economyVersion) {
    const add = Math.min(n, 5 - c.yearsRemaining - have);
    if (!Number.isInteger(n) || add <= 0) return {ok:false,reason:"No additional years fit the five-year limit.",...empty};
    const deal = convertedDeal(state,teamId,c,add,p.yearsPro);
    if (!deal) return {ok:false,reason:"Void years require a new salary conversion.",...empty};
    const oldHit = capHit(c), newHit = capHit(deal);
    const savings = top51Applies(state.phase) ? changeInRoom(state,teamId,p,deal) : oldHit-newHit;
    if (savings <= 0) return {ok:false, reason:"No additional cap room.", ...empty};
    return {ok:true, add, savings, oldHit, newHit};
  }
  const add = clamp(Math.round(n), 1, MAX_VOID_YEARS - have);
  if (add <= 0) {
    return { ok: false, reason: "This deal already has the maximum void years.", ...empty };
  }
  const leftover = remainingBonus(c);
  if (leftover <= 0) {
    return { ok: false, reason: "No leftover signing bonus to spread.", ...empty };
  }
  const oldHit = capHit(c);
  const newUncharged = c.yearsRemaining + have + add;
  const years = Math.max(0, c.years - c.yearsRemaining) + newUncharged;
  const newHit = capHit({ ...c, bonusProrationYears: years, signingBonus: Math.round(leftover * years / newUncharged) });
  if (state.phase === "offseason-tag" && oldHit <= newHit)
    return { ok: false, reason: "No coming-year savings from additional void years.", ...empty };
  return { ok: true, add, savings: oldHit - newHit, oldHit, newHit };
}

export function applyVoidYears(
  state: GameState, teamId: number, playerId: number, n = MAX_VOID_YEARS
): SignResult {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, reason: "No such player" };
  const preview = addVoidYearsPreview(state, teamId, p, n);
  if (!preview.ok || !p.contract) {
    return { ok: false, reason: preview.reason ?? "Void years cannot be added to that deal." };
  }

  if (state.economyVersion) return commitConversion(state,teamId,p,preview.add);
  const c = amendedDeal(state,p);
  const leftover = remainingBonus(c);
  const elapsed = Math.max(0, c.years - c.yearsRemaining);
  const have = c.voidYears ?? 0;
  const add = preview.add;
  const newVoids = have + add;
  const newUncharged = c.yearsRemaining + newVoids;
  const newProrationYears = elapsed + newUncharged;

  c.signingBonus = Math.round(leftover * newProrationYears / newUncharged);
  c.bonusProrationYears = newProrationYears;
  c.voidYears = newVoids;

  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} added ${add} void year${add === 1 ? "" : "s"} to ${p.firstName} ${p.lastName} (${p.pos}) — saved $${(preview.savings / 1e6).toFixed(1)}M ${state.phase === "offseason-tag" ? "next season" : "this season"}`,
  });
  return { ok: true };
}

function clubCommittedTight(state: GameState, teamId: number): boolean {
  const cap = teamCap(state, teamId);
  return cap.committed > cap.cap * COMMITTED_HEADROOM;
}

/**
 * CPU clubs add void years only when they are contending and already over
 * the ~90% committed gate tags use. Rebuild / retool / user club skipped.
 * One deal, and only if three or more years remain — voiding a short
 * deal dumps the remainder at the next expire as uncuttable dead money.
 */
export function runCpuVoidYears(state: GameState, onlyTeamId?: number): void {
  const clubs = onlyTeamId !== undefined
    ? state.teams.filter((t) => t.id === onlyTeamId)
    : state.teams;
  for (const t of clubs) {
    if (t.id === state.userTeamId) continue;
    const { posture } = teamOutlook(state, t.id);
    if (posture !== "contend") continue;
    if (!clubCommittedTight(state, t.id)) continue;
    const roster = state.players.filter(
      (p) => p.teamId === t.id && !p.retired && !p.prospect && p.contract
        && (p.contract.yearsRemaining ?? 0) >= 3
    );
    const ranked = roster
      .map((p) => {
        const n = cpuVoidYearsFor(state, t.id, p);
        return { p, n, preview: n > 0 ? addVoidYearsPreview(state, t.id, p, n) : null };
      })
      .filter((x) => x.preview?.ok && x.preview.savings > 0)
      .sort((a, b) => b.preview!.savings - a.preview!.savings || a.p.id - b.p.id);
    const pick = ranked[0];
    if (pick) applyVoidYears(state, t.id, pick.p.id, pick.n);
  }
}

// ---------------------------------------------------------------------------
// CPU roster management
// ---------------------------------------------------------------------------

/** Will the veteran still have a job here? A proven younger understudy
 * can compete across a slightly larger grade gap than a projection. */
export function veteranContinuity(p: Player, room: Player[], season: number, posture: Posture): number {
  if (p.age < 27 || p.injuryWeeks > 0 || p.pos === "K" || p.pos === "P") return 1;
  const work = (player: Player) => player.stats.find(l=>l.season===season)?.snaps ?? 0;
  const snaps = work(p);
  const available = room.filter(q=>q.injuryWeeks===0 && q.contract && isActiveRoster(q));
  const ready = available.filter(q=>q.ovr >= p.ovr-3 ||
    (p.pos!=="QB" && q.age < p.age && q.ovr >= p.ovr-5 && work(q)>=300));
  if (ready.length >= STARTERS[p.pos] && ready.some(q=>q.age<p.age)) {
    return snaps < 150 ? .25 : snaps < 700 ? .4 : .65;
  }
  // A regular with an outside market can test it. Preserve a thin room,
  // the quarterback plan and a contender's starting unit.
  if (p.pos==="QB" || snaps<300 || available.length<STARTERS[p.pos] ||
      (posture==="contend" && snaps>=700)) return 1;
  return posture==="rebuild" ? .65 : .85;
}

/** Capture the agent's terms before expiry erases the contract, role and demand.
 * A missing quote in this snapshot means the club cannot renew privately. */
export function cpuRenewalQuotes(state: GameState) {
  if (state.economyVersion !== 2 || !state.settings?.difficulty) return undefined;
  const quotes = new Map<number, {years:number; apy:number}>();
  for (const p of state.players) {
    const id = p.teamId;
    if (id === null || id === state.userTeamId || !expiresAtRollover(p.contract) ||
        isFranchiseTagged(state,p.id) || !isOfficeExtensionEligible(state,p)) continue;
    const response = extensionResponse(state,id,p);
    if (response === "market") continue;
    const terms = officeExtensionTerms(state,id,p);
    quotes.set(p.id, response === "counter" ? {...terms,apy:counterApy(state,id,p)} : terms);
  }
  return quotes;
}

/**
 * Re-sign the players a CPU team wants to keep, within its own budget.
 *
 * Retention used to be a flat coin flip on OVR, identical for every club. Now a
 * continuity shop keeps almost everyone it drafted and a cap hawk lets its own
 * thirty-year-olds walk — and a rebuilding team declines to re-sign a good
 * veteran precisely because he is good and will not be here for the next window.
 */
export function cpuResign(state: GameState, teamId: number, candidates: Player[], rng: Rng, reserve = 0,
  quotes?: ReturnType<typeof cpuRenewalQuotes>): Player[] {
  if (state.economyVersion === 2 && state.settings?.difficulty && !quotes) return [];
  const market = state.settings?.difficulty?.market ?? 0;
  // Gameplay pressure by market setting. Prioritize franchise players but
  // let age, budget and a competing paid QB still send them to market.
  const priority = (p: Player) => market > 0 && presentedOvr(p.pos, p.ovr) >= 88 &&
    p.age <= (p.pos === "QB" ? 35 : 31);
  const kept: Player[] = [];
  const fo = frontOffice(state, teamId);
  const { posture } = teamOutlook(state, teamId);
  const budget = spendBudget(state, teamId, posture);
  const cash = state.economyVersion === 2 ? cashStatus(state,teamId) : null;
  const floor = teamCap(state, teamId).cap * SPEND_FLOOR;

  const ranked = candidates
    .slice()
    .sort(
      (a, b) => Number(priority(b)) - Number(priority(a)) ||
        evaluate(state, teamId, b, posture, POSITION_VALUE[b.pos]) -
        evaluate(state, teamId, a, posture, POSITION_VALUE[a.pos])
    );

  for (const p of ranked) {
    if (rosterCount(state, teamId) >= ROSTER_LIMIT) break;
    const quote = quotes?.get(p.id);
    if (quotes && !quote) continue;
    const cap = teamCap(state, teamId);

    // Clubs pay a premium to keep their own — that is what "loyalty" buys.
    const core = priority(p);
    let retention = 0;
    let continuity = 1;
    if (cash) {
      // Don't use the last market spots on interchangeable depth.
      const room = teamRoster(state,teamId).filter(q=>isActiveRoster(q) && q.pos === p.pos);
      const ahead = room.filter(q=>q.ovr >= p.ovr).length;
      if (!core && (ahead >= POSITION_TARGET[p.pos] ||
          (ahead >= STARTERS[p.pos] && room.length >= POSITION_MIN[p.pos] &&
            rosterCount(state,teamId) >= ROSTER_LIMIT - 3))) continue;
      if (!core) continuity = veteranContinuity(p, room, state.season, posture);
      // Invest surplus carry in proven starters entering their prime.
      // A club with a comparable replacement can let him test the market.
      if (continuity === 1 && p.age <= (p.pos === "QB" ? 33 : 29) && p.ovr >= 75 &&
          room.filter(q=>q.ovr >= p.ovr-2).length < STARTERS[p.pos]) {
        retention = clamp((cap.carryover / cap.cap - 0.10) * 0.5,0,0.12);
      }
    }
    if (cash && p.age <= 29 && p.ovr >= 70 && continuity >= 1 &&
        p.stats.some(l => l.season === state.season && l.gamesStarted >= 8)) {
      retention = Math.max(retention, clamp((cap.carryover/cap.cap - .05) * .85, 0, .18));
    }
    const premium = (core ? 1 + market * 0.02 : 0.94 + fo.loyalty * 0.12) + retention;
    const apy = Math.max(quote?.apy ?? 0, negotiatedApy(state, teamId, p, premium));
    // A quarterback behind a paid starter is kept only at backup money.
    const plan = cpuQbPlan(state, teamId, p, p.ovr);
    if (apy > plan.ceiling) continue;
    const yrs = quote?.years ?? marketTerm(state,teamId,p,apy,suggestedYears(p));
    const probe = startContractNow(state, quote ? extensionStructure(state,yrs,apy,false)
      : leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
    const hit = capHit(probe);
    if (hit > cap.space - reserve) continue;
    if (!core && (hit > cap.space * 0.55 || cap.committed + hit > budget)) continue;
    // Leave enough for the remaining minimum roster in addition to the class.
    if (core && hit + Math.max(0, ROSTER_LIMIT - rosterCount(state, teamId) - 1) * LEAGUE_MINIMUM > cap.space) continue;

    // Whether they actually want him back.
    const quality = clamp((p.ovr - 62) / 26, 0, 1);
    const young = p.age <= 27 ? 0.18 : p.age >= 31 ? -0.20 : 0;
    const fits = posture === "rebuild" && p.age >= 30 ? -0.35 : 0;
    // A club a long way under the spending floor keeps its own people. This is
    // the cheapest possible way to hold payroll up, and it is what real teams
    // do — the alternative is losing a starter you then cannot replace, because
    // by the time free agency has run there is nobody left worth paying.
    const floorPull = cash ? clamp((cashStatus(state,teamId).shortfall / cap.cap),0,1) * 0.45
      : clamp((floor - cap.committed) / Math.max(1, floor), 0, 1) * 0.45;
    const want = clamp(0.10 + quality * 0.70 + fo.loyalty * 0.35 + young + fits + floorPull, 0.02, 0.97);

    // Only legacy leagues need the separate roll for player interest.
    const marketPull = quote ? 0 : clamp((p.ovr - 70) / 22, 0, 1) * 0.55 * (1 - fo.loyalty * 0.4);
    let chance = clamp(want * (1 - marketPull), 0.02, 0.95);

    // A second contract is earned. The continuity terms above (base / youth /
    // loyalty / floor-pull) were keeping replacement-level late-rounders at
    // ~50% — R7 re-signed with the drafter at 11.5% of a class against ~1.5%
    // (nfl-reference.md §2.3). Veterans still use that formula; a rookie-deal
    // backup walks, and a first-rounder who became a starter still clears it.
    if (p.draftedRound !== null && p.yearsPro <= 4) {
      const earned = clamp((p.ovr - 70) / 12, 0, 1);
      chance = clamp(earned * (0.80 + fo.loyalty * 0.12) * (1 - marketPull), 0, 0.90);
    }
    chance *= continuity;
    if (core) {
      const keep = [0, 0.30, 0.62, 0.74, 0.84][market];
      chance += (1 - chance) * keep;
    }
    if (retention > 0) {
      const standard = negotiatedApy(state,teamId,p,premium-retention);
      const raise = Math.max(0,apy/standard-1);
      chance += (1-chance) * Math.min(0.45,raise*4);
    }
    if (!rng.chance(chance)) continue;

    p.teamId = teamId;
    rosterMoved(state);
    assignJerseyOnJoin(state, p);
    if (quote) markExtension(state, probe);
    p.contract = probe;
    kept.push(p);
    // Kept as the starter: the paid one he replaces is released, not paid too.
    if (plan.moveOn) cutPlayer(state, plan.moveOn.id);
  }
  return kept;
}

/**
 * Bring every team to a legal 53 with position minimums satisfied.
 *
 * Runs for the CPU automatically and is available to the user as "auto-fill".
 * This is the single function that guarantees the simulation can always field
 * 22 players — the old build hard-threw mid-week when a roster drifted.
 */
/**
 * Best free agent this team can actually AFFORD at his market price.
 *
 * Roster filling used to hand every signing a one-year league-minimum deal
 * regardless of who the player was, so an 86 OVR free agent asking $18.8M a
 * year could be had for $895K by clicking "auto-fill" — which made the entire
 * free agency screen, the asking price and the 92% floor optional. Now the
 * filler pays the same market price the user does, and a team that has spent
 * its cap gets replacement-level bodies, not bargains.
 *
 * A reserve is held back for the roster spots still unfilled, otherwise one
 * star would eat the whole budget and strand the team at 40 players.
 */
function activeLimit(state: GameState, teamId: number, pos: Position) {
  if (state.economyVersion === 2 && teamId !== state.userTeamId && (pos === "P" || pos === "K") &&
      !teamRoster(state, teamId).some(p => p.pos === pos && isActiveRoster(p) && (p.injuryWeeks > 0 || isHoldoutInactive(state,p))))
    return 1;
  return POSITION_ACTIVE_MAX[pos];
}

function atActiveMax(state: GameState, teamId: number, pos: Position): boolean {
  return positionCount(state, teamId, pos) >= activeLimit(state, teamId, pos);
}

/**
 * A second kicker or punter for the user's seat. Delegated fills, the
 * delegated draft, and the delegated cutdown do not spend a 53 slot on one.
 * The user can still sign or draft him by hand, and keep him.
 */
export function userSpareSpecialist(state: GameState, teamId: number, pos: Position): boolean {
  return teamId === state.userTeamId && (pos === "K" || pos === "P") && positionCount(state, teamId, pos) >= 1;
}

/** Position with the most room under the sanity ceiling, or null when every spot is capped. */
function positionUnderMax(state: GameState, teamId: number, exclude: Position | null = null): Position | null {
  let best: Position | null = null;
  let room = 0;
  for (const pos of POSITIONS) {
    if (pos === exclude) continue;
    if (userSpareSpecialist(state, teamId, pos)) continue;
    const gap = activeLimit(state, teamId, pos) - positionCount(state, teamId, pos);
    if (gap > room) {
      room = gap;
      best = pos;
    }
  }
  return best;
}

function bestAffordable(
  state: GameState, teamId: number, pos: Position | null, exclude: Position | null = null,
  respectMax = false, waiting?: ReadonlySet<number>,
): Player | null {
  const space = teamCap(state, teamId).space;
  const slotsLeft = Math.max(0, ROSTER_LIMIT - rosterCount(state, teamId));
  const reserve = Math.max(0, slotsLeft - 1) * LEAGUE_MINIMUM * 1.3;
  const budget = Math.max(LEAGUE_MINIMUM * 1.25, space - reserve);

  let best: Player | null = null;
  for (const p of state.players) {
    if (p.teamId !== null || p.retired || p.prospect || isOnWaivers(state, p.id)) continue;
    if (waiting?.has(p.id)) continue;
    if (pos !== null && p.pos !== pos) continue;
    if (exclude !== null && p.pos === exclude) continue;
    if (respectMax && atActiveMax(state, teamId, p.pos)) continue;
    if (respectMax && pos === null && userSpareSpecialist(state, teamId, p.pos)) continue;
    if (best && p.ovr <= best.ovr) continue;
    if (trueAskingPrice(state, p) > budget) continue;
    // A CPU club does not fill its QB room with a starter's price, nor
    // replace a paid starter from the camp street (that is free agency's job).
    if (teamId !== state.userTeamId && p.pos === "QB") {
      const plan = cpuQbPlan(state, teamId, p, p.ovr);
      if (plan.moveOn || trueAskingPrice(state, p) > plan.ceiling) continue;
    }
    best = p;
  }
  return best;
}

// Late CPU signings use the same market as the bidding waves. Price the
// probe and the actual deal identically, including short veteran contracts.
function fillTerm(state: GameState, teamId: number, p: Player, apy: number): number {
  if (apy <= LEAGUE_MINIMUM * 1.25) return 1;
  const usual = suggestedYears(p);
  return teamId === state.userTeamId ? usual : marketTerm(state, teamId, p, apy, usual);
}

/**
 * Market signing that must fit. CPU post-carryover refill only.
 * `negotiatedApy` and `makeContract` do not draw. A miss falls through
 * to `signMinimum`, which also refuses when the minimum itself does not fit.
 */
function signMarketIfFits(state: GameState, teamId: number, p: Player, rng: Rng): boolean {
  if (p.teamId !== null || rosterCount(state, teamId) >= rosterLimit(state.phase)) return false;
  if (atActiveMax(state, teamId, p.pos)) return false;
  const apy = negotiatedApy(state, teamId, p, 1);
  const yrs = fillTerm(state, teamId, p, apy);
  const hit = capHit(startContractNow(
    state, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)),
  ));
  if (hit > teamCap(state, teamId).space) return false;
  return signAtMarket(state, teamId, p, rng);
}

function signMinimumIfFits(state: GameState, teamId: number, pos: Position | null, rng: Rng): boolean {
  const cheap = pos ? minimumFreeAgent(state, pos) : minimumFreeAgentAny(state, teamId);
  if (!cheap) return false;
  return signMinimum(state, teamId, cheap, rng) > 0;
}

/** Cap hit of a one-year minimum signed now. `makeContract` does not draw. */
function minimumCapHit(state: GameState, rng: Rng, teamId = -1): number {
  return signingHit(state, startDealFor(
    state, teamId, leagueContract(state, rng, LEAGUE_MINIMUM, 1, state.season, 0),
  ));
}

/** True when a one-year minimum still fits. Used to skip a replacement draw the club cannot sign. */
function minimumHitFits(state: GameState, teamId: number, rng: Rng): boolean {
  return minimumCapHit(state, rng) <= teamCap(state, teamId).space;
}

/**
 * A deal the user's club signs now. In the tag window the season is over but
 * the roll at FA open has not run, so the deal starts next league year: the
 * rule the office re-sign already follows. Without it a one-year deal signed
 * here (Auto-fix, Auto-fill, a street signing) counted as expiring and walked
 * at FA open. CPU clubs stay on `startContractNow`: their only signings while
 * the phase still reads "offseason-tag" are `cpuResign` inside
 * `runFreeAgencyOpen`, which runs after the roll.
 */
function startDealFor<C extends Contract>(state: GameState, teamId: number, c: C): C {
  startContractNow(state, c);
  if (state.phase === "offseason-tag" && teamId === state.userTeamId) c.startsNextLeagueYear = true;
  return c;
}

/**
 * A new deal's charge on the meter the screens show (`screenCap`). In the tag
 * window that is the coming league year, where it charges its full year 1.
 */
function signingHit(state: GameState, c: Contract): number {
  return state.phase === "offseason-tag" && c.startsNextLeagueYear ? annualCapHit(c) : capHit(c);
}

/** Room a user signing must fit, on the same meter as `signingHit`. */
function signingRoom(state: GameState, teamId: number): number {
  return state.phase === "offseason-tag" && teamId === state.userTeamId
    ? tagWindowCap(state, teamId).space
    : teamCap(state, teamId).space;
}

function userReservesCampBill(state: GameState, teamId: number): boolean {
  return teamId === state.userTeamId
    && (state.phase === "offseason-fa" || state.phase === "offseason-tag");
}

function userFitsCapHit(state: GameState, teamId: number): boolean {
  return teamId === state.userTeamId && (
    state.phase === "offseason-fa" || state.phase === "offseason-tag"
    || state.phase === "offseason-draft" || state.phase === "offseason-final"
  );
}

/**
 * Dollars the user FA fill must leave untouched: the user's own upcoming
 * picks this draft, priced with `rookieContract` at the slot the current
 * order would give them. Those rookies are signed when he picks them.
 *
 * It no longer holds a one-year minimum for every camp street body
 * (`90 − 53 − picks`, about 37 × $795K ≈ $29M): since #288 nobody signs
 * those bodies for the user's club, so that hold was room he had but could
 * not spend through Auto-fix. Compensatory picks that are not on the save
 * yet are not invented here — awarding them would write rows before free
 * agency finishes, and the award itself moves as signings do.
 * `previewDraftPicks` does not draw and does not write.
 *
 * Zero for every CPU club, and for the user outside the tag and FA phases.
 */
export function userFaCampHold(state: GameState, teamId: number): number {
  if (!userReservesCampBill(state, teamId)) return 0;
  return projectedRookieBill(state, teamId).bill;
}

/** The rookie deals a club's unmade picks this draft will sign. */
export interface RookieBill {
  /** Picks still to be made this draft. */
  picks: number;
  /** Year-1 cap charge of those picks' rookie deals, priced at their slots. */
  bill: number;
}

/**
 * Projected rookie bill: every pick the club still has to make this draft,
 * priced with `rookieContract` at its slot. This is the one number the FA
 * camp hold (`userFaCampHold`), the review dialogs, the decision inbox and
 * the Finish the Draft confirm all read.
 *
 * Tag window and free agency: the slot list `previewDraftPicks` gives from
 * current projected order (including provisional FA awards, no draws, no
 * writes) — exactly the camp hold's figure. Draft phase: the live board's
 * unmade picks once it is built, so picks already made (their deals are
 * already on the books) are not counted twice. Zero once the draft is over
 * and outside these phases.
 *
 * `rookieContract` does not draw (`makeContract` voids its RNG), and a
 * rookie deal's year-1 charge is the same on both meters `screenCap` reads,
 * so this equals the charge the picks put on the cap when they are made.
 */
export function projectedRookieBill(state: GameState, teamId = state.userTeamId): RookieBill {
  const picks = unmadeDraftPicks(state).filter((p) => p.teamId === teamId);
  return { picks: picks.length, bill: rookieHits(state, picks) };
}

/**
 * `projectedRookieBill(state, id).bill` for every club, from one preview of
 * the board. CPU free agency holds this back at its cap checks
 * (`freeAgency.ts`) so the class it is about to draft still fits. No draw.
 */
export function rookieBillsByTeam(state: GameState): Map<number, number> {
  const byTeam = new Map<number, DraftPick[]>();
  for (const pick of unmadeDraftPicks(state)) {
    const arr = byTeam.get(pick.teamId) ?? [];
    arr.push(pick);
    byTeam.set(pick.teamId, arr);
  }
  const out = new Map<number, number>();
  for (const [teamId, picks] of byTeam) out.set(teamId, rookieHits(state, picks));
  return out;
}

/** Reprice this year's draft inventory on the proposed side of a trade.
 * A club already short may still improve its funding position. */
export function tradeRookieHold(state: GameState, id: number, out: import("../types").TradeAsset[],
  incoming: import("../types").TradeAsset[]) {
  const picks = unmadeDraftPicks(state);
  const has = (assets: typeof out, pick: DraftPick) => assets.some(a => a.kind === "pick" &&
    a.season === state.season && a.round === pick.round && a.originalTeamId === pick.originalTeamId);
  const own = picks.filter(p => p.teamId === id);
  return {before:rookieHits(state,own), after:rookieHits(state,picks.filter(p =>
    p.teamId === id ? !has(out,p) : has(incoming,p)))};
}

/** Every club's picks still to be made this draft (see `projectedRookieBill`). */
function unmadeDraftPicks(state: GameState): DraftPick[] {
  const phase = state.phase;
  if (phase !== "offseason-tag" && phase !== "offseason-fa" && phase !== "offseason-draft") return [];
  // draft.ts imports trades.ts, which imports this module. A top-level import
  // cycles. The preview is only needed when someone asks for the bill.
  const draft = require("./draft") as typeof import("./draft");
  const live = (phase === "offseason-draft" || state.economyVersion === 2) && state.draft && state.draft.season === state.season
    ? state.draft
    : null;
  if (live?.complete) return [];
  if (!live && phase === "offseason-fa" && state.settings?.difficulty) {
    // Price the class as if the market closed now, without awarding picks
    // on the live save. Later signings can change the compensatory order.
    const preview = {...state,pickOwners:[...(state.pickOwners ?? [])]};
    draft.awardCompensatoryPicks(preview,state.season);
    return draft.previewDraftPicks(preview,state.season);
  }
  return live
    ? live.picks.filter((p, i) => i >= live.onClock && p.playerId === null)
    : draft.previewDraftPicks(state, state.season);
}

function rookieHits(state: GameState, picks: readonly DraftPick[]): number {
  const draft = require("./draft") as typeof import("./draft");
  const rng = new Rng(1);
  let hits = 0;
  for (const pick of picks) {
    hits += capHit(draft.rookieContract(state, pick.round, rng, pick.pick));
  }
  return hits;
}

/** Room now (the `screenCap` meter) and what is left once the rookie bill lands. */
export interface RookieRoom extends RookieBill {
  /** Cap room now, on the meter the header and hub show this phase. */
  room: number;
  /** `room − bill`. Negative: over the cap at Roster Cutdown on rookie deals alone. */
  roomAfter: number;
}

/**
 * Projected room after rookies. The meter is `screenCap`'s: the coming
 * league year in the tag window (`tagWindowCap`), the current year after.
 */
export function projectedRoomAfterRookies(state: GameState, teamId = state.userTeamId): RookieRoom {
  const { picks, bill } = projectedRookieBill(state, teamId);
  const room = state.phase === "offseason-tag" ? tagWindowCap(state, teamId).space : teamCap(state, teamId).space;
  return { picks, bill, room, roomAfter: room - bill };
}

/** Room a user signing may use. `null` means the old unguarded path. */
function userSigningCeiling(state: GameState, teamId: number): number | null {
  if (!userFitsCapHit(state, teamId)) return null;
  return signingRoom(state, teamId) - userFaCampHold(state, teamId);
}

function projectedMarketHit(state: GameState, teamId: number, p: Player, rng: Rng): number {
  const apy = negotiatedApy(state, teamId, p, 1);
  const yrs = fillTerm(state, teamId, p, apy);
  return signingHit(state, startDealFor(
    state, teamId, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)),
  ));
}

/**
 * User FA/tag selector. Same ordering as `bestAffordable` (highest OVR under
 * the budget, first id wins a tie) but the budget is actual cap hit against
 * space minus the camp hold minus the open-spot reserve. No $993,750 floor.
 * CPU and camp street selection stay on `bestAffordable`.
 */
function bestUserAffordable(
  state: GameState, teamId: number, pos: Position | null, exclude: Position | null,
  respectMax: boolean, rng: Rng,
): Player | null {
  const slotsLeft = Math.max(0, ROSTER_LIMIT - rosterCount(state, teamId));
  const slotReserve = Math.max(0, slotsLeft - 1) * LEAGUE_MINIMUM * 1.3;
  const ceiling = signingRoom(state, teamId) - userFaCampHold(state, teamId) - slotReserve;
  let best: Player | null = null;
  for (const p of state.players) {
    if (p.teamId !== null || p.retired || p.prospect || isOnWaivers(state, p.id)) continue;
    if (pos !== null && p.pos !== pos) continue;
    if (exclude !== null && p.pos === exclude) continue;
    if (respectMax && atActiveMax(state, teamId, p.pos)) continue;
    if (respectMax && pos === null && userSpareSpecialist(state, teamId, p.pos)) continue;
    if (best && p.ovr <= best.ovr) continue;
    if (projectedMarketHit(state, teamId, p, rng) > ceiling) continue;
    best = p;
  }
  return best;
}

function chooseFill(
  state: GameState, teamId: number, rng: Rng,
  pos: Position | null, exclude: Position | null, respectMax: boolean,
): Player | null {
  if (userReservesCampBill(state, teamId)) {
    return bestUserAffordable(state, teamId, pos, exclude, respectMax, rng);
  }
  return bestAffordable(state, teamId, pos, exclude, respectMax);
}

function rollReplacement(rng: Rng, id: number, pos: Position, season: number, usedNames?: Set<string>): Player {
  return makePlayer(rng, id, {
    pos, usedNames,
    targetOvr: clamp(Math.round(rng.normal(56, 4)), 45, 66),
    age: rng.int(22, 28),
    season,
  });
}

/**
 * Street is empty. CPU behavior is unchanged: draw a body and sign it.
 * A user on the fit path peeks with a scratch RNG first. A miss does not
 * draw the parent and does not push a player.
 */
function signGenerated(
  state: GameState, teamId: number, rng: Rng, pos: Position, fitCap: boolean,
): boolean {
  const ceiling = userSigningCeiling(state, teamId);
  if (ceiling !== null) {
    if (minimumCapHit(state, rng, teamId) > ceiling) return false;
    const ghost = rollReplacement(new Rng(rng.state), state.nextPlayerId, pos, state.season);
    if (projectedMarketHit(state, teamId, ghost, new Rng(1)) > ceiling) return false;
  }
  const pick = generateReplacement(state, pos, rng);
  return signForFill(state, teamId, pick, rng, fitCap);
}

/** Any street body at or under the minimum-fill overall who fits an open position. */
function minimumFreeAgentAny(state: GameState, teamId: number): Player | null {
  let best: Player | null = null;
  for (const p of state.players) {
    if (p.teamId !== null || p.retired || p.prospect || isOnWaivers(state, p.id)) continue;
    if (p.ovr > USER_FILL_OVR) continue;
    if (atActiveMax(state, teamId, p.pos)) continue;
    if (best && (p.ovr < best.ovr || (p.ovr === best.ovr && p.id > best.id))) continue;
    best = p;
  }
  return best;
}

/**
 * Sign at the going rate, on a term appropriate to what he costs.
 * Refuses when the phase roster is already full so an in-season caller
 * cannot grow a club past 53 (90 in camp).
 */
function signAtMarket(state: GameState, teamId: number, p: Player, rng: Rng): boolean {
  if (p.teamId !== null || rosterCount(state, teamId) >= rosterLimit(state.phase)) return false;
  // Through the same ceiling as every other path. This one went straight to
  // `askingPrice` and bypassed it, which is how a contract reached 30% of the
  // cap while `negotiatedApy` was capping everything else at 22% — the comment
  // on MAX_CONTRACT_SHARE claimed no negotiation could exceed it and one
  // silently did.
  const apy = negotiatedApy(state, teamId, p, 1);
  const yrs = fillTerm(state, teamId, p, apy);
  const contract = startDealFor(state, teamId, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
  // User FA holds the draft/camp bill. User camp street fills stop when the
  // actual hit does not fit. CPU clubs are not this check.
  const ceiling = userSigningCeiling(state, teamId);
  if (ceiling !== null && signingHit(state, contract) > ceiling) return false;
  p.teamId = teamId;
  rosterMoved(state);
  assignJerseyOnJoin(state, p);
  p.contract = contract;
  clearRosterSlot(p);
  return true;
}

/** Post-carryover CPU refill: market deal if it fits, otherwise a minimum. */
function signForFill(
  state: GameState, teamId: number, p: Player, rng: Rng, fitCap: boolean,
): boolean {
  if (!fitCap || teamId === state.userTeamId) return signAtMarket(state, teamId, p, rng);
  if (signMarketIfFits(state, teamId, p, rng)) return true;
  return signMinimumIfFits(state, teamId, p.pos, rng);
}

export function fillRoster(
  state: GameState, teamId: number, rng: Rng,
  limit = rosterLimit(state.phase), stashPs = false,
  fitCap = false, balance = false,
): void {
  const cpuFit = fitCap && teamId !== state.userTeamId;
  // Closing a user roster is a depth repair. Market contracts belong on
  // the offer screen, including when a position is short on a full roster.
  const minimumOnly = state.economyVersion === 2 && teamId === state.userTeamId &&
    (state.phase === "offseason-final" || state.phase === "preseason");
  // 1. Position minimums first.
  for (const pos of Object.keys(POSITION_MIN) as Position[]) {
    while (positionCount(state, teamId, pos) < POSITION_MIN[pos]) {
      if (rosterCount(state, teamId) >= limit) {
        // Cut the worst player at an over-stocked position to make room.
        if (!cutWorstSurplus(state, teamId, pos, balance)) break;
      }
      // A post-carryover CPU refill does not draw a body it cannot sign.
      // Every other caller still generates, in the same place as before.
      // The user FA hold and the user cap-hit check live in chooseFill / signAtMarket.
      if (cpuFit && !minimumHitFits(state, teamId, rng)) break;
      if (minimumOnly) {
        if (signingRoom(state, teamId) < LEAGUE_MINIMUM) break;
        const depth = minimumFreeAgent(state, pos) ?? generateReplacement(state, pos, rng);
        if (!signMinimum(state, teamId, depth, rng)) break;
        continue;
      }
      const pick = chooseFill(state, teamId, rng, pos, null, false);
      if (pick) {
        if (!signForFill(state, teamId, pick, rng, cpuFit)) break;
      } else if (!signGenerated(state, teamId, rng, pos, cpuFit)) {
        break;
      }
    }
  }

  // 2. Season floor. Generate only here — a short club still needs 53,
  // even in camp. The board cap of 4 is not this floor. Open spots stay
  // under the position ceiling so a cheap punter cannot fill every hole.
  let guard = 0;
  if (minimumOnly) fillUserMinimum(state, teamId, rng);
  while (!minimumOnly && rosterCount(state, teamId) < ROSTER_LIMIT && guard++ < 120) {
    if (cpuFit && !minimumHitFits(state, teamId, rng)) break;
    let pick = chooseFill(state, teamId, rng, null, null, true);
    if (!pick) {
      const pos = positionUnderMax(state, teamId);
      if (!pos) break;
      if (!signGenerated(state, teamId, rng, pos, cpuFit)) break;
      continue;
    }
    if (atActiveMax(state, teamId, pick.pos)) break;
    if (!signForFill(state, teamId, pick, rng, cpuFit)) break;
  }

  // 3. Camp extras: fill toward the phase ceiling from the street. Do not
  // generate bodies — if the pool is empty, sit short of 90.
  if (limit > ROSTER_LIMIT) {
    guard = 0;
    while (rosterCount(state, teamId) < limit && guard++ < 200) {
      const pick = bestAffordable(state, teamId, null);
      if (!pick) break;
      if (!signAtMarket(state, teamId, pick, rng)) break;
    }
  }

  // 4. Trim only above the phase ceiling (90 in camp, 53 once the season locks).
  // Cutdown extras go to waivers; unclaimed may stash to the 16-man PS.
  guard = 0;
  while (rosterCount(state, teamId) > limit && guard++ < 120) {
    if (limit === ROSTER_LIMIT && cutSpareUserSpecialist(state, teamId)) continue;
    if (stashPs && practiceSquadCount(state, teamId) < PRACTICE_SQUAD_LIMIT) {
      if (moveWorstSurplus(state, teamId, null, "ps", balance)) continue;
    }
    if (!cutWorstSurplus(state, teamId, null, balance)) break;
  }

  // 5. Final 53 only. Matt SIGNED 2026-10-08: CPU clubs, at most 3 active QBs.
  // `stashPs` is the cutdown call (`reconcileRoster(..., 53, true)`).
  // Camp fill, newGame, and in-season auto-fix do not pass it.
  // The user seat is skipped inside `capQuarterbacksOn53`.
  if (stashPs && limit === ROSTER_LIMIT) {
    capQuarterbacksOn53(state, teamId, rng, cpuFit);
  }
}

/**
 * After the priority UDFA window: every CPU club fills toward 90 from
 * street FA / remaining undrafted. Round-robin so one club cannot empty the
 * pool. Does not generate replacements above 53. Does not raise the board
 * cap of 4.
 *
 * The user's club is not filled. Signing veterans the user never chose,
 * silently and against their cap, is doing the job for them (playtest
 * 2026-12-06 M1: 46 → 59 players, $39.8M → $0.5M). A short user camp is
 * theirs to fill with the roster tools; the cutdown (`finalizeOffseason`)
 * still brings the user to a legal 53, as it always has.
 */
export function fillCampRosters(state: GameState, rng: Rng): void {
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    const n = rosterCount(state, t.id);
    fillRoster(state, t.id, rng, Math.max(ROSTER_LIMIT, n));
  }
  // Only optional camp invitations remain. A small group of experienced
  // free agents waits for a roster opening rather than accepting a camp slot.
  // They remain in the ordinary market for signings and later CPU refills.
  const waiting = new Set<number>();
  if (state.economyVersion === 2) {
    const vets = state.players.filter(p => p.teamId === null && !p.retired && !p.prospect &&
      p.yearsPro > 0 && !isOnWaivers(state,p.id));
    for (const pos of POSITIONS) {
      const room = vets.filter(p => p.pos === pos).sort((a,b) => b.ovr - a.ovr || a.id - b.id);
      // Leave the first choice available for camp competition when possible.
      const start = room.length > STARTERS[pos] ? 1 : 0;
      for (const p of room.slice(start, start + STARTERS[pos])) waiting.add(p.id);
    }
  }
  // Leave room for last year's reserves who will clear during camp.
  const returning = new Map<number, number>();
  for (const p of state.players) {
    if (p.teamId !== null && p.status === "ir" && !p.retired && !p.prospect &&
        p.injuryWeeks > 0 && p.injuryWeeks <= PRESEASON_WEEKS) {
      returning.set(p.teamId, (returning.get(p.teamId) ?? 0) + 1);
    }
  }
  let guard = 0;
  while (guard++ < CAMP_ROSTER_LIMIT) {
    const order = rng.shuffle(state.teams.map((t) => t.id));
    let any = false;
    for (const teamId of order) {
      if (teamId === state.userTeamId) continue;
      if (rosterCount(state, teamId) + (returning.get(teamId) ?? 0) >= CAMP_ROSTER_LIMIT) continue;
      const pick = bestAffordable(state, teamId, null, null, false, waiting);
      if (!pick) {
        // The street is dry: sign an undrafted camp body, as real clubs fill
        // their 90 with undrafted rookies (nfl-reference §4 "Training-camp
        // roster cap (90)", §2.8). Since playtest 3 round 2 a man who sat
        // out a season retires, so the street no longer stocks every camp.
        // Cut at the 53 and unsigned all season, he retires and is pruned.
        const pos = positionUnderMax(state, teamId, "QB");
        if (!pos || !minimumHitFits(state, teamId, rng)) continue;
        if (!signGenerated(state, teamId, rng, pos, false)) continue;
        any = true;
        continue;
      }
      if (!signAtMarket(state, teamId, pick, rng)) continue;
      any = true;
    }
    if (!any) break;
  }
}

/**
 * Release the least valuable surplus man.
 *
 * This used to sort on raw `p.ovr`, and that was the single largest drain on
 * drafted careers in the game. A rookie is by construction the lowest-rated
 * man on a roster — he is twenty-two, he has not developed yet, and his whole
 * value is potential. So every draft class pushed its club over 53 and this
 * function cut the class straight back off again, before any of them played a
 * down. Seventh rounders had a median career of zero seasons against a real
 * two, and rounds 2-6 were surviving to their fourth season 15-20 points below
 * the real rate (`docs/nfl-reference.md` §2.2).
 *
 * `upgradeRoster` already argued this case in its own docstring — that a young
 * player with a high ceiling should be protected by the club's own valuation
 * rather than by a special case — and then this function, which does far more
 * cutting, ignored it. It also sat against the grain of the third invariant:
 * the game does not decide who plays by sorting on overall.
 *
 * Now it prices the same way `upgradeRoster` does, philosophy and cycle
 * included, plus the sunk draft capital that keeps a real club patient with
 * its own pick.
 */
function cutWorstSurplus(
  state: GameState, teamId: number, protectPos: Position | null, balance = false,
): boolean {
  return moveWorstSurplus(state, teamId, protectPos, "cut", balance);
}

/**
 * Active quarterbacks kept once the 53 is formed.
 * Matt SIGNED 2026-10-08: "CPU clubs keep at most 3 QBs on the 53."
 * The cutdown call is shared with the user seat. `capQuarterbacksOn53`
 * skips `state.userTeamId` (Matt SIGNED 2026-10-09), so that seat can
 * keep a fourth.
 * Not `POSITION_TARGET` — that target does not stop a fourth from surviving the surplus sort.
 */
export const QB_53_MAX = 3;

/** Worth the cutdown already uses. Lowest active QB above the cap is waived. */
function quarterbackKeepWorth(state: GameState, teamId: number, p: Player, posture: Posture): number {
  return evaluate(state, teamId, p, posture, POSITION_VALUE[p.pos]) + draftCapitalHold(p, state.season, state.economyVersion)
    + campNudge(state, p);
}

function cutWorstActiveQuarterback(state: GameState, teamId: number): boolean {
  const qbs = state.players.filter(
    (p) => p.teamId === teamId && p.pos === "QB" && !p.retired && !p.prospect && isActiveRoster(p),
  );
  if (qbs.length <= QB_53_MAX) return false;
  // One outlook for this sort. The roster does not change until the cut returns.
  const { posture } = teamOutlook(state, teamId);
  const unprotected = qbs.filter(p => !protectedRookie(state,p));
  const worst = firstAffordable(state, (unprotected.length ? unprotected : qbs).sort(
    (a, b) => quarterbackKeepWorth(state, teamId, a, posture) - quarterbackKeepWorth(state, teamId, b, posture) || a.id - b.id,
  ));
  if (!worst) return false;
  return cutPlayer(state, worst.id).ok;
}

/**
 * Waive active quarterbacks past the cap, then refill the 53 with non-QBs.
 * The fourth stays off the 53 even when the surplus sort would keep him.
 * Waived bodies still clear through waivers; this does not park them on the PS directly.
 * The user seat is not this cap.
 */
function capQuarterbacksOn53(state: GameState, teamId: number, rng: Rng, fitCap = false): void {
  if (teamId === state.userTeamId) return;
  const cpuFit = fitCap && teamId !== state.userTeamId;
  let guard = 0;
  while (positionCount(state, teamId, "QB") > QB_53_MAX && guard++ < 16) {
    if (!cutWorstActiveQuarterback(state, teamId)) break;
  }
  guard = 0;
  while (rosterCount(state, teamId) < ROSTER_LIMIT && guard++ < 16) {
    if (cpuFit && !minimumHitFits(state, teamId, rng)) break;
    const pos = positionUnderMax(state, teamId, "QB");
    const pick = (pos ? bestAffordable(state, teamId, null, "QB", true) : null)
      ?? (pos ? generateReplacement(state, pos, rng) : null);
    if (!pick || pick.pos === "QB" || atActiveMax(state, teamId, pick.pos)) break;
    if (!signForFill(state, teamId, pick, rng, cpuFit)) break;
  }
}

/**
 * Open one active slot so a CPU return from IR can land.
 * Practice squad first. Cutting is the fallback when the squad is full,
 * so a claim is not waived back onto the wire the same week.
 */
export function freeActiveSlot(state: GameState, teamId: number): boolean {
  if (practiceSquadCount(state, teamId) < PRACTICE_SQUAD_LIMIT) {
    // A practice-squad deal replaces his contract (playtest 3). Parking must
    // not cost room: what the release saves this year (his hit, less the base
    // already paid and any guarantee left) has to cover the squad deal.
    // Parking used to be free (he kept his deal); a club at the line would
    // otherwise go over on the next move of the same week. The least
    // valuable spare man whose parking pays for itself goes; if none does,
    // the cut below, as before.
    const saves = (p: Player) => capHit(p.contract) - departingPaidOut(state, p.contract!)
      - deadMoney(p.contract) - capHit(practiceSquadContract(state, p));
    const target = surplusOrder(state, teamId, null).candidates
      .find((p) => p.contract && practiceSquadEligible(state, p, teamId) && saves(p) >= 0);
    if (target && placeOnPs(state, target.id).ok) {
      signPracticeSquadContract(state, target, teamId);
      return true;
    }
  }
  return cutWorstSurplus(state, teamId, null);
}

function inSeasonRosterPhase(state: GameState): boolean {
  return state.phase === "regular" || state.phase === "playoffs";
}

/**
 * CPU clubs only. Drop active bodies past the phase limit, then past the
 * position ceiling. Does not draw. Returns true when a CPU club is left
 * short of the limit and needs a fill. The user seat is never cut.
 */
export function trimCpuRosterSanity(state: GameState): boolean {
  if (!inSeasonRosterPhase(state)) return false;
  const hold = rosterLimit(state.phase);
  let short = false;
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    let guard = 0;
    while (rosterCount(state, t.id) > hold && guard++ < 80) {
      if (!cutWorstSurplus(state, t.id, null)) break;
    }
    for (const pos of POSITIONS) {
      while (positionCount(state, t.id, pos) > activeLimit(state, t.id, pos) && guard++ < 120) {
        if (!cutWorstActiveAt(state, t.id, pos)) break;
      }
    }
    if (rosterCount(state, t.id) < hold) short = true;
  }
  return short;
}

/** Sign into CPU clubs that a sanity trim left short. No-op when nobody is short. */
export function fillCpuRosterShortfall(state: GameState, rng: Rng): void {
  if (!inSeasonRosterPhase(state)) return;
  const hold = rosterLimit(state.phase);
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    if (rosterCount(state, t.id) < hold) fillOpenActiveSlots(state, t.id, rng);
  }
}

/**
 * Preseason desk, after settleWaivers. CPU clubs only.
 *
 * `enforceCap` cuts until cap space is positive and does not refill, so a
 * club can sit at 45–52 with room left. The in-season ceiling trim does not
 * run in preseason, so an extra punter, tight end, or safety can sit on that
 * 53 too. Trim the ceiling, then the same reconcile the negative-space
 * legalize already uses — including when space is already non-negative.
 * The user seat is not refilled and not trimmed.
 */
export function refillCpuRostersAfterWaivers(state: GameState, rng: Rng): void {
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    let guard = 0;
    for (const pos of POSITIONS) {
      while (positionCount(state, t.id, pos) > activeLimit(state, t.id, pos) && guard++ < 120) {
        if (!cutWorstActiveAt(state, t.id, pos)) break;
      }
    }
    if (rosterCount(state, t.id) < ROSTER_LIMIT || teamCap(state, t.id).space < 0) {
      // Still the post-carryover book. A saving release, else the smallest
      // hit that covers the hole. Not the cutdown's largest-hit resort.
      reconcileRoster(state, t.id, rng, ROSTER_LIMIT, true, true);
    }
  }
}

const USER_FILL_OVR = 66;

function userFillPosition(state: GameState, teamId: number): Position | null {
  let best: Position | null = null;
  let bestScore = 0;
  for (const pos of POSITIONS) {
    if (userSpareSpecialist(state, teamId, pos)) continue;
    const n = positionCount(state, teamId, pos);
    const room = POSITION_ACTIVE_MAX[pos] - n;
    if (room <= 0) continue;
    const minGap = Math.max(0, POSITION_MIN[pos] - n);
    const targetGap = Math.max(0, POSITION_TARGET[pos] - n);
    const score = minGap * 1000 + targetGap * 50 + room;
    if (score > bestScore) {
      bestScore = score;
      best = pos;
    }
  }
  return best;
}

function minimumFreeAgent(state: GameState, pos: Position): Player | null {
  let best: Player | null = null;
  for (const p of state.players) {
    if (p.teamId !== null || p.retired || p.prospect || isOnWaivers(state, p.id)) continue;
    if (p.pos !== pos || p.ovr > USER_FILL_OVR) continue;
    if (best && (p.ovr < best.ovr || (p.ovr === best.ovr && p.id > best.id))) continue;
    best = p;
  }
  return best;
}

function signMinimum(state: GameState, teamId: number, p: Player, rng: Rng): number {
  if (rosterCount(state, teamId) >= rosterLimit(state.phase)) return 0;
  if (atActiveMax(state, teamId, p.pos)) return 0;
  const contract = startDealFor(state, teamId, leagueContract(state, rng, LEAGUE_MINIMUM, 1, state.season, 0));
  const hit = signingHit(state, contract);
  if (hit > signingRoom(state, teamId)) return 0;
  p.teamId = teamId;
  rosterMoved(state);
  assignJerseyOnJoin(state, p);
  p.contract = contract;
  clearRosterSlot(p);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} signed ${p.firstName} ${p.lastName} (${p.pos}) — 1yr league minimum`,
  });
  return hit;
}

/**
 * User auto-fill. One-year league-minimum deals at the positions the club
 * is short, never past the position ceiling, and never a cut. A star on
 * the street is left there — this button does not spend the cap.
 *
 * It fills to the season's 53, not the camp ceiling of 90 (playtest 3 m5:
 * a camp four short of 53 took 20 minimum deals the cutdown then released).
 */
export function fillUserMinimum(
  state: GameState, teamId: number, rng: Rng,
): { signed: number; spent: number } {
  let signed = 0;
  let spent = 0;
  let guard = 0;
  const target = Math.min(rosterLimit(state.phase), ROSTER_LIMIT);
  while (rosterCount(state, teamId) < target && guard++ < 90) {
    const pos = userFillPosition(state, teamId);
    if (!pos) break;
    const pick = minimumFreeAgent(state, pos) ?? generateReplacement(state, pos, rng);
    const hit = signMinimum(state, teamId, pick, rng);
    if (hit <= 0) break;
    signed++;
    spent += hit;
  }
  return { signed, spent };
}

// A roster can be full and still unable to field a unit. Price the replacement
// before waiving anyone, including the guaranteed money if the cut clears.
export function coverCpuPositions(state: GameState, teamId: number, rng: Rng): boolean {
  if (state.economyVersion !== 2 || teamId === state.userTeamId || !inSeasonRosterPhase(state)) return false;
  let changed = false;
  const active = teamRoster(state, teamId).filter(isActiveRoster);
  const count = activeAt(active);
  const available = (p: Player) => !p.injuryWeeks && !isHoldoutInactive(state,p);
  const healthy = activeAt(active.filter(available));
  const need = (pos: Position) => Math.max(POSITION_MIN[pos] - (count.get(pos) ?? 0),
    STARTERS[pos] - (healthy.get(pos) ?? 0));
  const priorities = POSITIONS.filter(pos => need(pos) > 0).sort((a,b) => {
    const rank = (pos: Position) => (healthy.get(pos) ?? 0) >= STARTERS[pos] ? 2
      : pos === "QB" || pos === "K" || pos === "P" ? 0 : 1;
    return rank(a) - rank(b);
  });
  for (const pos of priorities) {
    while (need(pos) > 0) {
      const urgent = (healthy.get(pos) ?? 0) < STARTERS[pos];
      // If even the replacement is unavailable, another cross-position
      // cut cannot help. Use legal IR first, then a depth contract at the
      // same position. Never waive an early rookie or a long-term starter.
      const capped = atActiveMax(state,teamId,pos);
      const blocked = capped ? teamRoster(state,teamId).filter(p =>
        isActiveRoster(p) && p.pos === pos && !available(p)) : [];
      const reserve = blocked.find(canDesignateIr);
      if (reserve && designateIr(state,reserve.id).ok) {
        count.set(pos,count.get(pos)!-1);
        changed = true;
        continue;
      }
      const full = rosterCount(state,teamId) >= ROSTER_LIMIT;
      const expendable = (p: Player) => !(p.draftedRound && p.draftedRound <= 3 && p.yearsPro === 0);
      const spare = capped ? blocked.filter(p => expendable(p) && p.contract?.years === 1 &&
        capHit(p.contract) <= 2 * LEAGUE_MINIMUM).sort((a,b) => a.ovr-b.ovr || a.id-b.id)
        : full ? surplusOrder(state,teamId,pos).candidates.filter(p =>
          available(p) && (healthy.get(p.pos) ?? 0) > STARTERS[p.pos] && expendable(p)) : [];
      if ((full || capped) && !spare.length) break;
      const squad = teamRoster(state, teamId).filter(p => p.status === "ps" && p.pos === pos &&
        available(p) && elevationsLeft(p) > 0).sort((a,b) => b.ovr-a.ovr || a.id-b.id)[0];
      const room = teamCap(state, teamId, true).space;
      const budget = Math.max(LEAGUE_MINIMUM, Math.min(2 * LEAGUE_MINIMUM, room));
      const street = squad ? [] : state.players.filter(p => p.teamId === null && !p.retired && !p.prospect &&
        available(p) && p.pos === pos && !isOnWaivers(state,p.id))
        .map(p => ({p, ask: Math.max(freeAgentMinimum(state,p), trueAskingPrice(state,p))}))
        .filter(x => x.ask <= 2 * LEAGUE_MINIMUM)
        .sort((a,b) => Number(b.ask <= budget) - Number(a.ask <= budget) ||
          (a.ask <= budget ? b.p.ovr-a.p.ovr : a.ask-b.ask) || a.p.id-b.p.id);
      const recruit = squad ?? street[0]?.p ?? rollReplacement(rng,state.nextPlayerId,pos,state.season,namePool(state.players));
      const deal = squad ? null : startContractNow(state,freeAgentContract(state,recruit,rng,
        street[0]?.ask ?? Math.max(freeAgentMinimum(state,recruit),trueAskingPrice(state,recruit)),1));
      const cost = deal ? capHit(deal) : promotionCost(state,recruit);
      const cut = spare.find(p => room + releaseRoom(state,p) >= cost);
      if ((full || capped) ? !cut : room < cost) {
        if (!urgent) break;
        const extra = cost - room - (spare.length ? Math.max(...spare.map(p => releaseRoom(state,p))) : 0);
        const convert = teamRoster(state,teamId).filter(p => !spare.includes(p) && isActiveRoster(p))
          .map(p => ({p, quote:restructurePreview(state,teamId,p)}))
          .filter(x => x.quote.ok && x.quote.savings >= extra)
          .sort((a,b) => a.quote.savings-b.quote.savings)[0];
        if (!convert || !applyRestructure(state,teamId,convert.p.id).ok) break;
        continue;
      }
      if (cut) {
        if (!cutPlayer(state,cut.id).ok) break;
        count.set(cut.pos,count.get(cut.pos)!-1);
        if (!capped) healthy.set(cut.pos,healthy.get(cut.pos)!-1);
      }
      if (deal) {
        if (!street.length) {
          state.nextPlayerId++;
          state.players.push(recruit);
        }
        recruit.teamId = teamId;
        recruit.contract = deal;
        clearRosterSlot(recruit);
        rosterMoved(state);
        assignJerseyOnJoin(state,recruit);
        pushLog(state,{season:state.season,week:state.week,kind:"transaction",
          text:state.teams[teamId].abbr + " signed " + recruit.firstName + " " + recruit.lastName + " (" + pos + ") for depth."});
      } else if (!elevateFromPs(state,recruit.id).ok) break;
      count.set(pos,(count.get(pos) ?? 0)+1);
      healthy.set(pos,(healthy.get(pos) ?? 0)+1);
      changed = true;
    }
  }
  return changed;
}

/**
 * Sign into open 53 slots only. Never cuts or stashes — IR already made the
 * room. Position mins first, then any street / generated body up to 53.
 */
export function fillOpenActiveSlots(state: GameState, teamId: number, rng: Rng): void {
  const hold = rosterLimit(state.phase);
  for (const pos of Object.keys(POSITION_MIN) as Position[]) {
    while (positionCount(state, teamId, pos) < POSITION_MIN[pos]) {
      if (rosterCount(state, teamId) >= hold) break;
      const pick = bestAffordable(state, teamId, pos) ?? generateReplacement(state, pos, rng);
      if (!signAtMarket(state, teamId, pick, rng)) break;
    }
  }
  let guard = 0;
  while (rosterCount(state, teamId) < ROSTER_LIMIT && rosterCount(state, teamId) < hold && guard++ < 120) {
    let pick = bestAffordable(state, teamId, null, null, true);
    if (!pick) {
      const pos = positionUnderMax(state, teamId);
      if (!pos) break;
      pick = generateReplacement(state, pos, rng);
    }
    if (atActiveMax(state, teamId, pick.pos)) break;
    if (!signAtMarket(state, teamId, pick, rng)) break;
  }
}

function surplusWorth(state: GameState, teamId: number, p: Player, posture: Posture): number {
  return evaluate(state, teamId, p, posture, POSITION_VALUE[p.pos]) + draftCapitalHold(p, state.season, state.economyVersion)
    + campNudge(state, p);
}

/** Active counts for one club. Same predicate `positionCount` uses, on the roster already filtered. */
function activeAt(roster: readonly Player[]): Map<Position, number> {
  const counts = new Map<Position, number>();
  for (const p of roster) counts.set(p.pos, (counts.get(p.pos) ?? 0) + 1);
  return counts;
}

/** Active men a club can spare at their position, least valuable first. */
function surplusOrder(
  state: GameState, teamId: number, protectPos: Position | null,
): { candidates: Player[]; counts: Map<Position, number> } {
  const roster = state.players.filter(
    (p) => p.teamId === teamId && !p.retired && !p.prospect && isActiveRoster(p)
  );
  const counts = activeAt(roster);
  // One outlook for this sort. Cutting happens after the order is chosen.
  const { posture } = teamOutlook(state, teamId);
  const candidates = roster.filter((p) => {
    if (protectPos && p.pos === protectPos) return false;
    return (counts.get(p.pos) ?? 0) > POSITION_MIN[p.pos];
  });
  candidates.sort((a, b) => surplusWorth(state, teamId, a, posture) - surplusWorth(state, teamId, b, posture) || a.id - b.id);
  return { candidates, counts };
}

// A player acquired at final cuts already won a spot. Prefer other
// discretionary releases, while still allowing mandatory cap/position cuts.
export function justBoughtAtCutdown(state: GameState, p: Player): boolean {
  const trade = p.lastTrade;
  if (!trade?.cutdown || trade.teamId !== p.teamId || p.teamId === state.userTeamId) return false;
  // The waiver chain runs immediately after rolling the calendar.
  return (state.phase === "offseason-final" && trade.season === state.season) ||
    (state.phase === "preseason" && trade.season + 1 === state.season);
}

function excessUserQb(state: GameState, candidates: Player[]): Player | undefined {
  const qbs = candidates.filter(p => p.pos === "QB");
  if (qbs.length <= POSITION_ACTIVE_MAX.QB) return;
  const ranked = [...qbs].sort((a,b) => b.ovr - a.ovr || a.id - b.id);
  const healthy = ranked.filter(p => p.injuryWeeks <= 0).slice(0,2);
  const starter = state.teams[state.userTeamId].depthChart.QB[0];
  const protectedQbs = new Set([ranked[0].id, starter, ...healthy.map(p => p.id)]);
  return firstAffordable(state,qbs.filter(p => !protectedQbs.has(p.id) && cutAffordable(state,p)));
}

// Called only on a review copy, before the GM accepts a voluntary rebalance.
export function trimExtraUserQbs(state: GameState): void {
  const id = state.userTeamId;
  while (positionCount(state,id,"QB") > POSITION_ACTIVE_MAX.QB) {
    const extra = excessUserQb(state,surplusOrder(state,id,null).candidates);
    if (!extra || !cutPlayer(state,extra.id).ok) break;
  }
}

function worstSurplus(
  state: GameState, teamId: number, protectPos: Position | null, balance = false,
): Player | null {
  const { candidates, counts } = surplusOrder(state, teamId, protectPos);
  if (teamId === state.userTeamId) {
    // Protect the best healthy pair, not every camp arm. Even a thin room
    // can lose its fourth QB without making the backup situation worse.
    // Legacy unattended cutdowns retain their signed keep-QBs-last order.
    // Reviewed plans opt into position balancing on every save version.
    if ((balance || state.economyVersion === 2) && (counts.get("QB") ?? 0) > POSITION_ACTIVE_MAX.QB) {
      const extra = excessUserQb(state,candidates);
      if (extra) return extra;
    }
    if (balance) {
      const over = overStockedSurplus(state, teamId, candidates, counts);
      if (over) return over;
    }
    return userWorstSurplus(state, teamId, candidates);
  }
  return firstAffordable(state, candidates.filter(p => !protectedRookie(state,p) && !justBoughtAtCutdown(state,p)))
    ?? firstAffordable(state, candidates.filter(p => !protectedRookie(state,p)))
    ?? firstAffordable(state,candidates) ?? null;
}

/**
 * User seat (playtest 2, 2026-12-08, N1): the cutdown released QB2 Trey
 * Dabney to make room for an OG, and injuries then left a 49-OVR QB as the
 * only healthy one. A non-quarterback goes first. A quarterback is cut only
 * when the healthy backup left behind is at or above the thin-room floor
 * (`THIN_QB2_OVR`, #291). `candidates` is already in cut order. CPU clubs
 * never reach this.
 */
function userWorstSurplus(state: GameState, teamId: number, candidates: Player[]): Player | null {
  const nonQb = firstAffordable(state, candidates.filter((p) => p.pos !== "QB"));
  if (nonQb) return nonQb;
  const safe = candidates.filter((p) => p.pos === "QB" && qbCutKeepsBackup(state, teamId, p));
  return firstAffordable(state, safe) ?? null;
}

/**
 * User seat, the reviewed cutdown and Auto-fix only (playtest 3 m5): a
 * surplus cut comes from an over-stocked position first, so the 53 keeps a
 * sensible shape. Past the active ceiling (`POSITION_ACTIVE_MAX`) first,
 * then past the depth target (`POSITION_TARGET`); within a tier, the same
 * cut order. A quarterback still goes only when the backup left behind is
 * at or above the thin-room floor. Null when nothing is over-stocked, and
 * the ordinary user order decides. Headless runs and CPU clubs never pass
 * `balance`, so their cuts do not move.
 */
function overStockedSurplus(
  state: GameState, teamId: number, candidates: Player[], counts: Map<Position, number>,
): Player | null {
  const cuttable = (p: Player) => p.pos !== "QB" || qbCutKeepsBackup(state, teamId, p);
  for (const ceiling of [POSITION_ACTIVE_MAX, POSITION_TARGET]) {
    const pool = candidates.filter((p) => (counts.get(p.pos) ?? 0) > ceiling[p.pos] && cuttable(p));
    const pick = firstAffordable(state, pool);
    if (pick) return pick;
  }
  return null;
}

/** After cutting `qb`, the second-best healthy active quarterback is at or above the floor. */
export function qbCutKeepsBackup(state: GameState, teamId: number, qb: Player): boolean {
  const left = state.players
    .filter((p) => p.teamId === teamId && p.pos === "QB" && p.id !== qb.id && !p.retired && !p.prospect
      && isActiveRoster(p) && p.injuryWeeks <= 0)
    .sort((a, b) => b.ovr - a.ovr || a.id - b.id);
  return left.length >= 2 && left[1].ovr >= THIN_QB2_OVR;
}

function cutWorstActiveAt(state: GameState, teamId: number, pos: Position): boolean {
  const roster = state.players.filter(
    (p) => p.teamId === teamId && p.pos === pos && !p.retired && !p.prospect && isActiveRoster(p)
  );
  // The filter is already this position, so the length is the active tally.
  if (roster.length <= activeLimit(state, teamId, pos)) return false;
  const { posture } = teamOutlook(state, teamId);
  roster.sort((a, b) => surplusWorth(state, teamId, a, posture) - surplusWorth(state, teamId, b, posture) || a.id - b.id);
  const target = firstAffordable(state,roster.filter(p => !protectedRookie(state,p))) ?? firstAffordable(state, roster);
  return !!target && cutPlayer(state, target.id).ok;
}

/**
 * User seat, trimming to 53: a second kicker or punter goes before a needed
 * body. Lowest keep-worth of the pair, same order the surplus cut uses.
 */
function cutSpareUserSpecialist(state: GameState, teamId: number): boolean {
  if (teamId !== state.userTeamId) return false;
  for (const pos of ["K", "P"] as const) {
    const roster = state.players.filter(
      (p) => p.teamId === teamId && p.pos === pos && !p.retired && !p.prospect && isActiveRoster(p),
    );
    if (roster.length <= 1) continue;
    const { posture } = teamOutlook(state, teamId);
    roster.sort((a, b) => surplusWorth(state, teamId, a, posture) - surplusWorth(state, teamId, b, posture) || a.id - b.id);
    const target = firstAffordable(state, roster);
    if (target && cutPlayer(state, target.id).ok) return true;
  }
  return false;
}

function moveWorstSurplus(
  state: GameState, teamId: number, protectPos: Position | null, dest: "cut" | "ps", balance = false,
): boolean {
  // `dest` stays in the signature because cutdown asks for a practice-squad
  // park. Doing that here would skip waivers on the camp cut. The in-season
  // slot free parks on its own; this path still waives.
  void dest;
  const target = worstSurplus(state, teamId, protectPos, balance);
  if (!target) return false;
  cutPlayer(state, target.id);
  return true;
}

/** One open tryout per camp. Unsigned players enter the ordinary market.
 * A separate stream keeps scouting a class independent of game results. */
export function inviteCampTryouts(state: GameState): number {
  if (state.phase !== "offseason-final" || state.campTryoutYear === state.season + 1) return 0;
  const rng = featureChildRng(state, "campTryouts");
  const start = state.players.length;
  for (const pos of POSITIONS) {
    for (let i = 0; i < Math.max(2, POSITION_MIN[pos]); i++) generateReplacement(state, pos, rng);
  }
  state.campTryoutYear = state.season + 1;
  rosterMoved(state);
  return state.players.length - start;
}

function generateReplacement(state: GameState, pos: Position, rng: Rng): Player {
  const p = rollReplacement(rng, state.nextPlayerId++, pos, state.season, namePool(state.players));
  state.players.push(p);
  return p;
}

/**
 * Spend up to the league floor.
 *
 * Nothing used to make a club spend money. A team that lost a lot of contracts
 * in one offseason filled its roster with minimum deals and simply stayed
 * there: measured over twenty seasons, some franchise was sitting at 20-30% of
 * the cap EVERY year, fielding replacement level and losing without ever
 * choosing to. Real leagues have a floor for exactly this reason.
 *
 * It spends by UPGRADING, not by adding — sign a better free agent at a
 * position, release the worst body there — so the roster stays at 53 and the
 * position minimums are never disturbed.
 */
export function spendToFloor(state: GameState, teamId: number, rng: Rng): void {
  if (state.economyVersion === 2) return;
  const capInfo = teamCap(state, teamId);
  const floor = capInfo.cap * SPEND_FLOOR;
  let guard = 0;

  while (payroll(state, teamId) < floor && guard++ < 100) {
    const space = teamCap(state, teamId).space;
    if (space <= LEAGUE_MINIMUM) break;

    // A club that has to spend bids above the market. This is not a cheat, it
    // is the single most reliable behaviour of a bad team with cap room.
    const shortfall = clamp((floor - payroll(state, teamId)) / floor, 0, 1);
    const overpay = 1 + shortfall * 1.6;

    // Active only. Cutting a practice-squad or IR body for an active signing
    // adds a man to the 53.
    const roster = state.players.filter(
      (p) => p.teamId === teamId && !p.retired && !p.prospect && isActiveRoster(p)
    );
    const worstAt = new Map<Position, Player>();
    for (const p of roster) {
      const cur = worstAt.get(p.pos);
      if (!cur || p.ovr < cur.ovr) worstAt.set(p.pos, p);
    }

    let best: Player | null = null;
    let replaced: Player | null = null;
    let bestGain = 0;

    for (const fa of state.players) {
      if (fa.teamId !== null || fa.retired || fa.prospect || isOnWaivers(state, fa.id)) continue;
      const out = worstAt.get(fa.pos);
      if (!out) continue;
      const gain = fa.ovr - out.ovr;
      if (gain <= 1 || gain <= bestGain) continue;

      const apy = negotiatedApy(state, teamId, fa, overpay);
      // No second starter's deal at QB (`cpuQbPlan`). The paid incumbent he
      // would replace is not the cheapest man in the room, so pass.
      const plan = cpuQbPlan(state, teamId, fa, fa.ovr);
      if (apy > plan.ceiling || plan.moveOn) continue;
      const yrs = suggestedYears(fa);
      const probe = startContractNow(state, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
      // The upgrade has to fit once the outgoing player's hit comes off.
      if (capHit(probe) - capHit(out.contract) + deadMoney(out.contract) > space) continue;

      best = fa;
      replaced = out;
      bestGain = gain;
    }

    if (!best || !replaced) {
      // Nothing left worth buying. A club can still convert space into payroll
      // the way real ones do: extend its own young players a year early, at the
      // market rate they would command anyway. This always has candidates,
      // which is what makes the floor reachable rather than aspirational.
      if (!extendOwnPlayer(state, teamId, space, overpay, rng)) break;
      continue;
    }

    cutPlayer(state, replaced.id);
    const apy = negotiatedApy(state, teamId, best, overpay);
    const yrs = suggestedYears(best);
    best.teamId = teamId;
    rosterMoved(state);
    assignJerseyOnJoin(state, best);
    best.contract = startContractNow(state, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
    pushLog(state, {
      season: state.season, week: state.week, kind: "transaction",
      text: `${state.teams[teamId].abbr} signed ${best.firstName} ${best.lastName} (${best.pos}, ${best.ovr} OVR) — ${yrs}yr / $${(apy / 1e6).toFixed(1)}M per year`,
    });
  }
}

/**
 * After the post-carryover cover. A CPU club that is already legal spends
 * back toward `SPEND_FLOOR` on the same path as `spendToFloor`. A signing
 * that does not fit is refused there. The user seat is not this spend.
 * Clubs already at the floor return without a draw.
 */
export function spendLegalCpuBackToFloor(state: GameState, rng: Rng): void {
  if (state.economyVersion === 2) return;
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    if (teamCap(state, t.id).space < 0) continue;
    if (rosterCount(state, t.id) !== ROSTER_LIMIT) continue;
    spendToFloor(state, t.id, rng);
  }
}

/**
 * Competition for roster spots — the missing cutdown.
 *
 * `scripts/careers.ts` found that 84% of fourth-round picks were still on a
 * roster in year three against a real 42.6%, and that a seventh rounder became
 * a multi-year starter 15.5% of the time against a real 5.9%. The cause was
 * structural rather than a bad constant: a player was only ever released when
 * his club was over the cap or over 53, and a rookie on a minimum deal is
 * never either. Nobody in the league lost a job on merit.
 *
 * The real analogue is the annual cutdown. Ninety men report, fifty-three stay,
 * and every roster spot is contested every single year. This does the same job
 * with the pieces already here: each club compares the weakest man at each
 * position against the open market and takes the better player.
 *
 * `spendToFloor` already did exactly this, but only for clubs below the
 * spending floor — and the median club sits at 92% of the cap, so in practice
 * it almost never ran. Two things are different here beyond removing that gate:
 *
 *   - The comparison is on `evaluate()` rather than raw OVR, so a young player
 *     with a high ceiling is protected by the club's own valuation instead of
 *     by a special case. That is what gives high picks the longer rope they
 *     get in reality, and it makes the rope vary by front office: a
 *     risk-tolerant, youth-preferring club holds its projects, a win-now club
 *     cuts them for a finished veteran.
 *   - There is no overpay. A club upgrading from a position of strength pays
 *     the market, not a premium.
 */
export const UPGRADE_MARGIN = 4;

/** Swaps per club per offseason. A cutdown, not a teardown. */
export const MAX_UPGRADES = 10;

/**
 * How much extra rope a club gives its own recent draft pick, in OVR points.
 *
 * The docstring above claims `evaluate()` alone protects a young player with a
 * high ceiling. It does not protect him enough: with this function running ten
 * swaps a club a year against a 420-man camp pool, fourth-round picks were
 * surviving to their fourth season 52.9% of the time against a real 70.7%, and
 * a seventh rounder's median career was zero seasons against a real two.
 *
 * The missing force is sunk draft capital. Teams demonstrably over-value their
 * own picks — it is the central finding of Massey & Thaler's "The Loser's
 * Curse" — and the effect is not a bias the game should correct away, it is
 * the mechanism behind a real number in `docs/nfl-reference.md` §2.7: a first
 * rounder who has not started by year three still becomes a starter 42% of the
 * time, because his club keeps giving him chances that a comparable undrafted
 * player never gets.
 *
 * Scaled by round and decaying across the rookie deal, so a first rounder is
 * nearly uncuttable as a rookie and merely favoured by year four, while a
 * seventh rounder gets a nudge. Undrafted players get nothing, which is why
 * they wash out at the rate they do.
 */
const ROUND_HOLD: Record<number, number> = { 1: 14, 2: 10, 3: 7, 4: 5, 5: 4, 6: 3, 7: 2 };

export function draftCapitalHold(p: Player, season: number, economyVersion?: number): number {
  if (p.draftedRound === null || p.draftClassSeason === null) return 0;
  const yearsIn = season - p.draftClassSeason;
  if (yearsIn < 0 || yearsIn > ROOKIE_HOLD_YEARS) return 0;
  // Give each class a chance to earn a job. Once a player has film,
  // taper the draft preference over his first three camps.
  if (economyVersion === 2) {
    const premium = [0,14,13,12,11,10,9,8][p.draftedRound] ?? 0;
    return premium * Math.max(0,1-yearsIn/3);
  }
  const base = ROUND_HOLD[p.draftedRound] ?? 0;
  const hold = base * (1 - yearsIn / (ROOKIE_HOLD_YEARS + 1));
  // Camp rope for the 65-to-53 trim. R7 year-0 stays +8 (PR #8) and decays
  // through the second cutdown. R6 needs a third camp to reach the traced
  // median of 4; R1–R5 already clear the trim on the table.
  if (p.draftedRound === 7 && yearsIn <= 1) {
    return hold + 8 * (1 - yearsIn / 2);
  }
  if (p.draftedRound === 6 && yearsIn <= 2) {
    return hold + 5 * (1 - yearsIn / 3);
  }
  return hold;
}

/** Seasons of rookie-deal protection. The hold is gone once he is paid. */
const ROOKIE_HOLD_YEARS = 4;

export function upgradeRoster(state: GameState, teamId: number, rng: Rng): number {
  const { posture } = teamOutlook(state, teamId);
  const val = (p: Player) => evaluate(state, teamId, p, posture, POSITION_VALUE[p.pos]);
  /**
   * The club's own men are priced with the draft capital already spent on
   * them, and (packet B, off by default) how their camp went.
   */
  const held = (p: Player) => val(p) + draftCapitalHold(p, state.season, state.economyVersion) + campNudge(state, p);
  let swaps = 0;

  while (swaps < MAX_UPGRADES) {
    const space = teamCap(state, teamId).space;
    const roster = state.players.filter(
      (p) => p.teamId === teamId && !p.retired && !p.prospect && p.contract && isActiveRoster(p)
    );

    // The weakest man at each position, by the club's own valuation.
    const worstAt = new Map<Position, Player>();
    for (const p of roster) {
      if (positionCount(state, teamId, p.pos) <= POSITION_MIN[p.pos]) continue;
      // An upgrade is a choice. Not one that pays a man in full to leave.
      if (cutFreesNothing(p) || protectedRookie(state,p) || justBoughtAtCutdown(state,p)) continue;
      const cur = worstAt.get(p.pos);
      if (!cur || held(p) < held(cur)) worstAt.set(p.pos, p);
    }

    let best: Player | null = null;
    let replaced: Player | null = null;
    let bestGain = UPGRADE_MARGIN;

    for (const fa of state.players) {
      if (fa.teamId !== null || fa.retired || fa.prospect || isOnWaivers(state, fa.id)) continue;
      const out = worstAt.get(fa.pos);
      if (!out) continue;
      const gain = val(fa) - held(out);
      if (gain <= bestGain) continue;

      const apy = negotiatedApy(state, teamId, fa, 1);
      // Same rule at QB: a backup's price behind a paid starter.
      const plan = cpuQbPlan(state, teamId, fa, fa.ovr);
      if (apy > plan.ceiling || plan.moveOn) continue;
      const yrs = marketTerm(state, teamId, fa, apy, suggestedYears(fa));
      const probe = startContractNow(state, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
      // Has to fit once the outgoing man's hit comes off and his dead money on.
      if (capHit(probe) - capHit(out.contract) + deadMoney(out.contract) > space) continue;

      best = fa;
      replaced = out;
      bestGain = gain;
    }

    if (!best || !replaced) break;

    cutPlayer(state, replaced.id);
    const apy = negotiatedApy(state, teamId, best, 1);
    const yrs = marketTerm(state, teamId, best, apy, suggestedYears(best));
    best.teamId = teamId;
    rosterMoved(state);
    assignJerseyOnJoin(state, best);
    best.contract = startContractNow(state, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
    swaps++;
  }

  return swaps;
}

/**
 * Re-cut the most under-paid player on the roster at his real market price.
 *
 * Returns false when there is nobody left to extend, which is the loop's exit.
 */
function extendOwnPlayer(
  state: GameState, teamId: number, space: number, overpay: number, rng: Rng
): boolean {
  // Never replace a live agreement just to reach a payroll target.
  if (state.economyVersion) return false;
  // Not a practice-squad man: his deal is the squad rate, which would read as
  // the biggest "gap" on the club, and a squad player cannot be extended
  // without first being signed to the 53 (playtest 3).
  const roster = state.players.filter(
    (p) => p.teamId === teamId && !p.retired && !p.prospect && p.contract && p.status !== "ps"
  );

  let target: Player | null = null;
  let bestGap = 0;
  for (const p of roster) {
    // A club that must spend pays its own above the market too.
    const market = askingPrice(state, p) * overpay;
    const gap = market - annualCapHit(p.contract);
    if (gap <= LEAGUE_MINIMUM || gap <= bestGap) continue;
    if (gap > space) continue;
    // A backup QB is not extended to a starter's money, and a better one is
    // not extended here while the club still pays the starter he would replace.
    const plan = cpuQbPlan(state, teamId, p, p.ovr);
    if (market > plan.ceiling || plan.moveOn) continue;
    target = p;
    bestGap = gap;
  }
  if (!target) return false;

  const apy = negotiatedApy(state, teamId, target, overpay);
  const yrs = clamp(suggestedYears(target) + 1, 1, 6);
  target.contract = startContractNow(state, leagueContract(state, rng, apy, yrs, state.season, defaultGuaranteedYears(apy, yrs)));
  pushLog(state, {
    season: state.season, week: state.week, kind: "transaction",
    text: `${state.teams[teamId].abbr} extended ${target.firstName} ${target.lastName} (${target.pos}, ${target.ovr} OVR) — ${yrs}yr / $${(apy / 1e6).toFixed(1)}M per year`,
  });
  return true;
}

/**
 * How much of a cap release is thrown away. 0: nothing owed after he goes.
 * 1: he saves more than he leaves behind. 2: he leaves behind more than he
 * saves. A club clearing room works down the first before it touches the next.
 */
/**
 * What releasing him now does to this league year's book. `dead` is what
 * `cutPlayer` charges (after the weeks he was paid here are settled); `gross`
 * is his hit, less the base already paid this year (it stays on the books as
 * `salaryPaidOut`), less that dead money. Out of season nothing is paid yet
 * and this is `capHit − deadMoney`, as before. In season the paid weeks were
 * counted as savings, so late in the year, and in the playoffs, a release
 * that only added dead money read as room and the cap cover kept cutting.
 */
function releaseNow(state: GameState, c: Contract | null): { dead: number; gross: number } {
  if (!c) return { dead: 0, gross: 0 };
  const w = regularWeeksPaid(state);
  const settled = !c.startsNextLeagueYear && w > (c.weeksBefore ?? 0) ? { ...c, weeksBefore: w } : c;
  const dead = deadMoney(settled) - (c.guaranteedYears ? priorEarnings(c) : 0) - departureBonus(state,c).deferred;
  return { dead, gross: capHit(c) - departingPaidOut(state, c) - dead };
}

function capCutTier(dead: number, savings: number): number {
  return dead <= 0 ? 0 : dead < savings ? 1 : 2;
}

// A first-round contract is a multi-year commitment. Do not dump it
// before the first game to finance camp bodies or a marginal upgrade.
function protectedRookie(state: GameState, p: Player): boolean {
  return state.economyVersion === 2 && p.teamId !== state.userTeamId &&
    p.draftedRound === 1 && p.yearsPro === 0;
}

/**
 * Bring a team under the cap by releasing the worst value-for-money contracts.
 * Deals that leave no dead money go first, whatever the ratio says.
 */
export function enforceCap(state: GameState, teamId: number, reserve = 0): void {
  let guard = 0;
  while (teamCap(state, teamId).space < reserve && guard++ < 60) {
    const roster = state.players.filter(
      (p) => p.teamId === teamId && !p.retired && !p.prospect && p.contract
    );
    // Cut the player whose cap hit buys the least ability, protecting minimums.
    // At 53 or under, an active release opens a spot that is filled again at
    // the minimum. Releasing a minimum deal there clears nothing and only
    // turns the bottom of the roster over.
    const refill = rosterCount(state, teamId) <= ROSTER_LIMIT ? LEAGUE_MINIMUM : 0;
    const priceCuts = (draftBackup: boolean) => roster
      .filter(p => !protectedRookie(state,p))
      .filter(p => draftBackup
        ? p.pos !== "QB" && isActiveRoster(p) &&
          roster.filter(q => q.pos === p.pos && isActiveRoster(q) && q.ovr > p.ovr).length >= STARTERS[p.pos]
        : !isActiveRoster(p) || positionCount(state, teamId, p.pos) > POSITION_MIN[p.pos])
      .map((p) => {
        const { dead, gross } = releaseNow(state, p.contract);
        const savings = gross - (isActiveRoster(p) ? refill : 0);
        return { p, dead, gross, savings, tier: capCutTier(dead, savings), cost: Math.pow(Math.max(1, p.ovr - 45), 1.6) };
      });
    let priced = priceCuts(false);
    // In April a thin club can have no surplus until rookies arrive.
    // Only replace a backup if savings also cover his minimum replacement.
    if (reserve > 0 && !priced.some(c => c.savings > 0)) {
      priced = priceCuts(true).filter(c => c.savings > 0);
    }
    const nets = priced.filter((c) => c.savings > 0);
    // Nobody clears room net of his replacement: the old gross order, so a
    // club that can still reach a legal book does.
    const candidates = (nets.length > 0
      ? nets
      : priced.filter((c) => c.gross > 0).map((c) => ({ ...c, savings: c.gross, tier: capCutTier(c.dead, c.gross) }))
    ).sort((a, b) => a.tier - b.tier || b.savings / b.cost - a.savings / a.cost);

    if (candidates.length === 0) break;
    cutPlayer(state, candidates[0].p.id);
  }
}

/**
 * In season, CPU clubs only. An IR replacement is signed whether or not it
 * fits, so a club with a thin book can end the week over the cap. The waiver
 * backstop does not run on an empty wire, and a cut it does make is undone by
 * the next refill when it saves less than the replacement costs.
 *
 * Release the deal whose saving, net of a minimum replacement, buys the least
 * ability, then refill the open spot. Repeats until the book is legal or no
 * release nets room. Does nothing, and does not draw, for a club under the cap.
 */
export function coverCpuCapInSeason(state: GameState, rng: Rng): void {
  if (!inSeasonRosterPhase(state)) return;
  const hold = rosterLimit(state.phase);
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    let guard = 0;
    while (teamCap(state, t.id).space < 0 && guard++ < 20) {
      const replacement = minimumCapHit(state, rng);
      const target = state.players
        .filter((p) => p.teamId === t.id && !p.retired && !p.prospect && p.contract)
        .filter((p) => !isActiveRoster(p) || positionCount(state, t.id, p.pos) > POSITION_MIN[p.pos])
        .map((p) => {
          const { dead, gross } = releaseNow(state, p.contract);
          // An active release opens a spot that has to be paid for again.
          const net = gross - (isActiveRoster(p) ? replacement : 0);
          return { p, net, tier: capCutTier(dead, net), cost: Math.pow(Math.max(1, p.ovr - 45), 1.6) };
        })
        .filter((c) => c.net > 0)
        .sort((a, b) => a.tier - b.tier || b.net / b.cost - a.net / a.cost || a.p.id - b.p.id)[0];
      if (!target) break;
      cutPlayer(state, target.p.id);
      if (rosterCount(state, t.id) < hold) fillOpenActiveSlots(state, t.id, rng);
    }
  }
}

/**
 * Bring a team to a legal roster AND under the cap.
 *
 * These two constraints fight each other — cutting for cap space drops the
 * roster below 53, and refilling adds salary back — so they have to be solved
 * together rather than in sequence. Running `enforceCap` once and then
 * `fillRoster` once leaves teams over the cap, which is exactly what the
 * verification harness caught.
 */
export function reconcileRoster(
  state: GameState, teamId: number, rng: Rng,
  limit = rosterLimit(state.phase), stashPs = false,
  afterCarryover = false, balance = false,
): void {
  // The GM cuts his own cap. Releasing for cap, or rewriting a deal he
  // signed down to the one-year minimum, is the 2052 Start the Season hatch.
  // CPU clubs still have to reach a legal book; verify requires it.
  const userSeat = teamId === state.userTeamId;
  for (let pass = 0; pass < 8; pass++) {
    if (!userSeat) enforceCap(state, teamId);
    fillRoster(state, teamId, rng, limit, stashPs, false, balance && userSeat);

    const cap = teamCap(state, teamId);
    const count = rosterCount(state, teamId);
    if (cap.space >= 0 && count >= ROSTER_LIMIT && count <= limit) return;
  }
  if (userSeat) return;

  // Post-carryover: release first, then a rewrite that still leaves the
  // refill legal, then a refill that will not sign past the room. If that
  // fill is over — a cut inside it can book dead money — cover again.
  // The cutdown last resort below is still the largest hit, and its fill
  // does not take the fit path, so year-0 draws stay where they were.
  if (afterCarryover || state.economyVersion) {
    for (let round = 0; round < 4; round++) {
      const beforeSpace = teamCap(state, teamId).space;
      const beforeCount = rosterCount(state, teamId);
      coverAfterCarryover(state, teamId, rng);
      fillRoster(state, teamId, rng, limit, stashPs, true);
      const afterSpace = teamCap(state, teamId).space;
      const afterCount = rosterCount(state, teamId);
      if (afterSpace >= 0 && afterCount >= ROSTER_LIMIT && afterCount <= limit) return;
      // A cut inside the fill can book dead money and leave the club short.
      // Another cover is worth it only when room or the roster actually moved.
      if (afterSpace <= beforeSpace && afterCount <= beforeCount) break;
    }
    return;
  }

  // Cutdown last resort: largest hit, then the ordinary fill.
  rewriteLargestHits(state, teamId, rng, false);
  fillRoster(state, teamId, rng, limit, stashPs);
}

/**
 * Deals the post-carryover / cutdown hatch may rewrite. A hit at or under
 * twice the minimum is already the floor this hatch writes.
 */
function rewriteCandidates(state: GameState, teamId: number): Player[] {
  return state.players.filter(
    (p) => p.teamId === teamId && !p.retired && !p.prospect && p.contract
      && capHit(p.contract) > LEAGUE_MINIMUM * 2,
  );
}

function rewriteToMinimum(state: GameState, teamId: number, target: Player, rng: Rng, afterCarryover: boolean): void {
  const was = capHit(target.contract);
  target.contract = startContractNow(state, leagueContract(state, rng, LEAGUE_MINIMUM, 1, state.season, 0));
  pushLog(state, {
    season: state.season, week: state.week, kind: "transaction",
    text: `${state.teams[teamId].abbr} restructured ${target.firstName} ${target.lastName} (${target.pos}) to the league minimum — forced by the cap, was $${(was / 1e6).toFixed(1)}M${afterCarryover ? " after carryover" : ""}`,
  });
}

/** Old cutdown hatch. Largest hit, repeating until the book is no longer negative. */
function rewriteLargestHits(state: GameState, teamId: number, rng: Rng, afterCarryover: boolean): void {
  let guard = 0;
  while (teamCap(state, teamId).space < 0 && guard++ < 80) {
    const target = rewriteCandidates(state, teamId)
      .sort((a, b) => capHit(b.contract) - capHit(a.contract) || a.id - b.id)[0];
    if (!target) break;
    rewriteToMinimum(state, teamId, target, rng, afterCarryover);
  }
}

/**
 * Release-first, then real restructures, then one rewrite strategy as the
 * last resort. Does not fill.
 *
 * The smallest hit is rewritten only when that one deal covers the cap hole
 * and still leaves a one-year minimum for every open active spot. A hit that
 * cannot cover a negative book is not rewritten. If no such smallest hit
 * exists, the largest hit that covers the hole is rewritten instead. When
 * the book is already non-negative and no one deal can fund the open spots,
 * the old largest-hit order opens room one deal at a time.
 */
function coverAfterCarryover(state: GameState, teamId: number, rng: Rng): void {
  enforceCap(state, teamId);
  const replacement = minimumCapHit(state, rng);
  const spaceNow = () => teamCap(state, teamId).space;
  const spotsNow = () => Math.max(0, ROSTER_LIMIT - rosterCount(state, teamId));
  // Room for a one-year minimum in every open active spot, and a non-negative book.
  const refillFunded = () => spaceNow() >= 0 && spaceNow() >= spotsNow() * replacement;
  const byAsc = (a: Player, b: Player) => capHit(a.contract) - capHit(b.contract) || a.id - b.id;
  const byDesc = (a: Player, b: Player) => capHit(b.contract) - capHit(a.contract) || a.id - b.id;

  // A real restructure before any rewrite: this year's base above the minimum
  // becomes bonus spread over the years left, then void years stretch what
  // bonus remains. The player keeps his money, so nobody ends up on a
  // minimum deal he would never sign. Largest saving first. Neither draws.
  let moves = 0;
  while (moves++ < 40 && !refillFunded()) {
    let best: { p: Player; savings: number; voids: number } | null = null;
    for (const p of state.players) {
      if (p.teamId !== teamId || p.retired || p.prospect || !p.contract) continue;
      const r = restructurePreview(state, teamId, p);
      const n = r.ok ? 0 : cpuVoidYearsFor(state, teamId, p);
      const v = n > 0 ? addVoidYearsPreview(state, teamId, p, n) : null;
      const savings = r.ok ? r.savings : v?.ok ? v.savings : 0;
      if (savings <= 0) continue;
      if (!best || savings > best.savings || (savings === best.savings && p.id < best.p.id)) {
        best = { p, savings, voids: r.ok ? 0 : n };
      }
    }
    if (!best) break;
    const done = best.voids > 0
      ? applyVoidYears(state, teamId, best.p.id, best.voids)
      : applyRestructure(state, teamId, best.p.id);
    if (!done.ok) break;
  }

  if (state.economyVersion) return;
  let guard = 0;
  while (guard++ < 80 && !refillFunded()) {
    const space = spaceNow();
    const deficit = Math.max(0, -space);
    const gap = Math.max(0, spotsNow() * replacement - space);
    const required = Math.max(deficit, gap);
    const roster = rewriteCandidates(state, teamId);
    // Smallest hit that covers the cap hole and still pays for the refill.
    const finishes = roster.filter((p) => capHit(p.contract) - replacement >= required).sort(byAsc)[0];
    if (finishes) {
      rewriteToMinimum(state, teamId, finishes, rng, true);
      break;
    }

    if (space < 0) {
      // No hit can leave the club legal after the refill. Largest hit that
      // covers the hole — never one that cannot.
      const cover = roster.filter((p) => capHit(p.contract) - replacement >= deficit).sort(byDesc)[0];
      if (!cover) break;
      rewriteToMinimum(state, teamId, cover, rng, true);
      continue;
    }

    // Already under the cap, but the open spots do not fit, and no one deal
    // funds them. The old largest-hit order opens room one deal at a time.
    const largest = roster.slice().sort(byDesc)[0];
    if (!largest) break;
    const before = space;
    rewriteToMinimum(state, teamId, largest, rng, true);
    if (spaceNow() <= before) break;
  }
}
