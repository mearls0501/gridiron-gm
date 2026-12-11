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
    detail: "Contract offers, coach hires, trades and the preseason cutdown open a review showing the cap effect and every move, written as what Confirm will do.",
  },
  {
    title: "No more silent roster changes",
    detail: "The game no longer signs or cuts players for you behind a bare Confirm. Camp fill, Auto-fix and Start the Season list each move first, and Start the Season is one step. Auto-fix only says you are compliant when you are.",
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
    title: "Playtest fixes",
    detail: "Signing a player no longer drops an injured starter down the depth chart. A tagged player's extension is judged on the net cap change. Free-agent departures are logged as leaving, not trades. A healthy player left on injured reserve is flagged in every phase. The bids table shows the real guarantee, coach terms match everywhere, and playoff rounds use full names.",
  },
  {
    title: "Phone-friendly screens",
    detail: "Wide tables keep the key columns and buttons in view on phones, with a clear hint when there is more to scroll. Every phase page has the same Continue button, the draft shows clearly when you are on the clock, and review dialogs keep Confirm on screen.",
  },
  {
    title: "Safer saves",
    detail: "The game finishes saving before you leave the page, keeps a previous save you can restore from Settings or the crash screen, asks your browser to keep its storage, and lets only one tab play a franchise at a time.",
  },
  {
    title: "Original league",
    detail: "Every club and league term is now the game's own: the Frontier and Heritage Conferences, the Championship and All-Star honours.",
  },
  {
    title: "Display fixes",
    detail: "Time of possession, retired players' pages, restructure figures, jersey numbers and empty coaching chairs all show correctly.",
  },
  {
    title: "Glossary and first-season guide",
    detail: "Tap any dotted term (cap hold, practice squad, franchise tag and more) for a plain definition, or browse them all in the Glossary. A short checklist walks you through your first season.",
  },
  {
    title: "Faster long careers",
    detail: "Seasons simulate several times faster deep into a career, the Saves list opens instantly, and Continue to Free Agency shows its progress instead of freezing.",
  },
  {
    title: "Franchise tag review",
    detail: "Tagging a player now opens the same review as every other contract move: the tender, its cap charge, your room before and after, and what happens to the player.",
  },
  {
    title: "Draft consensus that reads the market",
    detail: "Consensus now discounts a quarterback when few clubs drafting would start him, so it tracks where players actually go. Tap Consensus in the draft room for the details.",
  },
  {
    title: "Roster housekeeping",
    detail: "Preseason waiver claims, injured-reserve returns, kicker and punter handling, and a roster-repair preview.",
  },
  {
    title: "Tighter CPU cap and free agency",
    detail: "Computer clubs keep room for their draft class, follow the offseason top-51 cap rule, and bid at least 92% of a free agent's asking price. Coaching chairs refill when a general manager changes jobs, new coach hires sign the role's full term, retirement charges the guaranteed salary he walks away from, and a restructure no longer inflates a player's value.",
  },
  {
    title: "A cutdown that adds up",
    detail: "The preseason cutdown review shows your cap room now and when the season starts, counting every contract, dead money and the practice squad. If the plan can't start the season it says so before you apply, and tells you what to do next. Releasing a player now sends him to free agency; use Place on Practice Squad to keep him.",
  },
  {
    title: "Safer free-agent bids",
    detail: "Every contract review names the player with his position, rating, age and club. Players who share a name are told apart in lists. A bid far above the asking price asks you to confirm the amount first.",
  },
  {
    title: "A cleaner, more readable look",
    detail: "One button style per screen, colours that mean the same thing everywhere, consistent tables and numbers, and text that meets contrast guidelines in every view.",
  },
  {
    title: "Quarterbacks paid for the job",
    detail: "Computer clubs now pay a quarterback for the role he would have. A backup gets backup money, and a club that signs a better starter moves on from the old one instead of paying both.",
  },
];

export interface KnownIssue {
  text: string;
  /** "fixing": a fix is in progress. "known": logged, not yet scheduled. */
  status: "fixing" | "known";
}

export const KNOWN_ISSUES: KnownIssue[] = [
  // Known, not yet scheduled.
  {
    status: "known",
    text: "Some generated player names match real professional players.",
  },
  {
    status: "known",
    text: "Auto-fix and the cutdown plan can leave a lopsided roster, such as too many quarterbacks. Check the plan before you apply it.",
  },
  {
    status: "known",
    text: "Quarterbacks can still slide well past their consensus rank on draft day.",
  },
  {
    status: "known",
    text: "Late in a back-loaded contract the yearly cap charge can run very high, and a rare retirement can leave a computer club with very large dead money.",
  },
  {
    status: "known",
    text: "Computer clubs keep their unclaimed cuts on the practice squad at full salary, and the free-agent pool grows large in long careers.",
  },
  {
    status: "known",
    text: "The decision ledger can show a player as no longer on file, and it labels traded picks a year earlier than the trade screen. League-year labels differ between some screens.",
  },
  {
    status: "known",
    text: "The in-season free-agent refusal message can quote a slightly higher minimum than the offer actually needs.",
  },
  {
    status: "known",
    text: "In a second, read-only tab, Play Week looks enabled but does nothing.",
  },
];

/** Steps on /beta; Settings repeats the GitHub link under Report a Problem. */
export const HOW_TO_REPORT: string[] = [
  "Open Settings and find Report a Problem. Say what happened in the box (optional), then press Download Bug Report. It saves one file with your save, the game version and recent errors.",
  "Open a bug report on GitHub and attach that file. You need a free GitHub account. Reports there are public, so leave out anything private.",
  "Include the steps that led to it, what you expected, your device and browser, and the game version from Settings.",
];
