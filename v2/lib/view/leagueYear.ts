import { LEDGER_PHASES } from "../core/ledger";
import { LOG_PHASE_OFFSEASON_BUILD, REGULAR_SEASON_WEEKS, type GameState, type LogEntry, type Phase } from "../core/types";

/**
 * Which year a screen shows. One rule, used by every screen that names a
 * season or a league year (playtest 3, m11).
 *
 * `state.season` (N below) is the stored year. It names the games, stat
 * lines, standings, awards and archive rows of season N, and it rolls to N + 1
 * only when camp closes (`finalizeOffseason`). The offseason in between
 * belongs to two years, so the phase decides:
 *
 *   phase                             shown   why
 *   preseason, regular, playoffs      N       the season being played
 *   offseason-recap (Season Review)   N       the season just played, reviewed
 *   offseason-tag                     N + 1   the tag-window cap meter is the
 *   offseason-fa                      N + 1     coming year; contracts roll when
 *   offseason-draft                   N + 1     free agency opens; the draft is
 *   offseason-final (cutdown)         N + 1     the "N + 1 Draft"; the ledger
 *                                               files these rows under N + 1
 *
 * So the club header, the Finances cap, every contract schedule, the draft
 * label and the decision ledger's season all read `leagueYear`. They name the
 * same year in every phase. Results are different: games, stats, standings,
 * Team Leaders, the postseason and the archive keep the season they were
 * played in (`state.season` or the row's own season) and label it as a
 * season ("2028 season", "2028 postseason"), never as the current year. That
 * way "2029 Roster Cutdown" can sit above "2028 season" Team Leaders without
 * the two disagreeing.
 *
 * `campaignOf` (lib/core/ledger.ts) is the same rule for ledger rows, and
 * `capLeagueYear` (contractProposal.ts) is this function under its older
 * name. `leagueYear.test.ts` keeps all three in step.
 */
export function leagueYear(state: Pick<GameState, "season" | "phase">): number {
  return BUILDS_NEXT_YEAR.has(state.phase) ? state.season + 1 : state.season;
}

/** Offseason steps that build the coming season (tag window through cutdown). */
const BUILDS_NEXT_YEAR: ReadonlySet<Phase> = new Set<Phase>([
  "offseason-tag", "offseason-fa", "offseason-draft", "offseason-final",
]);

/** Phase names as the club header shows them. */
export const PHASE_LABEL: Record<string, string> = {
  preseason: "Preseason",
  regular: "Regular Season",
  playoffs: "Playoffs",
  "offseason-recap": "Season Review",
  "offseason-tag": "Franchise Tag",
  "offseason-fa": "Free Agency",
  "offseason-draft": "Draft",
  "offseason-final": "Roster Cutdown",
};

/**
 * "2029 Roster Cutdown": the year (`leagueYear`) and the phase. Takes the
 * stored season and phase so save summaries and backups, which carry only
 * those two fields, read the same as the header.
 */
export function phaseHeading(season: number, phase: string, sep = " "): string {
  const label = PHASE_LABEL[phase] ?? phase;
  const year = BUILDS_NEXT_YEAR.has(phase as Phase) ? season + 1 : season;
  return `${year}${sep}${label}`;
}

/**
 * Standings caption for the current table. In season it counts weeks; once
 * the regular season is over (playoffs, offseason) the table is final; before
 * a game is played it says so.
 */
export function standingsCaption(state: Pick<GameState, "season" | "phase" | "week">): string {
  if (state.phase === "regular") return `${state.season} season · through week ${state.week}`;
  if (state.phase === "preseason") return `${state.season} season · no games yet`;
  return `${state.season} season · final`;
}

/**
 * When a trade offer on the table was made. Offers store the season and week
 * only. In-season calls end at the deadline, so a live offer with a week past
 * the regular season was made in this offseason; it reads "Offseason" rather
 * than the closing season's number, which would disagree with the header.
 */
export function tradeOfferWhen(season: number, week: number): string {
  if (week === 0) return `${season} Preseason`;
  if (week <= REGULAR_SEASON_WEEKS) return `${season} · Week ${week}`;
  return "Offseason";
}

/**
 * A news-feed row's date. Results keep the season they were played in, and a
 * row written in season reads "2028 W5". A row written in the offseason reads
 * as the header did when it was written: "2028 Season Review", then from the
 * franchise tag on "2029 Free Agency", "2029 Draft", "2029 Roster Cutdown"
 * (`phaseHeading`, the `leagueYear` rule). It used to read "2028 W22" all
 * offseason. An older save's row from the tag window through cutdown, whose
 * step is not known (migration 5 to 6), reads "2029 Offseason".
 */
export function newsWhen(e: Pick<LogEntry, "season" | "week" | "kind" | "ph">): string {
  if (e.kind !== "result" && typeof e.ph === "number") {
    if (e.ph === LOG_PHASE_OFFSEASON_BUILD) return `${e.season + 1} Offseason`;
    const phase = LEDGER_PHASES[e.ph];
    if (phase && phase.startsWith("offseason")) return phaseHeading(e.season, phase);
  }
  return `${e.season} W${e.week}`;
}
