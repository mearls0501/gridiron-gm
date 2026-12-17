import { GameState, Player, PsychReason, STARTERS, TRADE_DEADLINE_WEEK } from "../core/types";
import type { ActionItem } from "../core/season/briefing";
import { positionOrders } from "../core/depthChart";
import { hasUpcomingUserGame, availabilityReason } from "../core/franchiseContext";
import {
  HOLDOUT_AUTO_REPORT_WEEKS, hasStartingAssignment, healthySlotNote, holdoutElapsedWeeks, isHoldoutInactive, openReason, openReasonLabel,
} from "../core/psychology";
import { isActiveRoster } from "../core/select";
import { tradeWindowOpen } from "../core/trades";
import { isOnBye } from "../core/season/engine";
import { LEDGER_PHASES } from "../core/ledger";
import { unavailableDemandStarters } from "../core/psychology";
import { playerName } from "../core/ratings";
import { describeLedgerEntry, settledBy } from "./ledger";

/**
 * One open holdout or trade request on the user's club, as the weekly desk
 * shows it: when it was filed, the player's nominal role, what it costs this
 * week, and the clock that ends it.
 */
export interface WeeklyDemand {
  player: Player;
  kind: "holdout" | "tradeRequest";
  /** Filed at this (season, week). Otherwise ongoing. */
  fresh: boolean;
  /** "2026 · Week 3", "2026 · preseason" or "Filing date unrecorded". */
  filed: string;
  /** Nominal depth slot, e.g. "QB1 · Starting Slot". */
  role: string;
  /** What keeps it open right now (`openReason`), not the filing reason. */
  reason: string;
  /** Machine form of `reason`; null once role and pay are met. Drives the row actions. */
  reasonKind: PsychReason | null;
  /** This week's availability cost, including IR / bye / phase notes. */
  cost: string;
  /** Auto-report clock ("week N of 4" as a remaining count) or trade-window note. */
  clock: string;
  /** Inactive on the active roster with a club game still to play. */
  urgent: boolean;
  /** Games recorded with a holdout flag. Null until a decision ledger exists. */
  recordedGames: number | null;
}

/**
 * Filing identity, eligibility and clocks are projections of the recorded
 * save. Pure: no RNG, no writes. A flag filed against a former club is not a
 * current demand.
 */
export function weeklyDemands(state: GameState): WeeklyDemand[] {
  const orders = positionOrders(state);
  const team = state.teams[state.userTeamId];
  return state.players.flatMap((p): WeeklyDemand[] => {
    const psy = p.psychology;
    if (p.teamId !== state.userTeamId || p.retired || p.prospect || !psy ||
      (psy.teamId !== undefined && psy.teamId !== p.teamId) || (!psy.holdout && !psy.tradeRequest)) return [];
    const held = isHoldoutInactive(state, p);
    if (psy.holdout && !held && (state.phase === "regular" || state.phase === "playoffs")) return [];
    const known = psy.filedSeason !== undefined && psy.filedWeek !== undefined;
    const fresh = known && psy.filedSeason === state.season && psy.filedWeek === state.week;
    const i = orders(team, p.pos).findIndex((member) => member.id === p.id);
    const assigned = !psy.tradeRequest || hasStartingAssignment(state, p, orders);
    const starting = i >= 0 && i < STARTERS[p.pos];
    const assignment = starting && !assigned
      ? "Temporary Cover" : starting ? "Starting Slot" : assigned ? healthySlotNote(state, p, orders) : "";
    const role = `${i >= 0 ? `${p.pos}${i + 1}` : "Off Depth Chart"}${assignment ? ` · ${assignment}` : ""}`;
    const inactive = held && isActiveRoster(p);
    const gamesAhead = hasUpcomingUserGame(state);
    let cost = psy.holdout
      ? held ? inactive ? `${gamesAhead ? "Unavailable while holding out" : "No remaining club game to miss"}. ${isOnBye(state, state.userTeamId) ? "No game this week; the return clock still advances." : "Review the next eligible player in the depth chart."}`
        : "Holdout flag remains; this player is outside the active roster."
        : "Contract demand; no holdout game absence in this phase."
      : `A trade request alone does not sideline him.${availabilityReason(state, p) ? ` Current status: ${availabilityReason(state, p)}.` : " He remains available for selection."}`;
    if (psy.holdout && (p.status === "ir" || p.status === "ps" || p.injuryWeeks > 0)) cost += ` Other restriction: ${availabilityReason(state, p)}.`;
    const remaining = Math.max(0, HOLDOUT_AUTO_REPORT_WEEKS - holdoutElapsedWeeks(state, p) + 1);
    const clock = psy.holdout
      ? !known ? "Filing date unrecorded; exact automatic return week unavailable."
        : held ? `Holdout week ${holdoutElapsedWeeks(state, p)} of ${HOLDOUT_AUTO_REPORT_WEEKS} · automatic report at the Week ${Math.max(1, psy.filedWeek!) + HOLDOUT_AUTO_REPORT_WEEKS} evaluation · ${remaining} weekly advance${remaining === 1 ? "" : "s"} remaining. Byes count toward the wait.`
          : psy.filedSeason === state.season && psy.filedWeek! <= 0
            ? "The four-week absence clock starts in the regular season."
            : "No game to miss in this phase. Return status is checked as the calendar advances."
      : tradeWindowOpen(state)
        ? state.phase === "regular" ? `Trade window closes before playing Week ${TRADE_DEADLINE_WEEK + 1}. Waiting does not automatically clear the request.` : "Trade window open. Waiting does not automatically clear the request."
        : "Trade window closed. The request can persist; review role and pay in the meantime.";
    return [{
      player: p, kind: psy.holdout ? "holdout" : "tradeRequest", fresh,
      filed: known ? `${psy.filedSeason} · ${psy.filedWeek === 0 ? "preseason" : `Week ${psy.filedWeek}`}` : "Filing date unrecorded",
      role, reason: openReasonLabel(state, p, orders), reasonKind: openReason(state, p, orders), cost, clock,
      urgent: inactive && gamesAhead,
      // No per-player decision ledger yet (D6), so nothing is claimed here.
      recordedGames: null,
    }];
  }).sort((a, b) => Number(b.urgent) - Number(a.urgent) || Number(b.fresh) - Number(a.fresh) || a.player.id - b.player.id);
}

/**
 * Which levers a demand row offers, from what keeps it open (`reasonKind`):
 * pay (extension / finances) and role (depth chart). A holdout offers both:
 * its contract, and cover for the starter it sidelines.
 */
export function demandLevers(d: Pick<WeeklyDemand, "kind" | "reasonKind">): { pay: boolean; role: boolean } {
  if (d.kind === "holdout") return { pay: true, role: true };
  return {
    pay: d.reasonKind === "money" || d.reasonKind === "roleAndMoney",
    role: d.reasonKind === "role" || d.reasonKind === "roleAndMoney",
  };
}

/** User players whose holdout auto-reported at this week's evaluation. Pure. */
export function reportedThisWeek(state: GameState): Player[] {
  if (state.phase !== "regular" && state.phase !== "playoffs") return [];
  return state.players.filter((p) => p.teamId === state.userTeamId && !p.retired && !p.prospect &&
    !p.psychology?.holdout && p.psychology?.autoReportedSeason === state.season &&
    p.psychology.filedSeason === state.season && p.psychology.filedWeek !== undefined &&
    state.week === Math.max(1, p.psychology.filedWeek) + HOLDOUT_AUTO_REPORT_WEEKS);
}

/**
 * Why a Hub sim stopped here, for the hub (the toast is gone after a few
 * seconds). The opt-in stop (`pauseOnStarterHoldout`, #284) fires after the
 * step in which a holdout newly keeps a starter out, so the hub names the
 * starters whose holdout was filed this week and sits them now. Null when
 * the setting is off or no such starter exists. Pure.
 */
export function holdoutPauseNote(state: GameState): string | null {
  if (state.settings?.pauseOnStarterHoldout !== true) return null;
  if (state.phase !== "regular" && state.phase !== "playoffs") return null;
  const out = unavailableDemandStarters(state);
  const fresh = state.players.filter((p) => out.has(p.id)
    && p.psychology?.filedSeason === state.season && p.psychology?.filedWeek === state.week);
  if (fresh.length === 0) return null;
  const who = fresh.length === 1
    ? `your starting ${fresh[0].pos} ${playerName(fresh[0])} began a holdout`
    : `${fresh.length} starters began holding out (${fresh.map((p) => `${p.pos} ${playerName(p)}`).join(", ")})`;
  return `The sim stopped here because ${who}. You asked it to pause when a starter begins a holdout (Settings).`;
}

/** A holdout or trade request that ended at this step, from the decision ledger. */
export interface DemandEnding {
  playerId: number;
  text: string;
}

/**
 * Holdouts and trade requests on the user's club that ended at the current
 * step (this week in season, this phase in the offseason), sourced from the
 * ledger rows the demand writer records. Clock-driven auto-reports are left
 * to `reportedThisWeek`. Pure.
 */
export function demandEndingsNow(state: GameState): DemandEnding[] {
  const ph = LEDGER_PHASES.indexOf(state.phase);
  const week = state.phase === "regular" || state.phase === "playoffs" ? state.week : 0;
  const out: DemandEnding[] = [];
  for (const e of state.ledger ?? []) {
    if (e.k !== "holdoutEnd" && e.k !== "requestEnd") continue;
    if (e.s !== state.season || e.ph !== ph || e.w !== week || e.c === "report") continue;
    const id = e.p?.[0];
    if (id === undefined) continue;
    const by = settledBy(state, e);
    out.push({
      playerId: id,
      text: `${describeLedgerEntry(state, e)}${by ? ` (after your move: ${describeLedgerEntry(state, by)})` : ""}.`,
    });
  }
  return out;
}

/**
 * How the inbox groups `buildActionItems`: decisions (urgent first, demand
 * summaries dropped when per-player rows replace them), what Play Week does
 * itself, and the scouting calendar, which is never urgent and sits after
 * the decisions. Pure.
 */
export function splitInbox(items: ActionItem[], perPlayerDemands: boolean): {
  choices: ActionItem[]; automatic: ActionItem[]; calendar: ActionItem[];
} {
  const calendar = items.filter((a) => !a.automatic && a.category === "scouting");
  const choices = items.filter((a) => !a.automatic && a.category !== "scouting" && !(perPlayerDemands && a.category === "demand"));
  const automatic = items.filter((a) => a.automatic);
  return { choices, automatic, calendar };
}
