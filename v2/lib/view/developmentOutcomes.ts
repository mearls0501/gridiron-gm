import { gmClub } from "./ledger";
import { DevelopmentReview, DevelopmentReviewRow, GameState, Player } from "../core/types";
import { eligibleFocus } from "../core/staff";
import { outcomeReports } from "../core/developmentOutcomes";
import { presentedOvr } from "../core/ratings";
import { computeRecords, formatMoney, recordString } from "../core/select";
import { expiringPlayers } from "../core/offseason/contracts";
import { acquisitionText } from "./ledger";
import { fmtSigned } from "./format";

/**
 * Season evidence for the user's decisions. Pure: reads recorded observations
 * only. Ratings are never reconstructed from production, and a season with no
 * recorded snapshot says so.
 */

export type OutcomeStatus = "recorded" | "pending" | "unavailable";

export interface OutcomeRowView {
  playerId: number;
  /** Null when the player record is no longer on the save. */
  player: Player | null;
  focus: boolean;
  origin: string;
  ovr: string;
  regular: string;
  postseason: string;
  availability: string;
  close: string;
  commitment: string;
}

export interface RetainedRowView {
  player: Player;
  regular: string;
  postseason: string;
}

export interface DevelopmentOutcomesView {
  season: number;
  years: number[];
  status: OutcomeStatus;
  title: string | null;
  hint: string | null;
  budget: string | null;
  record: string | null;
  rows: OutcomeRowView[];
  /** Usage still on the save when no rating snapshot exists. */
  retained: RetainedRowView[];
  retention: string;
}

const signed = (n: number) => fmtSigned(n);

function rowView(state: GameState, season: number, r: DevelopmentReviewRow, p: Player | undefined): OutcomeRowView {
  const regular = r.regular
    ? `Regular season: ${r.regular.games} GP · ${r.regular.starts} GS · ${r.regular.snaps} snaps`
    : "No regular-season usage recorded";
  const postseason = r.postseason
    ? `Postseason: ${r.postseason.games} GP · ${r.postseason.starts} GS · ${r.postseason.snaps} snaps`
    : "No postseason usage recorded";
  const availability = r.availability
    ? `Across ${r.availability.observedGames} observed kickoffs: injured ${r.availability.injuryGames} · on IR ${r.availability.irGames} · holdout ${r.availability.holdoutGames} (counts may overlap)`
    : "Kickoff absence counts unavailable for this observation";
  const commitment = `${formatMoney(r.capHit)} cap · ${r.contractYears} ${r.contractYears === 1 ? "year" : "years"} remaining at close`;
  if (!p) {
    return {
      playerId: r.playerId, player: null, focus: r.focus,
      origin: `Player #${r.playerId} · identity no longer retained`,
      ovr: "Rating presentation unavailable without position context",
      regular, postseason, availability, close: "", commitment,
    };
  }
  const before = presentedOvr(p.pos, r.before);
  const after = presentedOvr(p.pos, r.after);
  return {
    playerId: r.playerId, player: p, focus: r.focus,
    origin: p.draftedRound !== null
      ? `Drafted R${p.draftedRound}${p.draftedPick ? ` · #${p.draftedPick}` : ""}`
      : acquisitionText(state, p.id) ?? "Draft origin unrecorded",
    ovr: `${before} → ${after} (${signed(after - before)})`,
    regular, postseason, availability,
    close: `${r.injuryWeeks ? `${r.injuryWeeks} injury weeks remaining at season close` : "Healthy at season close"}${p.retiredSeason === season ? " · Retired after progression" : ""}`,
    commitment,
  };
}

function sortRows(rows: DevelopmentReviewRow[]): DevelopmentReviewRow[] {
  return [...rows].sort((a, b) =>
    Number(b.focus) - Number(a.focus)
    || Math.abs(b.after - b.before) - Math.abs(a.after - a.before)
    || a.playerId - b.playerId);
}

function retainedRows(state: GameState, season: number, user: number): RetainedRowView[] {
  const focus = eligibleFocus(state, state.teams[user]);
  return state.players
    .filter((p) => p.stats.some((l) => l.season === season && l.teamId === user))
    .sort((a, b) => Number(focus.includes(b.id)) - Number(focus.includes(a.id)) || a.id - b.id)
    .map((p) => {
      const l = p.stats.find((l) => l.season === season && l.teamId === user)!;
      const post = p.postseasonUsage?.find((u) => u.season === season && u.teamId === user);
      return {
        player: p,
        regular: `${l.games} GP · ${l.gamesStarted} GS · ${l.snaps} snaps`,
        postseason: post ? `${post.snaps} postseason snaps` : "No postseason usage recorded",
      };
    });
}

export function presentDevelopmentOutcomes(
  state: GameState, season: number, pending: boolean, selected: number | null = null,
): DevelopmentOutcomesView {
  const reports = outcomeReports(state);
  const years = [...new Set([season, ...reports.map((r) => r.season), ...state.history.map((h) => h.season)])]
    .filter((y) => y <= season)
    .sort((a, b) => b - a);
  const shown = selected !== null && years.includes(selected) ? selected : season;
  const club = gmClub(state, shown);
  const report: DevelopmentReview | undefined = club == null ? undefined : outcomeReports(state, club).find((r) => r.season === shown);
  const status: OutcomeStatus = report ? "recorded" : pending && shown === season ? "pending" : "unavailable";
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const rec = club == null ? undefined : computeRecords(state, shown).get(club);
  const games = rec ? rec.w + rec.l + rec.t : 0;
  return {
    season: shown,
    years,
    status,
    title: status === "pending"
      ? "Ability development is pending"
      : status === "unavailable" ? "Rating history unavailable for this season" : null,
    hint: status === "pending"
      ? "Continue from Season Review to record before/after ratings when annual progression runs. Production below is already final."
      : status === "unavailable"
        ? "No recorded rating snapshot is available for this team and season. Ratings are not reconstructed from production."
        : null,
    budget: report?.budget
      ? `Recorded budget: development ${report.budget.development} · scouting ${report.budget.scouting} · medical ${report.budget.training} · scheme ${report.budget.scheme}`
      : null,
    record: rec && games > 0
      ? `${state.teams[rec.teamId].abbr} · Regular season: ${recordString(rec)} · ${(rec.pf / games).toFixed(1)} points scored/game · ${(rec.pa / games).toFixed(1)} allowed/game · ${signed(rec.pf - rec.pa)} differential.`
      : null,
    rows: report ? sortRows(report.players).map((r) => rowView(state, shown, r, byId.get(r.playerId))) : [],
    retained: report || club == null ? [] : retainedRows(state, shown, club),
    retention: `${state.season} retention desk: ${expiringPlayers(state, state.userTeamId).length} contracts expire when free agency opens.`,
  };
}
