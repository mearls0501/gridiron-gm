import { positionOrders } from "../core/depthChart";
import { GameState, Player, STARTERS, TRADE_DEADLINE_WEEK } from "../core/types";
import { hasUpcomingUserGame, availabilityReason } from "../core/franchiseContext";
import { HOLDOUT_AUTO_REPORT_WEEKS, holdoutElapsedWeeks, isHoldoutInactive, reasonLabel } from "../core/psychology";
import { isActiveRoster } from "../core/select";
import { tradeWindowOpen } from "../core/trades";
import { isOnBye } from "../core/season/engine";

export interface WeeklyDemand {
  player: Player;
  kind: "holdout" | "tradeRequest";
  fresh: boolean;
  filed: string;
  role: string;
  reason: string;
  cost: string;
  clock: string;
  urgent: boolean;
  recordedGames: number | null;
}

/** Filing identity, eligibility and clocks are projections of the recorded save. */
export function weeklyDemands(state: GameState): WeeklyDemand[] {
  const orders = positionOrders(state);
  return state.players.flatMap((p): WeeklyDemand[] => {
    const psy = p.psychology;
    if (p.teamId !== state.userTeamId || p.retired || p.prospect || !psy ||
      (psy.teamId !== undefined && psy.teamId !== p.teamId) || (!psy.holdout && !psy.tradeRequest)) return [];
    const held = isHoldoutInactive(state, p);
    if (psy.holdout && !held && (state.phase === "regular" || state.phase === "playoffs")) return [];
    const known = psy.filedSeason !== undefined && psy.filedWeek !== undefined;
    const fresh = known && psy.filedSeason === state.season && psy.filedWeek === state.week;
    const i = orders(state.teams[state.userTeamId], p.pos).findIndex(member => member.id === p.id);
    const role = `${i >= 0 ? `${p.pos}${i + 1}` : "Off depth chart"}${i >= 0 && i < STARTERS[p.pos] ? " · starting slot" : ""}`;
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
        : held ? `Automatic report at the Week ${Math.max(1, psy.filedWeek!) + HOLDOUT_AUTO_REPORT_WEEKS} evaluation · ${remaining} weekly advance${remaining === 1 ? "" : "s"} remaining. Byes count toward the wait.`
          : psy.filedSeason === state.season && psy.filedWeek! <= 0
            ? "The four-week absence clock starts in the regular season."
            : "No game to miss in this phase. Return status is checked as the calendar advances."
      : tradeWindowOpen(state)
        ? state.phase === "regular" ? `Trade window closes before playing Week ${TRADE_DEADLINE_WEEK + 1}. Waiting does not automatically clear the request.` : "Trade window open. Waiting does not automatically clear the request."
        : "Trade window closed. The request can persist; review role and pay in the meantime.";
    const observed = state.availabilityHistory?.find(r => r.teamId === state.userTeamId && r.season === state.season)?.players.find(r => r.playerId === p.id);
    return [{ player: p, kind: psy.holdout ? "holdout" : "tradeRequest", fresh,
      filed: known ? `${psy.filedSeason} · ${psy.filedWeek === 0 ? "preseason" : `Week ${psy.filedWeek}`}` : "Filing date unrecorded",
      role, reason: psy.reason ? reasonLabel(psy.reason) : "Reason unrecorded", cost, clock,
      urgent: inactive && gamesAhead, recordedGames: observed?.holdoutGames ?? null }];
  }).sort((a,b) => Number(b.urgent) - Number(a.urgent) || Number(b.fresh) - Number(a.fresh) || a.player.id - b.player.id);
}

export function reportedThisWeek(state: GameState): Player[] {
  if (state.phase !== "regular" && state.phase !== "playoffs") return [];
  return state.players.filter(p => p.teamId === state.userTeamId && !p.retired && !p.prospect &&
    !p.psychology?.holdout && p.psychology?.autoReportedSeason === state.season &&
    p.psychology.filedSeason === state.season && p.psychology.filedWeek !== undefined &&
    state.week === Math.max(1, p.psychology.filedWeek) + HOLDOUT_AUTO_REPORT_WEEKS);
}

/** Used by the existing starter-loss pause preference; ongoing demands do not re-pause. */
export function unavailableDemandStarters(state: GameState): Set<number> {
  if (!hasUpcomingUserGame(state)) return new Set();
  const orders = positionOrders(state);
  return new Set(state.players.filter(p => p.teamId === state.userTeamId && !p.retired && !p.prospect &&
    isActiveRoster(p) && p.injuryWeeks <= 0 && isHoldoutInactive(state, p) &&
    (p.psychology?.teamId === undefined || p.psychology.teamId === p.teamId) &&
    orders(state.teams[state.userTeamId], p.pos).slice(0, STARTERS[p.pos]).some(member => member.id === p.id)).map(p => p.id));
}
