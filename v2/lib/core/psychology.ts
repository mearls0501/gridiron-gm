import { healthyIndex, positionOrders } from "./depthChart";
import { compareDepth, marketApy, positionIsManual } from "./generate";
import { playerName } from "./ratings";
import { Rng } from "./rng";
import { recordLedger } from "./ledger";
import { contractApy as dealApy } from "./contractApy";
import { expiresAtRollover, formatMoney, isActiveRoster, startSeason } from "./select";
import {
  GameState,
  Player,
  PlayerPsychology,
  PsychReason,
  RiskGrade,
  STARTERS,
  TRADE_DEADLINE_WEEK,
} from "./types";
import { pushLog } from "./news";

/**
 * Minimal player psychology: contract-year notes, holdouts, and trade
 * requests driven by role vs rating vs money. No morale slider.
 *
 * All draws come from a child stream keyed (seed, season, week, 'psychology').
 * `state.rngState` is not read or written.
 *
 * Proposed defaults — flag for Matt (escalate class). Conservative, and
 * untraced: nfl-reference.md has no holdout / trade-request block. A
 * contract-year availability nudge would have to live in injuries.ts or
 * game.ts and would move the parent stream.
 *
 * `characterRisk` scales holdout chance and (smaller) trade-request
 * chance so a major grade escalates toward a holdout. Design defaults;
 * Matt signs. Missing profile is clean.
 */

/** OVR floor for a money holdout. Starters on cheap clubs, not the 53. */
export const HOLDOUT_OVR = 76;
/** Paid-to-market ratio below this, plus HOLDOUT_OVR, can hold out. */
export const HOLDOUT_PAY = 0.62;
/** Per-eligible chance a qualifying star files a holdout. */
export const HOLDOUT_P = 0.16;
/** League cap on new holdouts in one evaluation. */
export const HOLDOUT_CAP = 12;

/** OVR floor for a snap-share / bench trade request. */
export const TRADE_OVR = 74;
/** How close to the last starter before a bench player complains. */
export const TRADE_OVR_GAP = 3;
/** Per-eligible chance a buried starter-caliber player asks out. */
export const TRADE_ROLE_P = 0.11;
/** Per-eligible chance a money-only veteran asks out (no holdout). */
export const TRADE_MONEY_P = 0.05;
/** League cap on new trade requests in one evaluation. */
export const TRADE_CAP = 14;

/** Rookie-scale deals do not hold out. */
export const ROOKIE_SCALE_YEARS = 3;
/** Regular-season weeks a holdout sits before auto-reporting. */
export const HOLDOUT_AUTO_REPORT_WEEKS = 4;

/**
 * Holdout-chance multipliers by hidden character grade.
 * Proposed defaults — Matt signs. No holdout-by-character block in
 * nfl-reference.md. Major escalates harder than a trade request.
 */
export const CHARACTER_HOLDOUT: Record<RiskGrade, number> = {
  clean: 1,
  minor: 1.10,
  moderate: 1.35,
  major: 1.70,
};

/** Trade-request chance. Shallower than holdout so majors escalate. */
export const CHARACTER_DEMAND: Record<RiskGrade, number> = {
  clean: 1,
  minor: 1.05,
  moderate: 1.20,
  major: 1.35,
};

const SKIP_POS = new Set(["K", "P"]);

export function characterRiskOf(p: Player): RiskGrade {
  return p.profile?.characterRisk ?? "clean";
}

export function characterHoldoutMultiplier(p: Player): number {
  return CHARACTER_HOLDOUT[characterRiskOf(p)];
}

export function characterDemandMultiplier(p: Player): number {
  return CHARACTER_DEMAND[characterRiskOf(p)];
}

export function holdoutChance(p: Player): number {
  return Math.min(0.85, HOLDOUT_P * characterHoldoutMultiplier(p));
}

export function tradeChance(p: Player, reason: PsychReason): number {
  const base = reason === "role" || reason === "roleAndMoney" ? TRADE_ROLE_P : TRADE_MONEY_P;
  return Math.min(0.85, base * characterDemandMultiplier(p));
}

export function psychologyChildRng(state: GameState): Rng {
  return childRng(state.seed, state.season, state.week, "psychology");
}

function childRng(seed: number, season: number, week: number, tag: string): Rng {
  let h = seed >>> 0;
  h = Math.imul(h ^ season, 0x9e3779b9);
  h = Math.imul(h ^ (week + 1), 0x85ebca6b);
  for (let i = 0; i < tag.length; i++) h = Math.imul(h ^ tag.charCodeAt(i), 0xc2b2ae35);
  return new Rng((h >>> 0) || 0x9e3779b9);
}

/** Remaining-deal APY on what is left of the deal (`contractApy` in contractApy.ts). */
export function contractApy(p: Player): number {
  return dealApy(p.contract);
}

export function marketValue(state: GameState, p: Player): number {
  return marketApy(p.ovr, p.pos, p.age, state.season, startSeason(state), state.economyVersion);
}

export function payRatio(state: GameState, p: Player): number {
  const market = marketValue(state, p);
  if (market <= 0) return 1;
  return contractApy(p) / market;
}

export function isContractYear(p: Player): boolean {
  return expiresAtRollover(p.contract) && !p.prospect && !p.retired;
}

export function onRookieScale(p: Player): boolean {
  return p.draftedRound !== null && p.yearsPro <= ROOKIE_SCALE_YEARS;
}

type RoleOrders = ReturnType<typeof positionOrders>;

/**
 * Nominal slot in the club's depth order (`depthChart.ts`): stale, departed
 * and duplicate ids are ignored and unlisted players slot in as the weekly
 * refresh would place them, so a chart left stale between refreshes (an
 * offseason signing, a trade) cannot invent or erase a role.
 */
function chartIndex(state: GameState, p: Player, orders: RoleOrders = positionOrders(state)): number {
  if (p.teamId === null) return -1;
  const team = state.teams[p.teamId];
  if (!team) return -1;
  return orders(team, p.pos).findIndex((member) => member.id === p.id);
}

export function isStarter(state: GameState, p: Player, orders?: RoleOrders): boolean {
  const i = chartIndex(state, p, orders);
  return i >= 0 && i < STARTERS[p.pos];
}

function lastStarterOvr(state: GameState, p: Player, orders: RoleOrders): number {
  if (p.teamId === null) return 0;
  const team = state.teams[p.teamId];
  if (!team) return 0;
  const starters = orders(team, p.pos).slice(0, STARTERS[p.pos]);
  const worst = Math.min(99, ...starters.map((member) => member.ovr));
  return worst === 99 ? 0 : worst;
}

function rostered(p: Player): boolean {
  return p.teamId !== null && !p.retired && !p.prospect && isActiveRoster(p) && !SKIP_POS.has(p.pos);
}

export function moneyDiscontent(state: GameState, p: Player): boolean {
  if (!rostered(p) || onRookieScale(p) || !p.contract) return false;
  if (p.ovr < HOLDOUT_OVR) return false;
  return payRatio(state, p) < HOLDOUT_PAY;
}

/**
 * Starting role at healthy standing (`healthyIndex`): an injury-driven
 * demotion is not a loss of role, whether he is still hurt or has healed
 * and the chart has not refreshed yet. New role complaints read this; holdout eligibility and cover keep `isStarter`.
 */
export function holdsRole(state: GameState, p: Player, orders: RoleOrders = positionOrders(state)): boolean {
  if (isStarter(state, p, orders)) return true;
  if (p.teamId === null) return false;
  const team = state.teams[p.teamId];
  if (!team) return false;
  const i = healthyIndex(orders, team, p);
  return i >= 0 && i < STARTERS[p.pos];
}

/**
 * "CB2 when healthy" for a player whose nominal slot is not a starting one
 * only because of an injury (`holdsRole` without `isStarter`); "" otherwise.
 */
export function healthySlotNote(state: GameState, p: Player, orders: RoleOrders = positionOrders(state)): string {
  if (p.teamId === null || isStarter(state, p, orders)) return "";
  const team = state.teams[p.teamId];
  if (!team) return "";
  const i = healthyIndex(orders, team, p);
  if (i < 0 || i >= STARTERS[p.pos]) return "";
  return `${p.pos}${i + 1} ${p.injuryWeeks > 0 ? "when healthy" : "at the next depth refresh"}`;
}

export function roleDiscontent(state: GameState, p: Player, orders?: RoleOrders): boolean {
  if (!rostered(p) || p.yearsPro < 2) return false;
  if (p.ovr < TRADE_OVR) return false;
  // A hurt player is not asking for snaps he cannot play.
  if (p.injuryWeeks > 0) return false;
  const roles = orders ?? positionOrders(state);
  if (holdsRole(state, p, roles)) return false;
  const last = lastStarterOvr(state, p, roles);
  return last > 0 && p.ovr + TRADE_OVR_GAP >= last;
}

export function psychReason(state: GameState, p: Player, orders?: RoleOrders): PsychReason | null {
  const money = moneyDiscontent(state, p);
  const role = roleDiscontent(state, p, orders);
  if (money && role) return "roleAndMoney";
  if (money) return "money";
  if (role) return "role";
  return null;
}

export function discontentScore(state: GameState, p: Player): number {
  const money = moneyDiscontent(state, p) ? Math.min(1, (HOLDOUT_PAY - payRatio(state, p)) / HOLDOUT_PAY) : 0;
  const role = roleDiscontent(state, p) ? Math.min(1, (p.ovr - TRADE_OVR + 4) / 16) : 0;
  return money * 0.6 + role * 0.4;
}

function liveDemand(p: Player): boolean {
  return !!(p.psychology?.holdout || p.psychology?.tradeRequest);
}

function demandResolved(state: GameState, p: Player, orders: RoleOrders): boolean {
  const psy = p.psychology;
  if (!psy || !liveDemand(p)) return true;
  if (p.teamId === null || p.retired || p.prospect) return true;
  if (psy.teamId !== undefined && psy.teamId !== p.teamId) return true;
  if (psy.holdout && !moneyDiscontent(state, p) && payRatio(state, p) >= HOLDOUT_PAY + 0.08) return true;
  if (psy.tradeRequest) {
    const remaining = openReason(state, p, orders);
    if (remaining === null) return true;
    if (state.economyVersion === 2) psy.rolePending = remaining !== "money";
  }
  return false;
}

/** Automatic injury cover is not a promotion. Evaluate the entire room
 * healthy, including incumbents on IR. An explicit depth order still wins. */
export function hasStartingAssignment(state: GameState, p: Player, orders: RoleOrders): boolean {
  if (p.teamId === null || !holdsRole(state, p, orders)) return false;
  const team = state.teams[p.teamId];
  if (!team) return false;
  if (positionIsManual(team, p.pos) || p.psychology?.reason === "money") return true;
  if (!isActiveRoster(p)) return false;
  const healthy = { ...p, injuryWeeks: 0 };
  const ahead = orders(team, p.pos).filter(other =>
    other.id !== p.id && (isActiveRoster(other) || other.status === "ir") &&
    compareDepth({ ...other, status: undefined, injuryWeeks: 0 }, healthy) < 0
  );
  return ahead.length < STARTERS[p.pos];
}

/**
 * The reason a live demand is still open right now: exactly the tests
 * `demandResolved` reads, so the desk names what is actually blocking it.
 * A trade request needs a starting assignment and pay out of
 * `moneyDiscontent`; a holdout is only ever about pay. Null when nothing
 * blocks it any more: it clears at the next evaluation. Read-only; the
 * reason recorded at filing is history and is not rewritten.
 */
export function openReason(state: GameState, p: Player, orders?: RoleOrders): PsychReason | null {
  const psy = p.psychology;
  if (!psy || !liveDemand(p)) return null;
  const money = moneyDiscontent(state, p);
  if (psy.holdout) return money || payRatio(state, p) < HOLDOUT_PAY + 0.08 ? "money" : null;
  // Only the managed club has a GM assigning a role through the decision inbox.
  // Preserve CPU request lifetimes and the league's seeded transaction stream.
  const roles = orders ?? positionOrders(state);
  const role = p.teamId === state.userTeamId
    ? !hasStartingAssignment(state, p, roles)
    : !holdsRole(state, p, roles);
  if (money && role) return "roleAndMoney";
  if (money) return "money";
  if (role) return "role";
  return null;
}

/** Desk wording for a live demand's open reason (`openReason`). */
export function openReasonLabel(state: GameState, p: Player, orders?: RoleOrders): string {
  const reason = openReason(state, p, orders);
  if (reason) return reasonLabel(reason);
  return p.psychology?.holdout
    ? "is now paid to his market; the holdout ends at the next evaluation"
    : "now has the role and pay he asked for; the request clears at the next evaluation";
}

function clearDemand(p: Player): void {
  if (!p.psychology) return;
  p.psychology.holdout = false;
  p.psychology.tradeRequest = false;
}

function fileDemand(
  state: GameState,
  p: Player,
  kind: "holdout" | "tradeRequest",
  reason: PsychReason,
): void {
  p.psychology = {
    ...p.psychology,
    holdout: kind === "holdout",
    tradeRequest: kind === "tradeRequest",
    reason,
    rolePending: kind === "tradeRequest" && reason !== "money",
    filedSeason: state.season,
    filedWeek: state.week,
    teamId: p.teamId ?? undefined,
  };
  if (!state.seasonCounters) state.seasonCounters = {};
  if (kind === "holdout") {
    state.seasonCounters.holdouts = (state.seasonCounters.holdouts ?? 0) + 1;
  } else {
    state.seasonCounters.tradeRequests = (state.seasonCounters.tradeRequests ?? 0) + 1;
  }
  if (p.teamId === state.userTeamId) {
    recordLedger(state, { k: kind === "holdout" ? "holdout" : "request", a: 1, c: reason, p: [p.id] });
    const verb = kind === "holdout" ? "Holdout" : "Trade request";
    pushLog(state, {
      season: state.season,
      week: state.week,
      kind: "transaction",
      text: `${verb}: ${playerName(p)} (${p.pos}) — ${reasonLabel(reason)}.`,
    });
  }
}

export function reasonLabel(reason: PsychReason): string {
  if (reason === "money") return "wants to be paid with the market";
  if (reason === "role") return "wants a starting role";
  return "wants snaps and a new deal";
}

export function plantDemand(
  state: GameState,
  playerId: number,
  kind: "holdout" | "tradeRequest",
  reason: PsychReason = kind === "holdout" ? "money" : "role",
): boolean {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return false;
  fileDemand(state, p, kind, reason);
  return true;
}

export function resolveDemand(state: GameState, playerId: number, why = "extended"): boolean {
  const p = state.players.find((x) => x.id === playerId);
  if (!p?.psychology || !liveDemand(p)) return false;
  recordDemandEnd(state, p, why);
  clearDemand(p);
  return true;
}

/**
 * Why a live demand is ending, for the ledger. Same tests as
 * `demandResolved`, in the same order. Pure.
 */
export type DemandEndReason =
  | "traded" | "released" | "retired" | "paid" | "role" | "both" | "report" | "extended"
  | "expired" | "left";

function demandEndReason(state: GameState, p: Player): DemandEndReason {
  const psy = p.psychology!;
  if (p.retired) return "retired";
  if (p.teamId === null) return "released";
  if (psy.teamId !== undefined && psy.teamId !== p.teamId) {
    // Playtest 2 (2026-12-08) minor 4: a player who walked in free agency
    // was recorded as "traded to WAS". Only a trade on record is a trade.
    return tradedAwaySinceFiling(state, p) ? "traded" : "left";
  }
  if (psy.holdout) return "paid";
  const role = psy.reason === "role" || psy.reason === "roleAndMoney";
  const money = psy.reason === "money" || psy.reason === "roleAndMoney";
  if (role && money) return "both";
  if (money) return "paid";
  return "role";
}

/**
 * True when the ledger holds a trade that sent him away after his demand
 * was filed. The ledger only records the user's club, which is the only
 * club whose demand endings are recorded.
 */
function tradedAwaySinceFiling(state: GameState, p: Player): boolean {
  const rows = state.ledger ?? [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (!r.p?.includes(p.id)) continue;
    if (r.k === "trade") return true;
    if (r.k === "holdout" || r.k === "request") return false;
  }
  return false;
}

/**
 * Contracts that expired took these players off the user's club. A demand
 * filed there ends now, recorded as an expiry, rather than staying open on a
 * free agent and closing later as a "trade" when he signs elsewhere
 * (playtest 2, 2026-12-08, minor 4). Demands filed at CPU clubs are left to
 * the next evaluation exactly as before. No RNG.
 */
export function closeExpiredDemands(state: GameState, expiring: readonly Player[]): void {
  for (const p of expiring) {
    if (!liveDemand(p)) continue;
    if (p.psychology?.teamId !== state.userTeamId) continue;
    recordDemandEnd(state, p, "expired");
    clearDemand(p);
  }
}

/** Ledger row when a demand filed against the user's club ends. */
function recordDemandEnd(state: GameState, p: Player, why: DemandEndReason | string): void {
  const club = p.psychology?.teamId ?? p.teamId;
  if (club !== state.userTeamId) return;
  recordLedger(state, {
    k: p.psychology?.holdout ? "holdoutEnd" : "requestEnd",
    a: 1,
    c: why,
    p: [p.id],
    ...(p.teamId !== null && p.teamId !== club ? { t: p.teamId } : {}),
  });
}

export function holdoutElapsedWeeks(state: GameState, p: Player): number {
  const psy = p.psychology;
  if (!psy?.holdout) return 0;
  const filedSeason = psy.filedSeason ?? state.season;
  const filedWeek = psy.filedWeek ?? 0;
  if (filedSeason < state.season) return HOLDOUT_AUTO_REPORT_WEEKS + 1;
  if (state.phase !== "regular" && state.phase !== "playoffs") return 0;
  const start = filedWeek < 1 ? 1 : filedWeek;
  return state.week - start + 1;
}

/** On the 53 but does not play until the holdout resolves or auto-reports. */
export function isHoldoutInactive(state: GameState, p: Player): boolean {
  if (!p.psychology?.holdout) return false;
  if (state.phase !== "regular" && state.phase !== "playoffs") return false;
  return holdoutElapsedWeeks(state, p) <= HOLDOUT_AUTO_REPORT_WEEKS;
}

/**
 * The user's starters who are out right now because of a live holdout.
 * Starter means a top-`STARTERS` slot in the nominal depth order
 * (`positionOrders`), so a holdout does not lose his role by sitting out.
 * A holdout who is also injured is out for the injury and is not listed;
 * IR, practice squad, a flag filed at another club and a holdout past the
 * auto-report clock are not listed either. Pure: no RNG, no writes.
 */
export function unavailableDemandStarters(state: GameState): Set<number> {
  const out = new Set<number>();
  if (!state.teams[state.userTeamId]) return out;
  const orders = positionOrders(state);
  for (const p of state.players) {
    if (p.teamId !== state.userTeamId || p.retired || p.prospect) continue;
    if (!isActiveRoster(p) || p.injuryWeeks > 0) continue;
    if (!isHoldoutInactive(state, p)) continue;
    const filedAt = p.psychology?.teamId;
    if (filedAt !== undefined && filedAt !== p.teamId) continue;
    if (isStarter(state, p, orders)) out.add(p.id);
  }
  return out;
}

function holdoutEligible(state: GameState, p: Player, orders: RoleOrders): boolean {
  if (liveDemand(p) || !moneyDiscontent(state, p)) return false;
  if (p.psychology?.autoReportedSeason === state.season) return false;
  return isStarter(state, p, orders) || p.ovr >= HOLDOUT_OVR + 4;
}

function tradeEligible(state: GameState, p: Player, orders: RoleOrders): boolean {
  if (liveDemand(p)) return false;
  return roleDiscontent(state, p, orders) || (moneyDiscontent(state, p) && p.yearsPro >= 4);
}

/**
 * Evaluate locker-room demands for this (season, week). Child stream only.
 * Idempotent: a second call in the same week is a no-op.
 */
export function runPsychology(state: GameState): void {
  if (state.psychTick?.season === state.season && state.psychTick?.week === state.week) return;

  // One role lookup per evaluation. Demands change no team, position or chart,
  // so it stays valid for the whole pass.
  const orders = positionOrders(state);
  for (const p of state.players) {
    if (p.psychology?.holdout && holdoutElapsedWeeks(state, p) > HOLDOUT_AUTO_REPORT_WEEKS) {
      p.psychology.autoReportedSeason = state.season;
      recordDemandEnd(state, p, "report");
      clearDemand(p);
      if (p.teamId === state.userTeamId) {
        pushLog(state, {
          season: state.season,
          week: state.week,
          kind: "transaction",
          text: `Holdout ended: ${playerName(p)} (${p.pos}) reported after ${HOLDOUT_AUTO_REPORT_WEEKS} weeks.`,
        });
      }
      continue;
    }
    if (liveDemand(p) && demandResolved(state, p, orders)) {
      recordDemandEnd(state, p, demandEndReason(state, p));
      clearDemand(p);
    }
  }

  const rng = psychologyChildRng(state);
  const ordered = state.players.filter(rostered).slice().sort((a, b) => a.id - b.id);

  let newHoldouts = 0;
  let newTrades = 0;
  for (const p of ordered) {
    if (liveDemand(p)) continue;
    const reason = psychReason(state, p, orders);
    if (!reason) continue;

    if (holdoutEligible(state, p, orders) && newHoldouts < HOLDOUT_CAP && rng.chance(holdoutChance(p))) {
      fileDemand(state, p, "holdout", reason === "role" ? "money" : reason);
      newHoldouts++;
      continue;
    }
    if (tradeEligible(state, p, orders) && newTrades < TRADE_CAP && rng.chance(tradeChance(p, reason))) {
      fileDemand(state, p, "tradeRequest", reason);
      newTrades++;
    }
  }

  state.psychTick = { season: state.season, week: state.week };
}

export interface PsychologyView {
  holdouts: Player[];
  tradeRequests: Player[];
  contractYear: Player[];
}

/** Read-only desk view. No RNG, no mutation. */
export function psychologyView(state: GameState, teamId: number): PsychologyView {
  const club = state.players.filter((p) => p.teamId === teamId && !p.retired && !p.prospect);
  const holdouts = club.filter((p) => p.psychology?.holdout).sort((a, b) => b.ovr - a.ovr);
  const tradeRequests = club.filter((p) => p.psychology?.tradeRequest).sort((a, b) => b.ovr - a.ovr);
  const contractYear = club
    .filter((p) => isContractYear(p) && p.ovr >= 70)
    .sort((a, b) => b.ovr - a.ovr);
  return { holdouts, tradeRequests, contractYear };
}

export function holdoutDetail(state: GameState, p: Player): string {
  const market = marketValue(state, p);
  const apy = contractApy(p);
  const gap = Math.max(0, market - apy);
  return `${playerName(p)} (${p.pos}, ${p.ovr} OVR) is at ${formatMoney(apy)} against a ${formatMoney(market)} market${gap > 0 ? ` — ${formatMoney(gap)} light` : ""}.`;
}

export function tradeRequestDetail(state: GameState, p: Player): string {
  const orders = positionOrders(state);
  const reason = liveDemand(p) ? openReasonLabel(state, p, orders) : reasonLabel(psychReason(state, p, orders) ?? "role");
  const i = chartIndex(state, p, orders);
  const note = !hasStartingAssignment(state, p, orders)
    ? isStarter(state, p, orders) ? "temporary cover" : ""
    : healthySlotNote(state, p, orders);
  const slot = `${i >= 0 ? `${p.pos}${i + 1}` : p.pos}${note ? ` (${note})` : ""}`;
  return `${playerName(p)} (${p.pos}, ${p.ovr} OVR) is ${slot} and ${reason}.`;
}

export function demandNearDeadline(state: GameState): boolean {
  return state.phase === "regular" && state.week >= TRADE_DEADLINE_WEEK - 1;
}

/**
 * League-wide counts for the frequency harness. Does not write.
 */
export function psychologyCensus(state: GameState): { holdouts: number; tradeRequests: number; contractYear: number } {
  let holdouts = 0;
  let tradeRequests = 0;
  let contractYear = 0;
  for (const p of state.players) {
    if (p.teamId === null || p.retired || p.prospect) continue;
    if (p.psychology?.holdout) holdouts++;
    if (p.psychology?.tradeRequest) tradeRequests++;
    if (isContractYear(p)) contractYear++;
  }
  return { holdouts, tradeRequests, contractYear };
}

/** Holdout counts by character grade. Does not write. */
export function psychologyCensusByCharacter(
  state: GameState,
): Record<RiskGrade, { players: number; holdouts: number }> {
  const out: Record<RiskGrade, { players: number; holdouts: number }> = {
    clean: { players: 0, holdouts: 0 },
    minor: { players: 0, holdouts: 0 },
    moderate: { players: 0, holdouts: 0 },
    major: { players: 0, holdouts: 0 },
  };
  for (const p of state.players) {
    if (p.teamId === null || p.retired || p.prospect) continue;
    const g = characterRiskOf(p);
    out[g].players++;
    if (p.psychology?.holdout) out[g].holdouts++;
  }
  return out;
}
