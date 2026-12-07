import { refreshTeamDepthChart } from "../core/generate";
import { fillUserMinimum, reconcileRoster } from "../core/offseason/contracts";
import { playerName } from "../core/ratings";
import { Rng } from "../core/rng";
import { formatMoney, rosterCount } from "../core/select";
import { GameState, rosterLimit } from "../core/types";
import { screenCap, screenCapHit } from "./resignStep";
import { autoFixComplianceToast } from "./seasonStartGate";

/**
 * "fill": the roster page's Auto-fill (one-year minimums at short
 * positions, no cuts). "fix": the hub's Auto-fix (`reconcileRoster`).
 */
export type RosterRepairMode = "fill" | "fix";

export interface RosterRepairPlan {
  mode: RosterRepairMode;
  /** The repaired franchise. Live state is untouched until it is adopted. */
  state: GameState;
  /** One line per player or contract move, for the review dialog. */
  changes: string[];
  /** Roster and cap after the repair. */
  summary: string;
  /** Toast shown once the plan is applied. Same copy the button used to show. */
  toast: string;
}

/**
 * Run the real repair on a private copy so the user can review it first.
 * Declining changes nothing, the live RNG included, and asking twice gives
 * the same proposal.
 */
export function planRosterRepair(state: GameState, mode: RosterRepairMode): RosterRepairPlan {
  const proposed = JSON.parse(JSON.stringify(state)) as GameState;
  const teamId = state.userTeamId;
  const before = rosterCount(proposed, teamId);
  const rng = new Rng(proposed.rngState);
  let toast: string;
  if (mode === "fill") {
    const filled = fillUserMinimum(proposed, teamId, rng);
    proposed.rngState = rng.state;
    refreshTeamDepthChart(proposed, proposed.teams[teamId]);
    const after = rosterCount(proposed, teamId);
    const limit = rosterLimit(proposed.phase);
    if (filled.signed === 0) {
      toast = after >= limit
        ? `Roster already at ${after}/${limit}`
        : `No minimum deal fits. Roster stays ${after}/${limit}`;
    } else {
      const money = (filled.spent / 1e6).toFixed(1);
      const deals = filled.signed === 1 ? "deal" : "deals";
      toast = `Signed ${filled.signed} minimum ${deals} ($${money}M). Roster ${before} → ${after}/${limit}`;
    }
  } else {
    reconcileRoster(proposed, teamId, rng);
    proposed.rngState = rng.state;
    toast = autoFixComplianceToast(screenCap(proposed, teamId).space);
  }
  // The cap figure is the one the header and hub show (`screenCap`): in the
  // tag window that is the coming league year, not the closing one.
  return {
    mode,
    state: proposed,
    changes: rosterChanges(state, proposed, teamId),
    summary: `${rosterCount(proposed, teamId)}/${rosterLimit(proposed.phase)} active · ${formatMoney(screenCap(proposed, teamId).space)} cap space`,
    toast,
  };
}

function rosterChanges(state: GameState, proposed: GameState, teamId: number): string[] {
  const before = new Map(state.players.map((p) => [p.id, p]));
  const changes: string[] = [];
  for (const p of proposed.players) {
    const old = before.get(p.id);
    const was = old?.teamId === teamId;
    const is = p.teamId === teamId;
    const years = p.contract?.yearsRemaining ?? 0;
    if (was && !is) {
      changes.push(`Release ${playerName(p)} (${p.pos}) to waivers.`);
    } else if (is && !was) {
      changes.push(`Sign ${playerName(p)} (${p.pos}): ${years} yr, ${formatMoney(screenCapHit(proposed, p))} cap hit.`);
    } else if (is && old && JSON.stringify(old.contract) !== JSON.stringify(p.contract)) {
      changes.push(
        `Rewrite ${playerName(p)} (${p.pos}): ${formatMoney(screenCapHit(state, old))} → ${formatMoney(screenCapHit(proposed, p))} cap hit, ${years} yr left.`,
      );
    } else if (is && old && old.status !== p.status) {
      const slot = (s: typeof p.status) => (s === "ps" ? "practice squad" : s === "ir" ? "IR" : "active roster");
      changes.push(`Move ${playerName(p)} (${p.pos}) from ${slot(old.status)} to ${slot(p.status)}.`);
    }
  }
  return changes;
}

/**
 * Make `target` the planned franchise, in place. The store mutates its
 * state object, so a key the repair deleted (an emptied waiver wire, say)
 * has to be deleted here too, not just left behind.
 */
export function adoptPlannedState(target: GameState, planned: GameState): void {
  const fresh = JSON.parse(JSON.stringify(planned)) as GameState;
  const t = target as unknown as Record<string, unknown>;
  for (const key of Object.keys(t)) {
    if (!(key in fresh)) delete t[key];
  }
  Object.assign(target, fresh);
}
