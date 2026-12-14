import { projectedRoomAfterRookies } from "../core/offseason/contracts";
import { formatMoney, rosterCount, type RosterIssue } from "../core/select";
import { ROSTER_LIMIT, rosterLimit, type GameState, type Phase } from "../core/types";
import { screenCap } from "./resignStep";

/** Where the over-cap block sends him. The hub links /finances next to it. */
export const CAP_BLOCK_LEVERS = "Release or restructure on /finances.";

/**
 * Hub advance block. Preseason already refuses an illegal book. Cutdown
 * (`offseason-final`) does the same, so Start the Season cannot release or
 * rewrite the user's deals to get under the cap. The over-cap line names
 * the exact overage and points at /finances. Any other block keeps the roster sentence.
 */
export function hubAdvanceBlock(phase: Phase, issues: readonly RosterIssue[]): string | null {
  const blocking = issues.filter((i) => i.kind !== "underLimit" || phase === "preseason");
  const capGate = phase === "preseason" || phase === "offseason-final";
  if (!(capGate && blocking.length > 0)) return null;
  const over = blocking.find((i) => i.kind === "overCap");
  if (over) return `${over.message}. ${CAP_BLOCK_LEVERS}`;
  return "Fix your roster before the season starts.";
}

export interface ComplianceRead {
  /** 53+ active (up to the phase ceiling), cap not negative, and the draft class fits. */
  compliant: boolean;
  /** Toast and review-dialog line. Names every gap still open. */
  line: string;
}

/**
 * Auto-fix outcome, read from the repaired book. A book that is still over,
 * still short of 53, or whose draft class will put it over at cutdown is not
 * "back in compliance" (playtest 2, 2026-12-08, minor 1: 45/53 and heading
 * $9.7M over was reported as compliant).
 */
export function autoFixCompliance(state: GameState, teamId = state.userTeamId): ComplianceRead {
  const gaps: string[] = [];
  const space = screenCap(state, teamId).space;
  if (space < 0) {
    gaps.push(`Still over the salary cap by ${formatMoney(-space)}. Cut or restructure on /finances.`);
  }
  const count = rosterCount(state, teamId);
  const limit = rosterLimit(state.phase);
  if (count < ROSTER_LIMIT) {
    const short = ROSTER_LIMIT - count;
    gaps.push(`Roster still ${count}/${limit}: ${short} short of ${ROSTER_LIMIT}; no move that fits was found.`);
  } else if (count > limit) {
    gaps.push(`Roster still ${count}/${limit}: ${count - limit} over the limit.`);
  }
  if (space >= 0 && teamId === state.userTeamId) {
    const rookies = projectedRoomAfterRookies(state, teamId);
    if (rookies.bill > 0 && rookies.roomAfter < 0) {
      const picks = `${rookies.picks} pick${rookies.picks === 1 ? "" : "s"}`;
      gaps.push(
        `Your draft class (${picks}, about ${formatMoney(rookies.bill)}) will put you ${formatMoney(-rookies.roomAfter)} over the cap at cutdown.`,
      );
    }
  }
  if (gaps.length === 0) return { compliant: true, line: "Roster and cap brought back into compliance" };
  return { compliant: false, line: gaps.join(" ") };
}

/** Auto-fix toast. A book that is still over, or still short, is not "back in compliance". */
export function autoFixComplianceToast(state: GameState, teamId = state.userTeamId): string {
  return autoFixCompliance(state, teamId).line;
}
