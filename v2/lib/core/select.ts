import { closeBook, postCharge } from "./accounting";
import { capCredit } from "./difficulty";
import {
  GameState, Phase, Player, Position, Team, TeamRecord, Contract,
  LEAGUE_MINIMUM, REGULAR_SEASON_WEEKS, ROSTER_LIMIT, rosterLimit, salaryCap,
} from "./types";
import { playerById, teamPool } from "./rosterIndex";

/**
 * Read-only queries over GameState.
 *
 * These build indexes on demand rather than caching on the state object, so a
 * save file stays pure data. Inside the engine's steps the per-club helpers
 * read `rosterIndex` buckets instead of the whole array, which by season 20
 * is mostly retirees; outside them they scan, as they always did.
 */

export function playerMap(state: GameState): Map<number, Player> {
  const m = new Map<number, Player>();
  for (const p of state.players) m.set(p.id, p);
  return m;
}

export function getPlayer(state: GameState, id: number): Player | undefined {
  return playerById(state, id);
}

export function getTeam(state: GameState, id: number): Team {
  const t = state.teams[id];
  if (!t) throw new Error(`No team with id ${id}`);
  return t;
}

export function teamRoster(state: GameState, teamId: number): Player[] {
  return teamPool(state, teamId).filter((p) => p.teamId === teamId && !p.retired && !p.prospect);
}

/** Missing `status` is active — old saves and new signings. */
export function isActiveRoster(p: Player): boolean {
  return p.status !== "ir" && p.status !== "ps" && p.status !== "future";
}

export function rosterCount(state: GameState, teamId: number): number {
  let n = 0;
  for (const p of teamPool(state, teamId)) {
    if (p.teamId === teamId && !p.retired && !p.prospect && isActiveRoster(p)) n++;
  }
  return n;
}

export function irCount(state: GameState, teamId: number): number {
  let n = 0;
  for (const p of teamPool(state, teamId)) {
    if (p.teamId === teamId && !p.retired && !p.prospect && p.status === "ir") n++;
  }
  return n;
}

export function practiceSquadCount(state: GameState, teamId: number): number {
  let n = 0;
  for (const p of teamPool(state, teamId)) {
    if (p.teamId === teamId && !p.retired && !p.prospect && p.status === "ps") n++;
  }
  return n;
}

/** Missing `state.waivers` is an empty wire — older saves load. */
export function isOnWaivers(state: GameState, playerId: number): boolean {
  return !!state.waivers?.some((w) => w.playerId === playerId);
}

export function freeAgents(state: GameState): Player[] {
  return teamPool(state, null).filter(
    (p) => p.teamId === null && !p.retired && !p.prospect && !isOnWaivers(state, p.id)
  );
}

export function draftClass(state: GameState, season: number): Player[] {
  return state.players.filter((p) => p.prospect && p.draftClassSeason === season && !p.retired);
}

export function positionCount(state: GameState, teamId: number, pos: Position): number {
  let n = 0;
  for (const p of teamPool(state, teamId)) {
    if (p.teamId === teamId && p.pos === pos && !p.retired && !p.prospect && isActiveRoster(p)) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Cap
// ---------------------------------------------------------------------------

function elapsedYears(c: Contract): number {
  return Math.max(0, c.years - c.yearsRemaining);
}

/**
 * Years of bonus still uncharged, including void-year remainder.
 * Existing deals keep `bonusProrationYears <= years`, so this equals the old
 * `min(bonusProrationYears - elapsed, yearsRemaining)` on that shape.
 */
export function prorationYearsUncharged(c: Contract): number {
  let end = c.bonusProrationYears;
  for (const part of c.conversions ?? []) end = Math.max(end, part.start + part.years);
  return Math.max(0, end - elapsedYears(c));
}

// Round cumulative dollars, so even a three-way split settles exactly.
function unallocated(amount: number, years: number, elapsed: number): number {
  if (elapsed >= years) return 0;
  return amount - Math.round(amount * Math.max(0, elapsed) / years);
}

function bonusBalance(c: Contract, elapsed: number): number {
  let sum = !c.exactAllocation && c.bonusProrationYears > 0
    ? c.signingBonus / c.bonusProrationYears * Math.max(0, c.bonusProrationYears - elapsed)
    : unallocated(c.signingBonus, c.bonusProrationYears, elapsed);
  for (const part of c.conversions ?? []) {
    sum += unallocated(part.amount, part.years, elapsed - part.start);
  }
  return sum;
}

export function bonusCharge(c: Contract, offset = 0): number {
  const elapsed = elapsedYears(c) + offset;
  return bonusBalance(c, elapsed) - bonusBalance(c, elapsed + 1);
}

/** Uncharged bonus dollars, including void-year remainder. */
export function remainingBonusProration(c: Contract | null): number {
  if (!c) return 0;
  return bonusBalance(c, elapsedYears(c));
}

/** Expires when this offseason's FA wave opens. A playoff signing has not started yet. */
export function expiresAtRollover(c: Contract | null | undefined): boolean {
  return !!c && c.yearsRemaining === 1 && !c.startsNextLeagueYear;
}

/** Share of this year's base the current holder carries: the weeks after `weeksBefore`. */
function holderShare(c: Contract): number {
  const before = Math.min(REGULAR_SEASON_WEEKS, Math.max(0, c.weeksBefore ?? 0));
  return (REGULAR_SEASON_WEEKS - before) / REGULAR_SEASON_WEEKS;
}

/** Earned under the old rate before the current holder converted the balance. */
export function priorEarnings(c: Contract): number {
  const last = c.conversions?.at(-1);
  return last && last.start === elapsedYears(c) && !c.earningsSettled ? last.earned : 0;
}

export function chargedBase(c: Contract | null): number {
  if (!c || c.yearsRemaining <= 0 || c.startsNextLeagueYear) return 0;
  return priorEarnings(c) + Math.round((c.baseSalary[0] ?? 0) * holderShare(c));
}

/**
 * This season's cap charge for a contract: the holder's share of base salary
 * (pro rata by regular-season week) + bonus proration. A deal signed in the
 * playoffs starts next league year and charges nothing now.
 */
export function capHit(c: Contract | null): number {
  if (!c || c.yearsRemaining <= 0 || c.startsNextLeagueYear) return 0;
  const base = priorEarnings(c) + (c.baseSalary[0] ?? 0) * holderShare(c);
  return Math.round(base + bonusCharge(c));
}

/**
 * The contract's annual rate: full base + bonus proration, ignoring who held
 * it for which weeks. For prices and "highest contract" reads, not for room.
 */
export function annualCapHit(c: Contract | null): number {
  if (!c || c.yearsRemaining <= 0) return 0;
  const base = c.baseSalary[0] ?? 0;
  return Math.round(base + bonusCharge(c));
}

/**
 * Regular-season weeks whose games are all final, 0–18. Not `state.week`: CPU
 * trades run inside `simulateWeek` after week w's games with `week === w`,
 * while the user acts between weeks with `week === w + 1`. Preseason and the
 * offseason are 0; the playoffs are 18.
 */
export function regularWeeksPaid(state: GameState): number {
  if (state.phase === "playoffs") return REGULAR_SEASON_WEEKS;
  if (state.phase !== "regular") return 0;
  const w = state.week;
  const current = state.games.find(
    (g) => g.season === state.season && g.playoffRound === null && g.week === w,
  );
  return Math.max(0, Math.min(REGULAR_SEASON_WEEKS, current?.played ? w : w - 1));
}

/** Base this holder has already been paid this league year. */
function basePaidSoFar(c: Contract, weeksPaid: number): number {
  const before = c.weeksBefore ?? 0;
  if (c.startsNextLeagueYear || weeksPaid <= before) return 0;
  return ((c.baseSalary[0] ?? 0) * (weeksPaid - before)) / REGULAR_SEASON_WEEKS;
}

/** What a club taking this contract on now would carry this season, bonus excluded. */
export function arrivingCapHit(state: GameState, c: Contract | null): number {
  if (!c || c.yearsRemaining <= 0 || c.startsNextLeagueYear) return 0;
  const from = Math.max(c.weeksBefore ?? 0, regularWeeksPaid(state));
  return Math.round(((c.baseSalary[0] ?? 0) * (REGULAR_SEASON_WEEKS - from)) / REGULAR_SEASON_WEEKS);
}

/** What leaving now books on the club he leaves: the weeks he was paid there. */
export function departingPaidOut(state: GameState, c: Contract | null): number {
  if (!c || c.yearsRemaining <= 0) return 0;
  return priorEarnings(c) + Math.round(basePaidSoFar(c, regularWeeksPaid(state)));
}

/**
 * He is leaving `teamId` (trade or cut): the weeks he was paid there stay on
 * its books, and the contract now starts at this week for whoever is next.
 */
export function settlePaidWeeks(state: GameState, p: Player, teamId: number): void {
  const c = p.contract;
  if (!c || c.startsNextLeagueYear) return;
  const paid = departingPaidOut(state, c);
  if (paid > 0) postCharge(state,teamId,"paid",paid,p.id,"salary");
  // The old-rate portion is now a posted salary, never a second guarantee.
  if (priorEarnings(c)) c.earningsSettled = true;
  const w = regularWeeksPaid(state);
  if (w > (c.weeksBefore ?? 0)) c.weeksBefore = w;
}

/**
 * A contract signed now: in season it starts at this week; in the playoffs it
 * starts next league year. A no-op in the offseason and preseason.
 */
export function startContractNow<C extends Contract>(state: GameState, c: C): C {
  if (state.phase === "playoffs") c.startsNextLeagueYear = true;
  else {
    const w = regularWeeksPaid(state);
    if (w > 0) c.weeksBefore = w;
  }
  return c;
}

/**
 * What it costs to cut this player: all remaining bonus proration accelerates
 * into this year (void-year remainder included), plus any remaining guaranteed
 * base salary.
 */
export function deadMoney(c: Contract | null): number {
  if (!c || c.yearsRemaining <= 0) return 0;
  let guaranteed = (c.partialGuarantee ?? 0) * (c.guaranteedYears || c.startsNextLeagueYear ? 1 : holderShare(c));
  for (let i = 0; i < Math.min(c.guaranteedYears, c.yearsRemaining); i++) {
    // This year's guarantee is only the holder's weeks; a deal that starts
    // next league year owes its first year in full.
    const share = i === 0 && !c.startsNextLeagueYear ? holderShare(c) : 1;
    guaranteed += (c.baseSalary[i] ?? 0) * share;
  }
  return Math.round(remainingBonusProration(c) + guaranteed) + (c.guaranteedYears ? priorEarnings(c) : 0);
}

/** The draft closes the spring accounting window. The last negotiated
 * league year (2030) requires full acceleration, even after June 1. */
export function departureBonus(state: GameState, c: Contract | null, designated = false) {
  const total = Math.round(remainingBonusProration(c));
  const year = state.season + Number(state.phase.startsWith("offseason-") && state.phase !== "offseason-recap");
  const split = c && !c.startsNextLeagueYear && state.economyVersion === 2 && year !== 2030 &&
    (designated || ["offseason-final","preseason","regular","playoffs"].includes(state.phase));
  const now = split ? Math.min(total,Math.round(bonusCharge(c))) : total;
  return {now, deferred:total-now};
}

export function releaseDead(state: GameState, c: Contract | null): number {
  if (!c || state.economyVersion !== 2) return deadMoney(c);
  const settled = {...c, earningsSettled:true, weeksBefore:Math.max(c.weeksBefore ?? 0,regularWeeksPaid(state))};
  return deadMoney(settled) - departureBonus(state,c).deferred;
}

/** Net cap change from cutting: positive means savings. */
export function capSavingsFromCut(c: Contract | null): number {
  return capHit(c) - deadMoney(c);
}

/** The next contract below the line replaces a departing top-51 charge. */
export function releaseRoom(state: GameState, p: Player, deal = p.contract): number {
  const full = state.economyVersion === 2
    ? capHit(deal) - departingPaidOut(state,deal) - releaseDead(state,deal) : capSavingsFromCut(deal);
  if (!top51Applies(state.phase) || p.teamId === null) return full;
  return full - capHit(deal) + changeInRoom(state,p.teamId,p,null);
}

export interface CapSummary {
  cap: number;
  committed: number;
  dead: number;
  /** Base already paid this year to players since traded or cut. Not dead money. */
  paidOut: number;
  space: number;
  players: number;
  /** Unused prior-year space added to this year's room. Missing team field = 0. */
  carryover: number;
}

/** Free agency through camp. The tag window has a separate full-count meter. */
export const TOP_51 = 51;

export function top51Applies(phase: Phase): boolean {
  return phase === "offseason-fa" || phase === "offseason-draft" || phase === "offseason-final";
}

// Article 13 §6 and Article 26 §1, on the game's 2024 dollar scale.
// yearsPro approximates credited seasons. Ties count the larger exempt base first.
export type CampCharge = { hit:number; exempt:number };
export function campCharge(state: GameState, p: Pick<Player,"yearsPro"|"draftedRound">, c: Contract | null): CampCharge {
  const hit = capHit(c);
  if (state.economyVersion !== 2) return {hit, exempt:hit};
  const service = p.yearsPro;
  const minimum = service >= 7 ? 1210000 : service >= 4 ? 1125000 : service >= 3 ? 1055000
    : service === 2 ? 985000 : service === 1 ? 915000 : LEAGUE_MINIMUM;
  const limit = service === 0 && p.draftedRound == null ? minimum : 2 * minimum;
  return {hit, exempt:Math.min(hit,chargedBase(c),limit)};
}

function holdCharge(state: GameState, h: NonNullable<Team["juneHolds"]>[number]): CampCharge {
  // Older saves only recorded the hit and bonus. A released player can already be elsewhere.
  return {hit:h.hit, exempt:state.economyVersion === 2 ? h.exempt ?? Math.max(0,h.hit-h.bonus) : h.hit};
}

export function campCharges(state: GameState, id: number, omit?: number): CampCharge[] {
  const rows = teamRoster(state,id).filter(p=>p.id!==omit).map(p=>campCharge(state,p,p.contract));
  for (const h of state.teams[id].juneHolds ?? []) rows.push(holdCharge(state,h));
  return rows;
}

/** Sorts a disposable list. All bonus and excess salary below the line still count. */
export function campTotal(rows: CampCharge[]): number {
  rows.sort((a,b)=>b.hit-a.hit || b.exempt-a.exempt);
  return rows.reduce((n,r,i)=>n+r.hit-(i<TOP_51 ? 0 : r.exempt),0);
}

/** Positive means more room. Includes the player crossing the cutoff in either direction. */
export function changeInRoom(state: GameState, id: number, p: Player, next: Contract | null): number {
  const old = p.teamId===id ? p.contract : null;
  if (!top51Applies(state.phase)) return capHit(old)-capHit(next);
  const others = campCharges(state,id,p.id);
  return campTotal([...others,campCharge(state,p,old)]) - campTotal([...others,campCharge(state,p,next)]);
}

/** Full count includes every contract for kickoff and carryover. */
export function teamCap(state: GameState, teamId: number, fullCount = false): CapSummary {
  const cap = salaryCap(state.season, startSeason(state));
  let committed = 0;
  let players = 0;
  const top51: CampCharge[] | null = !fullCount && top51Applies(state.phase) ? [] : null;
  for (const p of teamPool(state, teamId)) {
    if (p.teamId !== teamId || p.retired || p.prospect) continue;
    const hit = capHit(p.contract);
    committed += hit;
    top51?.push(campCharge(state,p,p.contract));
    players++;
  }
  for (const hold of state.teams[teamId]?.juneHolds ?? []) {
    top51?.push(holdCharge(state,hold));
    committed += hold.hit;
  }
  if (top51 && top51.length > TOP_51) committed = campTotal(top51);
  const dead = state.teams[teamId]?.deadCap ?? 0;
  const paidOut = state.teams[teamId]?.salaryPaidOut ?? 0;
  const carryover = state.teams[teamId]?.capCarryover ?? 0;
  return {
    cap,
    committed: committed + dead + paidOut,
    dead,
    paidOut,
    carryover,
    space: cap + carryover + capCredit(state, teamId) - committed - dead - paidOut,
    players,
  };
}

/**
 * Most unused room a club may bank, as a share of the cap the snapshot
 * is taken against.
 *
 * The CBA carries unused room in full (`docs/nfl-reference.md` §4), and
 * the largest real roll on Over The Cap's 2025 list is $50,096,964 (49ers),
 * 19.6% of the $255.4M 2024 cap. This sat at 20% to keep that roll. But the
 * median there is $6,348,893 (2.5%), and here every CPU club banked about
 * 8% of the cap a year and held it: the average carry was $57M by the
 * fourth season, at the ceiling, and the cap bound almost nobody.
 * At 8% the carry is one ordinary year of unused room, not three.
 * Matt SIGNED 2026-11-14: "do A at 8%", "ship the 8% ceiling".
 */
export const CAP_CARRYOVER_MAX_SHARE = 0.08;

/** Bank unused room, floored at 0 and capped at `CAP_CARRYOVER_MAX_SHARE` of `cap`. */
export function capCarryoverBank(unused: number, cap: number): number {
  const limit = Math.round(cap * CAP_CARRYOVER_MAX_SHARE);
  return Math.max(0, Math.min(Math.round(unused), limit));
}

/**
 * Unused room this league year, floored at 0. Includes unused prior carryover.
 * Every hit counts: even when forecasting carryover while the top-51
 * meter is still on, and must not bank room the 53 will need.
 */
export function unusedCapSpace(state: GameState, teamId: number): number {
  return Math.max(0, Math.round(teamCap(state, teamId, true).space - capCredit(state, teamId)));
}

/** Snapshot leftover space per club, banked at the carryover ceiling. */
export function captureCapCarryover(state: GameState): number[] {
  if (state.economyVersion === 2) {
    if (state.closingRoom?.season === state.season) return [...state.closingRoom.amounts];
    return state.teams.map(t => unusedCapSpace(state,t.id));
  }
  return state.teams.map((t) => {
    const info = teamCap(state, t.id);
    return capCarryoverBank(unusedCapSpace(state, t.id), info.cap);
  });
}

/** Write captured leftovers as this league year's carryover, banked at the ceiling. */
export function applyCapCarryover(state: GameState, amounts: number[]): void {
  const cap = salaryCap(state.season, startSeason(state));
  // Reprice unsigned veterans once per year. Broad demand matters more
  // than one outlier club. This sensitivity is a simulation assumption.
  if (state.economyVersion === 2) {
    const ordered = [...amounts].sort((a,b)=>a-b);
    const median = ordered[Math.floor(ordered.length/2)] ?? 0;
    // A thin market reacts to surplus room quickly, but comparable
    // veteran deals age out gradually. Only future asks are repriced.
    const demand = Math.max(0, median / cap - 0.03);
    const prior = state.veteranPremium ?? 0;
    state.veteranPremium = Math.min(0.25, Math.max(prior * 0.95, demand * 3));
  }
  for (let i = 0; i < state.teams.length; i++) {
    state.teams[i].capCarryover = state.economyVersion === 2
      ? Math.max(0,Math.round(amounts[i] ?? 0)) : capCarryoverBank(amounts[i] ?? 0, cap);
  }
}

/**
 * Dead money lives on the Team so it round-trips through JSON with the rest of
 * the save. (An earlier draft kept it in a WeakMap keyed by state, which would
 * have silently reset to zero every time a save was loaded — cuts would have
 * been free across sessions.)
 */
export function deadCapFor(state: GameState, teamId: number): number {
  return state.teams[teamId]?.deadCap ?? 0;
}

export function addDeadCap(state: GameState, teamId: number, amount: number): void {
  postCharge(state, teamId, "dead", amount, null, "opening");
}

/** FA open: the closing league year's dead money and paid-out salary are done. */
export function clearDeadCap(state: GameState): void {
  for (const t of state.teams) {
    closeBook(state,t);
    t.deadCap = 0;
    if (t.salaryPaidOut !== undefined) delete t.salaryPaidOut;
  }
}

export function startSeason(state: GameState): number {
  return state.season - state.history.length;
}

// ---------------------------------------------------------------------------
// Standings
// ---------------------------------------------------------------------------

export function blankRecord(teamId: number): TeamRecord {
  return {
    teamId, w: 0, l: 0, t: 0, pf: 0, pa: 0,
    divW: 0, divL: 0, divT: 0, confW: 0, confL: 0, confT: 0,
  };
}

export function computeRecords(state: GameState, season = state.season): Map<number, TeamRecord> {
  const recs = new Map<number, TeamRecord>();
  for (const t of state.teams) recs.set(t.id, blankRecord(t.id));

  // `state.games` only ever holds the current season — it is emptied at the
  // rollover. Asking for an earlier season used to return 32 blank records
  // silently, which is how the draft order broke. The final table for every
  // completed season is already archived on `state.history`, so use it.
  if (!state.games.some((g) => g.season === season)) {
    const archived = state.history.find((h) => h.season === season);
    if (archived) {
      for (const r of archived.standings) recs.set(r.teamId, { ...r });
    }
    return recs;
  }

  for (const g of state.games) {
    if (!g.played || g.season !== season || g.playoffRound !== null) continue;
    const home = state.teams[g.homeId];
    const away = state.teams[g.awayId];
    const hr = recs.get(g.homeId)!;
    const ar = recs.get(g.awayId)!;

    hr.pf += g.homeScore; hr.pa += g.awayScore;
    ar.pf += g.awayScore; ar.pa += g.homeScore;

    const sameDiv = home.division === away.division;
    const sameConf = home.conference === away.conference;

    if (g.homeScore > g.awayScore) {
      hr.w++; ar.l++;
      if (sameDiv) { hr.divW++; ar.divL++; }
      if (sameConf) { hr.confW++; ar.confL++; }
    } else if (g.awayScore > g.homeScore) {
      ar.w++; hr.l++;
      if (sameDiv) { ar.divW++; hr.divL++; }
      if (sameConf) { ar.confW++; hr.confL++; }
    } else {
      hr.t++; ar.t++;
      if (sameDiv) { hr.divT++; ar.divT++; }
      if (sameConf) { hr.confT++; ar.confT++; }
    }
  }
  return recs;
}

export function winPct(r: TeamRecord): number {
  const games = r.w + r.l + r.t;
  return games === 0 ? 0 : (r.w + r.t * 0.5) / games;
}

export function recordString(r: TeamRecord): string {
  return r.t > 0 ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`;
}

// ---------------------------------------------------------------------------
// Roster legality
// ---------------------------------------------------------------------------

export interface RosterIssue {
  kind: "overLimit" | "underLimit" | "positionShort" | "overCap";
  message: string;
  detail?: string;
}

export function rosterIssues(state: GameState, teamId: number): RosterIssue[] {
  const issues: RosterIssue[] = [];
  const n = rosterCount(state, teamId);
  const hold = rosterLimit(state.phase);

  if (n > hold) {
    issues.push({
      kind: "overLimit",
      message: `Roster over the limit: ${n}/${hold}`,
      detail: `Release ${n - hold} player${n - hold === 1 ? "" : "s"}.`,
    });
  } else if (n < ROSTER_LIMIT) {
    const need = `${ROSTER_LIMIT - n} more player${ROSTER_LIMIT - n === 1 ? "" : "s"}`;
    // Camp holds up to 90 but the season needs 53: name both limits rather
    // than "45/90 · Sign 8 more", which read as eight short of ninety.
    issues.push(state.phase.startsWith("offseason") && hold === ROSTER_LIMIT
      ? { kind: "underLimit", message: `Opening-day planning · ${n}/${hold} active`,
          detail: `Fill ${ROSTER_LIMIT - n} spots by kickoff. Free agency, the draft and camp can all change this count.` }
      : hold === ROSTER_LIMIT
      ? {
        kind: "underLimit",
        message: `Roster under the limit: ${n}/${hold}`,
        detail: `Sign ${need}.`,
      }
      : {
        kind: "underLimit",
        message: `Camp roster ${n}/${hold}: ${ROSTER_LIMIT - n} short of the ${ROSTER_LIMIT}-man season roster`,
        detail: `Sign ${need} to reach ${ROSTER_LIMIT} for the season. Camp itself holds up to ${hold}.`,
      });
  }

  const cap = currentCap(state, teamId);
  if (cap.space < 0) {
    issues.push({
      kind: "overCap",
      message: `Over the salary cap by ${formatMoney(-cap.space)}`,
      detail: "Release or restructure before the season starts.",
    });
  }

  return issues;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatMoney(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `${sign}$${Math.round(abs / 1_000)}K`;
  return `${sign}$${abs}`;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function isFranchiseTagged(state: GameState, playerId: number): boolean {
  return !!state.franchiseTags?.some((t) => t.season === state.season && t.playerId === playerId);
}

/** Cap hit after one expire step. Expiring deals (1 year left) are $0. */
export function nextSeasonCapHit(c: NonNullable<Player["contract"]> | null): number {
  // A playoff signing's first year is next season.
  if (c?.startsNextLeagueYear) return annualCapHit(c);
  if (!c || c.yearsRemaining <= 1) return 0;
  const nextBase = c.baseSalary[1] ?? 0;
  return Math.round(nextBase + bonusCharge(c, 1));
}

/**
 * One player's charge on the coming-year meter. A tagged tender is a real
 * year 1 (the roll skips him); everything else is the hit after the roll.
 */
export function comingYearCapHit(state: GameState, p: Player): number {
  if (!p.contract) return 0;
  if (isFranchiseTagged(state, p.id)) return annualCapHit(p.contract);
  return nextSeasonCapHit(p.contract);
}

/**
 * Bonus `expireContracts` would book as dead for this player at the next
 * roll: the void-year remainder of an expiring deal. $0 for a tagged
 * tender, a deal that starts next league year, or 2+ years left.
 */
export function rolloverDeadAtExpiry(state: GameState, p: Player): number {
  const c = p.contract;
  if (!expiresAtRollover(c) || isFranchiseTagged(state, p.id)) return 0;
  return Math.round(remainingBonusProration({ ...c!, yearsRemaining: 0 }));
}

/**
 * The tag-window meter: the coming league year on this year's ceiling.
 * Expiring deals are $0, closing-year dead and paid-out leave (the wipe at
 * FA open), and retirement acceleration, which survives it, stays.
 * `docs/playtest-1028-resign-cap-space.md`.
 */
export function tagWindowCap(state: GameState, teamId: number): CapSummary {
  const { cap, carryover } = teamCap(state, teamId);
  let charges = 0;
  let rollover = 0;
  let players = 0;
  for (const p of state.players) {
    if (p.teamId !== teamId || p.retired || p.prospect) continue;
    charges += comingYearCapHit(state, p);
    rollover += rolloverDeadAtExpiry(state, p);
    players++;
  }
  const t = state.teams[teamId];
  const dead = (t?.retirementDeadPending ?? 0) + (t?.rolloverDeadPending ?? 0) + rollover;
  return {
    cap,
    committed: charges + dead,
    dead,
    paidOut: 0,
    carryover,
    space: cap + carryover + capCredit(state, teamId) - charges - dead,
    players,
  };
}

/** The active transaction year for both warnings and displayed balances. */
export function currentCap(state: GameState, teamId = state.userTeamId): CapSummary {
  return state.phase === "offseason-tag" ? tagWindowCap(state, teamId) : teamCap(state, teamId);
}

export function kickoffSpace(state: GameState, teamId = state.userTeamId): number | null {
  if (state.phase === "offseason-tag") return tagWindowCap(state, teamId).space;
  return top51Applies(state.phase) ? teamCap(state, teamId, true).space : null;
}
