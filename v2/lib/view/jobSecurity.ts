import {
  OWNER_MIN_SEASONS, OWNER_WIN_TARGET, OwnerJobView, gmHiredSeasonOf, isPendingForcedMove,
  effectivePatience, ownerJobView, ownerJudgment, tenureRows,
} from "../core/owner";
import { securityLabel } from "./labels";
import { teamOutlook } from "../core/frontOffice";
import { GAMES_PER_TEAM, GameState } from "../core/types";
import { archivedPriorWins, ownerCardPace, ownerCardVerdict, paceLabel } from "./ownerPace";

/**
 * Job security for the decision inbox and the Season Review continue.
 *
 * Playtest 2026-12-06 (M3): the owner's bar went from 4.6 (one-and-done,
 * first season) to 8.1 (two-season rule) between seasons, the 2027 club
 * paced under it all year, and the first word of it was the firing.
 *
 * Every number here is the owner model's own: `ownerJobView` /
 * `ownerJudgment` for the bar and the verdict, `ownerCardPace` /
 * `ownerCardVerdict` for the in-season pace the Staff card already prints.
 * Nothing is re-weighted. Pure, no RNG.
 */

export type JobSecurityLevel = "fire" | "early" | "hot" | "bar";

export interface JobSecurityRead {
  level: JobSecurityLevel;
  label: string;
  detail: string;
  urgent: boolean;
}

const one = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The live season has been archived (Continue from Season Review ran). */
function archived(state: GameState): boolean {
  return state.history.some((h) => h.season === state.season);
}

/**
 * Bar that will judge the season being played (or about to be), with
 * the archived tenure before it. The bar does not depend on that
 * season's wins, so a zero stands in for them.
 */
export function comingBar(state: GameState, teamId: number): {
  bar: number; seasons: number; prior: number | null; rebuildSeason: boolean;
} | null {
  const team = state.teams[teamId];
  if (!team?.owner) return null;
  const rows = tenureRows(state, teamId, gmHiredSeasonOf(state, teamId))
    .filter((r) => r.season < state.season);
  const expected = team.seasonExpectedWins ?? OWNER_WIN_TARGET[teamOutlook(state, teamId).posture];
  const judged = ownerJudgment(
    effectivePatience(state, teamId, team.owner.patience),
    [...rows.map((r) => r.wins), 0],
    [...rows.map((r) => r.expectedWins), expected],
    true,
  );
  return {
    bar: judged.bar,
    seasons: judged.seasons,
    prior: rows.length ? rows[rows.length - 1].wins : null,
    rebuildSeason: judged.seasons < OWNER_MIN_SEASONS && expected === OWNER_WIN_TARGET.rebuild,
  };
}

/**
 * Fewest whole wins this season that keep the chair under `ownerJudgment`:
 * clear the bar on the weighted count, or a winning season, or three more
 * wins than last year. Null when the rule cannot fire this season.
 */
export function winsToKeepChair(c: { bar: number; seasons: number; prior: number | null; rebuildSeason: boolean }): number | null {
  if (c.rebuildSeason) return null;
  const winning = Math.floor(GAMES_PER_TEAM / 2) + 1;
  const options = [winning];
  if (c.seasons < OWNER_MIN_SEASONS || c.prior == null) {
    options.push(Math.floor(c.bar) + 1);
  } else {
    // 0.6 x + 0.4 prior > bar.
    const x = (c.bar - 0.4 * c.prior) / 0.6;
    options.push(Math.max(0, Math.floor(x) + 1));
    options.push(Math.max(0, Math.ceil(c.prior + 3)));
  }
  return Math.min(...options);
}

function ruleLine(job: OwnerJobView, seasons: number): string {
  return seasons >= OWNER_MIN_SEASONS
    ? `${job.owner.name} counts your last two seasons, weighted 60/40`
    : `${job.owner.name} counts this season alone`;
}

function keepLine(need: number | null): string {
  if (need == null) return "";
  return ` ${need} win${need === 1 ? "" : "s"} keeps the chair.`;
}

/**
 * The read for the user's club, or null when the chair is not at risk
 * (or firing is off, or the move has already happened).
 */
export function jobSecurityRead(state: GameState): JobSecurityRead | null {
  const uid = state.userTeamId;
  if (isPendingForcedMove(state)) return null;
  const job = ownerJobView(state, uid);
  if (!job || !job.firingEnabled) return null;
  const owner = job.owner.name;

  // Playoffs and Season Review: the year's wins are final, the judgment is
  // the one Continue from Season Review applies.
  if ((state.phase === "playoffs" || state.phase === "offseason-recap") && !archived(state)) {
    if (!job.wouldFire) return null;
    return {
      level: "fire",
      label: "Job Security: the owner will fire you at Season Review",
      detail: `${ruleLine(job, job.seasonsWithGm)}: ${one(Math.round(job.weightedWins * 10) / 10)} wins against a bar of ${job.bar.toFixed(1)}. Continue from Season Review ends your time with this club; you then take an open chair or retire the save.`,
      urgent: true,
    };
  }

  if (state.phase === "regular" && !archived(state)) {
    const pace = ownerCardPace(state, uid, job);
    if (pace.pace != null) {
      const verdict = ownerCardVerdict(state, uid, job);
      const c = comingBar(state, uid);
      const need = c ? winsToKeepChair(c) : null;
      const prior = archivedPriorWins(state, uid);
      const keep = pace.pace > GAMES_PER_TEAM / 2 || (prior != null && pace.pace - prior >= 3);
      const counted = `${paceLabel(pace.pace)} wins; counted ${pace.weightedWins.toFixed(1)} against a bar of ${job.bar.toFixed(1)}`;
      if (verdict.wouldFire === "yes") {
        return {
          level: "fire",
          label: "Job Security: the owner would fire you at this pace",
          detail: `${ruleLine(job, job.seasonsWithGm)}. You are ${counted}.${keepLine(need)}`,
          urgent: true,
        };
      }
      if (verdict.wouldFire === "early") {
        return {
          level: "early",
          // Early can refer to wins banked so far even when the projection is healthy.
          label: pace.margin < 0 ? "Job Security: pacing under the owner's bar" : "Job Security: early season outlook",
          detail: `You are ${paceLabel(pace.pace)} wins. ${owner} will assess your pace after six games.${keepLine(need)}`,
          urgent: false,
        };
      }
      if (!keep && pace.margin <= 1) {
        return {
          level: "hot",
          label: `Job Security: ${securityLabel.hot}`,
          detail: `${ruleLine(job, job.seasonsWithGm)}. You are ${counted} — within a win of the fire line.${keepLine(need)}`,
          urgent: false,
        };
      }
      return null;
    }
  }

  // Before this season has a result: the bar that will judge it.
  if (state.phase === "preseason" || (state.phase === "regular" && !archived(state))) {
    const c = comingBar(state, uid);
    if (!c) return null;
    const need = winsToKeepChair(c);
    if (need == null) return null;
    const changed = Math.abs(c.bar - job.bar) >= 0.05;
    // Repeating last season would be a fire: weighted = prior, no gain, not winning.
    const repeatFires = c.prior != null && c.prior <= c.bar && c.prior <= GAMES_PER_TEAM / 2;
    if (!changed && !repeatFires) return null;
    const rule = c.seasons >= OWNER_MIN_SEASONS
      ? "the last two seasons, weighted 60/40"
      : "this season alone";
    const head = changed
      ? `${owner}'s bar moves from ${job.bar.toFixed(1)} to ${c.bar.toFixed(1)} wins this season: he counts ${rule}.`
      : `${owner}'s bar is ${c.bar.toFixed(1)} wins this season: he counts ${rule}.`;
    const repeat = repeatFires && c.prior != null ? ` Last season's ${one(c.prior)} wins would not clear it.` : "";
    return {
      level: "bar",
      label: changed ? `Job Security: the owner's bar ${c.bar > job.bar ? "rises" : "falls"} to ${c.bar.toFixed(1)} wins` : "Job Security: last season would not clear the owner's bar",
      detail: `${head}${repeat}${keepLine(need)}`,
      urgent: false,
    };
  }
  return null;
}

/**
 * One line beside the Season Review continue when that step fires you.
 * Null otherwise.
 */
export function seasonReviewFiringWarning(state: GameState): string | null {
  if (state.phase !== "offseason-recap") return null;
  const read = jobSecurityRead(state);
  if (!read || read.level !== "fire") return null;
  const job = ownerJobView(state, state.userTeamId)!;
  return `Continuing fires you. ${ruleLine(job, job.seasonsWithGm)}: ${one(Math.round(job.weightedWins * 10) / 10)} wins against a bar of ${job.bar.toFixed(1)}. Then you take an open chair or retire the save.`;
}
