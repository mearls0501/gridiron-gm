import { refreshUserDepthChart } from "../core/generate";
import { fillUserMinimum, reconcileRoster, trimExtraUserQbs } from "../core/offseason/contracts";
import { prepareUserCutdown } from "../core/offseason";
import { playerName } from "../core/ratings";
import { settleWaivers } from "../core/waivers";
import { preseasonWeeksLeft } from "../core/preseason";
import { Rng } from "../core/rng";
import { formatMoney, rosterCount } from "../core/select";
import { GameState, ROSTER_LIMIT, rosterLimit } from "../core/types";
import { screenCap, screenCapHit } from "./resignStep";
import { autoFixCompliance } from "./seasonStartGate";
import { previewSeasonStart } from "../store/startSeason";

/**
 * "fill": the roster page's Auto-fill (one-year minimums at short
 * positions, no cuts). "fix": the hub's Auto-fix (`reconcileRoster`).
 * "cutdown": Start the Season's cut to a legal 53 (`runUserCutdown`).
 *
 * Fill and fix stop at 53, not the camp's 90, and every surplus cut a plan
 * makes comes off an over-stocked position first (playtest 3 m5). Delegated
 * v2 cutdowns use the same ordering.
 */
export type RosterRepairMode = "fill" | "fix" | "cutdown";

export interface RosterRepairPlan {
  mode: RosterRepairMode;
  trimQbs?: boolean;
  /** The repaired franchise. Live state is untouched until it is adopted. */
  state: GameState;
  /** One line per player or contract move, for the review dialog. */
  changes: string[];
  /** Roster and cap after the repair. */
  summary: string;
  /** Toast shown once the plan is applied. Same copy the button used to show. */
  toast: string;
  /** The repaired book is legal: roster in range, cap not negative, the draft class fits. */
  compliant: boolean;
  /**
   * Cap space before and after. `capBefore` is the meter the header shows
   * (`screenCap`; in camp, the top-51 count). For "fill" and "fix",
   * `capAfter` is on that meter too. For "cutdown" it is the room the
   * season starts with (`seasonStart.space`), not the camp meter.
   */
  capBefore: number;
  capAfter: number;
  /**
   * "cutdown" only: the plan applied and camp closed, read by the same
   * code Start the Season runs (`previewSeasonStart`). Every contract
   * counted, the cuts' dead money and the practice squad included.
   */
  seasonStart?: {
    /** Cap space at the preseason door. */
    space: number;
    /** Active roster at the preseason door. */
    roster: number;
    /** Why the season would not start, or null. */
    block: string | null;
  };
}

/**
 * Run the real repair on a private copy so the user can review it first.
 * Declining changes nothing, the live RNG included, and asking twice gives
 * the same proposal.
 */
export function planRosterRepair(state: GameState, mode: RosterRepairMode, options?: { trimQbs?: boolean; restructure?: boolean }): RosterRepairPlan {
  const proposed = JSON.parse(JSON.stringify(state)) as GameState;
  const teamId = state.userTeamId;
  const before = rosterCount(proposed, teamId);
  // Match the unattended close before choosing replacements. Leave the
  // releases made below for the joint league cutdown window.
  const closing = mode === "cutdown" && proposed.phase === "offseason-final" &&
    proposed.economyVersion === 2 && preseasonWeeksLeft(proposed) === 0;
  if (closing) settleWaivers(proposed);
  const previousClaims = new Set(proposed.waivers);
  const rng = new Rng(proposed.rngState);
  let toast: string;
  let compliant: boolean;
  let seasonStart: RosterRepairPlan["seasonStart"];
  const limit = mode === "cutdown" ? ROSTER_LIMIT : rosterLimit(proposed.phase);
  // Fill and fix aim at the season's 53 (or keep a camp already past it),
  // never the camp ceiling of 90 (playtest 3 m5).
  const target = Math.min(limit, Math.max(ROSTER_LIMIT, before));
  if (mode === "fill") {
    const filled = fillUserMinimum(proposed, teamId, rng);
    proposed.rngState = rng.state;
    refreshUserDepthChart(proposed, proposed.teams[teamId]);
    const after = rosterCount(proposed, teamId);
    if (filled.signed === 0) {
      toast = after >= target
        ? `Roster already at ${after}/${limit}`
        : `No minimum deal fits. Roster stays ${after}/${limit}`;
    } else {
      const money = (filled.spent / 1e6).toFixed(1);
      const deals = filled.signed === 1 ? "deal" : "deals";
      toast = `Signed ${filled.signed} minimum ${deals} ($${money}M). Roster ${before} → ${after}/${limit}`;
    }
    compliant = autoFixCompliance(proposed, teamId).compliant;
  } else if (mode === "cutdown") {
    if (options?.trimQbs) trimExtraUserQbs(proposed);
    prepareUserCutdown(proposed, rng, options?.restructure === true);
    if (closing) for (const claim of proposed.waivers ?? []) {
      if (!previousClaims.has(claim) && claim.originalTeamId === teamId) claim.reviewedCutdown = true;
    }
    proposed.rngState = rng.state;
    const after = rosterCount(proposed, teamId);
    const door = previewSeasonStart(proposed);
    seasonStart = { space: door.cap.space, roster: door.roster, block: door.forcedMove ? null : door.block };
    compliant = after === ROSTER_LIMIT && seasonStart.block === null;
    toast = compliant
      ? `Cutdown applied. Roster ${before} → ${after}/${ROSTER_LIMIT}`
      : `Cuts applied. Roster ${before} → ${after}/${ROSTER_LIMIT}; the season cannot start yet. ${seasonStart.block ?? ""}`.trim();
  } else {
    reconcileRoster(proposed, teamId, rng, target, false, false, true);
    proposed.rngState = rng.state;
    const read = autoFixCompliance(proposed, teamId);
    toast = read.line;
    compliant = read.compliant;
  }
  // The cap figure is the one the header and hub show (`screenCap`): in the
  // tag window that is the coming league year, not the closing one.
  const capBefore = screenCap(state, teamId).space;
  const capAfter = seasonStart ? seasonStart.space : screenCap(proposed, teamId).space;
  return {
    mode,
    ...(options?.trimQbs ? { trimQbs: true } : {}),
    state: proposed,
    changes: rosterChanges(state, proposed, teamId),
    summary: `${rosterCount(proposed, teamId)}/${limit} active · ${formatMoney(capAfter)} cap space`,
    toast,
    compliant,
    capBefore,
    capAfter,
    ...(seasonStart ? { seasonStart } : {}),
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
        `Restructure ${playerName(p)} (${p.pos}): ${formatMoney(screenCapHit(state, old))} → ${formatMoney(screenCapHit(proposed, p))} cap hit, ${years} yr left.`,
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
