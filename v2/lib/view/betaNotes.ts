/**
 * Closed-beta copy: what's new, known issues, how to report a problem, and
 * the privacy note. One module so each release is a single edit here; the
 * /beta and /privacy pages, Settings, the new-game screen and the hub banner
 * all read from it.
 *
 * Player-facing language only: no PR numbers, no file names.
 */

export const REPO_URL = "https://github.com/mearls0501/gridiron-gm";
/** Opens the beta bug-report form (`.github/ISSUE_TEMPLATE/bug_report.yml`). */
export const BUG_REPORT_URL = `${REPO_URL}/issues/new?template=bug_report.yml`;
/** Opens the general-feedback form (`.github/ISSUE_TEMPLATE/feedback.yml`). */
export const FEEDBACK_URL = `${REPO_URL}/issues/new?template=feedback.yml`;

export const BETA_PAGE = "/beta";
export const PRIVACY_PAGE = "/privacy";

/** localStorage key for the hub's one-time beta banner. */
export const BETA_BANNER_KEY = "gridiron-gm:beta-banner-dismissed";

/** The approved privacy note, verbatim. */
export const PRIVACY_NOTE =
  "Your game lives in this browser. Nothing is sent anywhere: no accounts, no analytics, no cookies. " +
  "Export a backup from Settings to move or keep your save.";

/** The one-line form for the new-game screen (links to /privacy for the rest). */
export const PRIVACY_LINE =
  "Your game lives in this browser. Nothing is sent anywhere: no accounts, no analytics, no cookies.";

/** The longer /privacy page, as short plain paragraphs. */
export const PRIVACY_DETAILS: string[] = [
  "Your franchises are saved in this browser's own storage on this device. There is no account and no server copy. Clearing this site's data, or using a private window, removes them.",
  "The game makes no network requests while you play. There are no analytics, no trackers and no cookies. The only other thing it stores is a note that you closed the beta welcome banner.",
  "Export Save in Settings downloads a backup file. Keep it somewhere safe, or import it on another device or browser.",
  "Download Bug Report in Settings saves one file to your device: your save, the game version, your browser and screen size, and the last errors the game logged. Nothing is sent until you choose to attach that file somewhere.",
  "Bug reports and feedback go to GitHub issues, which need a free GitHub account. Issues on this project are public, so anyone can read what you write there and download anything you attach.",
  "The pages are served by Vercel. Like any web host, it keeps ordinary request logs. The game itself sends nothing.",
];

export interface BetaItem {
  title: string;
  detail: string;
}

/** What landed since the last beta build, newest ideas first. */
export const WHATS_NEW: BetaItem[] = [
  {
    title: "Decision inbox",
    detail: "One list on the Hub of everything that needs you this week: contracts, requests, holdouts, roster limits and warnings.",
  },
  {
    title: "Review before you commit",
    detail: "Contract offers, coach hires, trades and the preseason cutdown open a review showing the cap effect and every move before you confirm.",
  },
  {
    title: "No more silent roster changes",
    detail: "The game no longer signs or cuts players for you behind a bare Confirm. Camp fill, Auto-fix and Start the Season list each move first.",
  },
  {
    title: "Postseason card",
    detail: "Your playoff result, or your bye, sits on the Hub with a link to the box score.",
  },
  {
    title: "Development report",
    detail: "Each Season Review shows the evidence behind your moves: rating change, playing time, availability and what each player cost you.",
  },
  {
    title: "Decision ledger",
    detail: "History keeps a log of every move you made and every move the game made for you, filterable by season and player.",
  },
  {
    title: "Job-security warnings",
    detail: "The owner's win bar shows in preseason, mid-season and in the inbox, and Season Review warns you before you're fired.",
  },
  {
    title: "Rookie-bill warnings",
    detail: "The game warns you when your draft class will put you over the cap, before you sign or sim the draft.",
  },
  {
    title: "Clearer free agency",
    detail: "When a free agent signs elsewhere you see why: more money, a contender's pull or more guaranteed up front.",
  },
  {
    title: "Smarter warnings",
    detail: "A thin quarterback room is flagged in trades and the inbox. Weekly player requests are listed. An injury demotion no longer counts as losing a role.",
  },
  {
    title: "Sim stops you choose",
    detail: "Settings can stop the sim when your starting quarterback is out long-term or when a starter begins a holdout.",
  },
  {
    title: "Better draft consensus",
    detail: "The consensus board now matches how CPU clubs really value prospects.",
  },
  {
    title: "Crash screen and bug report",
    detail: "If a screen breaks you get a way out: export your save, download a bug report or open another franchise. Settings shows the game version.",
  },
  {
    title: "Save backups and compatibility",
    detail: "Saves from earlier beta builds load and keep playing. Export a backup from Settings or Saves, and import it from Saves or the new-game screen. Storage errors now say what went wrong.",
  },
  {
    title: "Roster housekeeping",
    detail: "Preseason waiver claims, injured-reserve returns, kicker and punter handling, and a roster-repair preview.",
  },
];

export interface KnownIssue {
  text: string;
  /** "fixing": a fix is in progress. "known": logged, not yet scheduled. */
  status: "fixing" | "known";
}

export const KNOWN_ISSUES: KnownIssue[] = [
  // Being worked on.
  {
    status: "fixing",
    text: "On phones, wide tables (Roster, Finances, Free Agency, the draft board, Standings) hide columns and buttons off the right edge with no scroll hint. Swipe the table sideways.",
  },
  {
    status: "fixing",
    text: "On phones, depth-chart arrows and some review-dialog Confirm buttons can sit off-screen.",
  },
  {
    status: "fixing",
    text: "Review dialogs describe the result in the past tense before you confirm. Nothing has happened until you press Confirm.",
  },
  {
    status: "fixing",
    text: "Moving between phases can be awkward. This Week and Season Review have no Continue outside the regular season, and last season's playoff card stays on the Hub all offseason. Use the Hub to advance.",
  },
  {
    status: "fixing",
    text: "Long careers get slower to simulate and saves keep growing.",
  },
  {
    status: "fixing",
    text: "Save safety: an error halfway through an action can save a half-finished change, two tabs on the same save overwrite each other, and some browsers (Safari especially) can clear site storage. Play in one tab and export a backup often.",
  },
  {
    status: "fixing",
    text: "Display bugs: time of possession can read 27:60, a retired player's page can look like a free agent's, and the restructure dialog's cash and bonus figures may be wrong.",
  },
  {
    status: "fixing",
    text: "Some generated player names match real NFL players.",
  },
  // Known, not yet scheduled.
  {
    status: "known",
    text: "CPU clubs can briefly be over the salary cap during camp. Trades with them may be refused until they get back under.",
  },
  {
    status: "known",
    text: "During free agency, Auto-fix can say your roster is in compliance while you are still short of players or heading over the cap.",
  },
  {
    status: "known",
    text: "Signing a player can re-sort your depth chart and drop an injured starter down it. Check the depth chart after signings.",
  },
  {
    status: "known",
    text: "CPU clubs can win free agents with bids below the 92%-of-asking floor you face.",
  },
  {
    status: "known",
    text: "A cheaper extension for a tagged player can be blocked while you are over the cap, even though it would save money.",
  },
  {
    status: "known",
    text: "Small mismatches: a free-agent departure can be logged as a trade, the bids table's Guarantee column shows only the signing bonus, a coach's contract length can differ between the hire review and the Staff page, and two players can share a jersey number.",
  },
  {
    status: "known",
    text: "The franchise tag applies with no review step, and the rookie-bill estimate leaves out compensatory picks.",
  },
  {
    status: "known",
    text: "No tutorial or glossary yet. Terms like cap hold, practice squad and franchise tag are not explained in the game.",
  },
];

/** Steps on /beta; Settings repeats the GitHub link under Report a Problem. */
export const HOW_TO_REPORT: string[] = [
  "Open Settings and find Report a Problem. Say what happened in the box (optional), then press Download Bug Report. It saves one file with your save, the game version and recent errors.",
  "Open a bug report on GitHub and attach that file. You need a free GitHub account. Reports there are public, so leave out anything private.",
  "Include the steps that led to it, what you expected, your device and browser, and the game version from Settings.",
  "No GitHub account? Send the file to whoever invited you to the beta.",
];
