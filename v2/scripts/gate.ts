/**
 * The gate.
 *
 * One command, one exit code. This is what decides whether a change is allowed
 * to exist — for a person, for a small model grinding on a task, and for CI.
 *
 *   npm run gate              fast tier  (~40s)  — run after every edit
 *   npm run gate:full         full tier  (~5m on a big box)  — before review
 *   npm run gate:full:serial  same full tier, one step at a time (4-core VMs)
 *   npm run gate:lock         re-lock baselines from the current run  (NOT for workers)
 *
 * Default still fans steps with Promise.all. On a 4-core box that timeslices
 * careers/drift/verify/sweep/staff against each other and the piped children
 * print nothing until they exit. `--serial` or `GATE_SERIAL=1` runs steps
 * one-by-one and tees each child's stdout/stderr as it arrives. Seed panels
 * were already sequential inside a step. Zero RNG change.
 *
 * Two things are checked, and a step must survive both:
 *
 *   1. EXIT CODE. Every harness that self-asserts must exit 0.
 *   2. METRICS.   Every harness emits `##M <name> <value>` lines (see
 *                 scripts/metrics.ts). Each one is compared against the locked
 *                 number in docs/baselines.json.
 *
 * Output on failure is one line per violation, in a fixed shape:
 *
 *   FAIL  calibrate.passYds  238.4  expected 232.1 +/-6
 *
 * That is deliberate. Prose is unreadable to an automated loop; this is not.
 *
 * A missing metric is a FAILURE, not a skip. If a harness stops emitting a
 * number the gate says so loudly, because a silently-degrading harness is worse
 * than no harness at all — which is exactly how the leverage probe stayed broken.
 */
import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { readFileSync, writeFileSync } from "node:fs";

interface Bound {
  target?: number;
  tol?: number;
  max?: number;
  min?: number;
  nfl?: number;
  note?: string;
}
interface Baselines {
  note: string;
  lockedAt: string;
  /** How many seeds each target was averaged over when it was locked. */
  lockedSeeds?: number;
  metrics: Record<string, Bound>;
}

interface Step {
  name: string;
  cmd: string;
  args: string[];
  /** false for steps that only report (their metrics still gate). */
  exitGates: boolean;
  /** This harness owns a fixed internal panel; do not repeat/nest it per gate seed. */
  ownsPanel?: boolean;
  /** Additional baseline metrics required even when their original harness is absent. */
  requiredMetrics?: readonly string[];
  /**
   * A multi-seed tier runs this step on at least this many seeds (1..N),
   * for a row whose per-seed noise is wider than its band allows on the
   * tier's own panel. `--seeds 1` stays one seed.
   */
  panel?: number;
}

const FAST: Step[] = [
  { name: "openingleague", cmd: "npx", args: ["tsx", "lib/core/openingLeague.test.ts"], exitGates: true },
  { name: "typecheck",   cmd: "npx", args: ["tsc", "--noEmit"],                    exitGates: true },
  { name: "schedule", cmd: "npx", args: ["tsx", "lib/core/schedule.test.ts"], exitGates: true },
  { name: "difficulty", cmd: "npx", args: ["tsx", "lib/core/difficulty.test.ts"], exitGates: true },
  { name: "identity", cmd: "npx", args: ["tsx", "lib/core/identity.test.ts"], exitGates: true },
  { name: "budgetcommit", cmd: "npx", args: ["tsx", "lib/store/budgetCommit.test.ts"], exitGates: true },
  { name: "simtoast",    cmd: "npx", args: ["tsx", "lib/store/simToast.test.ts"],  exitGates: true },
  { name: "simto",       cmd: "npx", args: ["tsx", "lib/store/simTo.test.ts"],     exitGates: true },
  { name: "divisionrank", cmd: "npx", args: ["tsx", "lib/view/divisionRank.test.ts"], exitGates: true },
  { name: "offseasoncontinue", cmd: "npx", args: ["tsx", "lib/store/offseasonContinue.test.ts"], exitGates: true },
  { name: "rosterindex", cmd: "npx", args: ["tsx", "lib/core/rosterIndex.test.ts"], exitGates: true },
  { name: "draftnight", cmd: "npx", args: ["tsx", "lib/store/draftNight.test.ts"], exitGates: true },
  { name: "savelist",    cmd: "npx", args: ["tsx", "lib/store/saveList.test.ts"], exitGates: true },
  { name: "saveidentity", cmd: "npx", args: ["tsx", "lib/store/saveIdentity.test.ts"], exitGates: true },
  { name: "savesafety", cmd: "npx", args: ["tsx", "lib/store/saveSafety.test.ts"], exitGates: true },
  { name: "savesummary", cmd: "npx", args: ["tsx", "lib/store/saveSummary.test.ts"], exitGates: true },
  { name: "savecompat", cmd: "npx", args: ["tsx", "lib/store/saveCompat.test.ts", "quick"], exitGates: true },
  { name: "regularstats", cmd: "npx", args: ["tsx", "lib/core/season/regularStats.test.ts"], exitGates: true },
  { name: "playoffdraw", cmd: "npx", args: ["tsx", "lib/core/season/playoffs.test.ts"], exitGates: true },
  { name: "driftaging", cmd: "npx", args: ["tsx", "scripts/driftAging.test.ts"], exitGates: true },
  { name: "driftavailability", cmd: "npx", args: ["tsx", "scripts/driftAvailability.test.ts"], exitGates: true },
  { name: "guardmeasurements", cmd: "npx", args: ["tsx", "scripts/guardMeasurements.test.ts"], exitGates: true },
  { name: "staffpanel", cmd: "npx", args: ["tsx", "scripts/staffLeagueOvrDelta.test.ts"], exitGates: true },
  { name: "useroffers",  cmd: "npx", args: ["tsx", "lib/core/userOffers.test.ts"], exitGates: true },
  { name: "tradereview", cmd: "npx", args: ["tsx", "lib/core/tradeReview.test.ts"], exitGates: true },
  { name: "prorata", cmd: "npx", args: ["tsx", "lib/core/proRata.test.ts"], exitGates: true },
  { name: "preseason", cmd: "npx", args: ["tsx", "lib/core/preseason.test.ts"], exitGates: true },
  { name: "campgrade", cmd: "npx", args: ["tsx", "lib/core/campGrade.test.ts"], exitGates: true },
  { name: "drafttoast",  cmd: "npx", args: ["tsx", "lib/view/draftToast.test.ts"], exitGates: true },
  { name: "newgame",     cmd: "npx", args: ["tsx", "lib/view/newGameRoute.test.ts"], exitGates: true },
  { name: "simmenu",     cmd: "npx", args: ["tsx", "lib/view/simMenu.test.ts"],     exitGates: true },
  { name: "tradewindow", cmd: "npx", args: ["tsx", "lib/view/tradeWindow.test.ts"], exitGates: true },
  { name: "decisioninbox", cmd: "npx", args: ["tsx", "lib/view/decisionInbox.test.ts"], exitGates: true },
  { name: "polishbatch", cmd: "npx", args: ["tsx", "lib/view/polishBatch.test.ts"], exitGates: true },
  { name: "retiredplayer", cmd: "npx", args: ["tsx", "lib/view/retiredPlayer.test.ts"], exitGates: true },
  { name: "mobileflow",  cmd: "npx", args: ["tsx", "lib/view/mobileFlow.test.ts"], exitGates: true },
  { name: "glossary",    cmd: "npx", args: ["tsx", "lib/view/glossary.test.ts"], exitGates: true },
  { name: "weeklyattention", cmd: "npx", args: ["tsx", "lib/view/weeklyAttention.test.ts"], exitGates: true },
  { name: "tradereviewview", cmd: "npx", args: ["tsx", "lib/view/tradeReview.test.ts"], exitGates: true },
  { name: "clockofferreview", cmd: "npx", args: ["tsx", "lib/view/clockOfferReview.test.ts"], exitGates: true },
  { name: "tradeboard",  cmd: "npx", args: ["tsx", "lib/view/tradeBoard.test.ts"], exitGates: true },
  { name: "invitedisplay", cmd: "npx", args: ["tsx", "lib/view/inviteDisplay.test.ts"], exitGates: true },
  { name: "scoutfog",    cmd: "npx", args: ["tsx", "lib/view/scoutFog.test.ts"],    exitGates: true },
  { name: "rostercap",    cmd: "npx", args: ["tsx", "lib/view/rosterCap.test.ts"],  exitGates: true },
  { name: "resignstep",   cmd: "npx", args: ["tsx", "lib/view/resignStep.test.ts"], exitGates: true },
  { name: "silentrostercap", cmd: "npx", args: ["tsx", "lib/view/silentRosterCap.test.ts"], exitGates: true },
  { name: "contractproposal", cmd: "npx", args: ["tsx", "lib/view/contractProposal.test.ts"], exitGates: true },
  { name: "rookiebill", cmd: "npx", args: ["tsx", "lib/view/rookieBill.test.ts"], exitGates: true },
  { name: "tagreview", cmd: "npx", args: ["tsx", "lib/view/tagReview.test.ts"], exitGates: true },
  { name: "carousel",     cmd: "npx", args: ["tsx", "lib/view/coachingCarousel.test.ts"], exitGates: true },
  { name: "waiverdesk",   cmd: "npx", args: ["tsx", "lib/view/waiverDesk.test.ts"], exitGates: true },
  { name: "teamleaders",  cmd: "npx", args: ["tsx", "lib/view/teamLeaders.test.ts"], exitGates: true },
  { name: "playbyplay",   cmd: "npx", args: ["tsx", "lib/view/playByPlay.test.ts"], exitGates: true },
  { name: "playart",      cmd: "npx", args: ["tsx", "lib/view/playArt.test.ts"], exitGates: true },
  { name: "ownerpace",    cmd: "npx", args: ["tsx", "lib/view/ownerPace.test.ts"], exitGates: true },
  { name: "postseason",   cmd: "npx", args: ["tsx", "lib/view/postseason.test.ts"], exitGates: true },
  { name: "irps",         cmd: "npx", args: ["tsx", "lib/core/rosterStatus.test.ts"], exitGates: true },
  { name: "rostermgmt",   cmd: "npx", args: ["tsx", "lib/core/rosterManagement.test.ts"], exitGates: true },
  { name: "inactives",    cmd: "npx", args: ["tsx", "lib/core/inactives.test.ts"], exitGates: true },
  { name: "waivers",      cmd: "npx", args: ["tsx", "lib/core/waivers.test.ts"], exitGates: true },
  { name: "waiverclearing",      cmd: "npx", args: ["tsx", "lib/core/waiverClearing.test.ts"], exitGates: true },
  { name: "deadifcut",    cmd: "npx", args: ["tsx", "lib/core/deadIfCut.test.ts"], exitGates: true },
  { name: "callsheet",    cmd: "npx", args: ["tsx", "lib/core/callSheet.test.ts"], exitGates: true },
  { name: "endhalfclock", cmd: "npx", args: ["tsx", "lib/core/sim/clock.test.ts"], exitGates: true },
  { name: "targetshare", cmd: "npx", args: ["tsx", "lib/core/sim/targetShare.test.ts"], exitGates: true },
  { name: "tackleshare", cmd: "npx", args: ["tsx", "lib/core/sim/tackleShare.test.ts"], exitGates: true },
  { name: "coveragetackle", cmd: "npx", args: ["tsx", "lib/core/sim/coverageTackle.test.ts"], exitGates: true },
  { name: "kickevents", cmd: "npx", args: ["tsx", "lib/core/sim/kickingEvents.test.ts"], exitGates: true },
  // Fixed internal seeds (paired calm vs 32mph games); GG_SEED does not reach it.
  { name: "windkicking", cmd: "npx", args: ["tsx", "scripts/windKicking.test.ts"], exitGates: true, ownsPanel: true },
  { name: "snapintent",   cmd: "npx", args: ["tsx", "lib/core/snapIntent.test.ts"], exitGates: true },
  { name: "livegame",     cmd: "npx", args: ["tsx", "lib/core/liveGame.test.ts"], exitGates: true },
  { name: "franchisetag", cmd: "npx", args: ["tsx", "lib/core/franchiseTag.test.ts"], exitGates: true },
  { name: "fifthyearoption", cmd: "npx", args: ["tsx", "lib/core/fifthYearOption.test.ts"], exitGates: true },
  { name: "tagextension", cmd: "npx", args: ["tsx", "lib/core/tagExtension.test.ts"], exitGates: true },
  { name: "halloffame",   cmd: "npx", args: ["tsx", "lib/core/hallOfFame.test.ts"], exitGates: true },
  { name: "historychair", cmd: "npx", args: ["tsx", "lib/core/historyChair.test.ts"], exitGates: true },
  { name: "hofinduction", cmd: "npx", args: ["tsx", "lib/core/hofInduction.test.ts"], exitGates: true },
  { name: "jersey",       cmd: "npx", args: ["tsx", "lib/core/jersey.test.ts"], exitGates: true },
  { name: "contractoffice", cmd: "npx", args: ["tsx", "lib/core/contractOffice.test.ts"], exitGates: true },
  { name: "capmechanics", cmd: "npx", args: ["tsx", "lib/core/capMechanics.test.ts"], exitGates: true },
  { name: "startseason", cmd: "npx", args: ["tsx", "lib/core/startSeasonCap.test.ts"], exitGates: true },
  { name: "cutdownplan", cmd: "npx", args: ["tsx", "lib/view/cutdownPlan.test.ts"], exitGates: true },
  { name: "cutdowncap", cmd: "npx", args: ["tsx", "lib/view/cutdownCapPreview.test.ts"], exitGates: true },
  { name: "rosterbehaviour", cmd: "npx", args: ["tsx", "lib/core/rosterBehaviour.test.ts"], exitGates: true },
  { name: "userfareserve", cmd: "npx", args: ["tsx", "lib/core/userFaReserve.test.ts"], exitGates: true },
  { name: "trimidentity", cmd: "npx", args: ["tsx", "lib/core/trimIdentity.test.ts"], exitGates: true },
  { name: "retirementdead", cmd: "npx", args: ["tsx", "lib/core/retirementDead.test.ts"], exitGates: true },
  { name: "contractapy", cmd: "npx", args: ["tsx", "lib/core/contractApy.test.ts"], exitGates: true },
  { name: "qbplan", cmd: "npx", args: ["tsx", "lib/core/qbPlan.test.ts"], exitGates: true },
  { name: "freeagentpool", cmd: "npx", args: ["tsx", "lib/core/freeAgentPool.test.ts"], exitGates: true },
  { name: "top51", cmd: "npx", args: ["tsx", "lib/core/top51.test.ts"], exitGates: true },
  { name: "contractceiling", cmd: "npx", args: ["tsx", "lib/core/contractCeiling.test.ts"], exitGates: true },
  { name: "draftrules", cmd: "npx", args: ["tsx", "lib/core/draftRules.test.ts"], exitGates: true },
  { name: "boardgrade", cmd: "npx", args: ["tsx", "lib/core/scouting-reports.test.ts"], exitGates: true },
  { name: "draftconsensus", cmd: "npx", args: ["tsx", "lib/core/draftConsensus.test.ts"], exitGates: true },
  { name: "qbdemandconsensus", cmd: "npx", args: ["tsx", "lib/core/qbDemandConsensus.test.ts"], exitGates: true },
  { name: "jobsecurity", cmd: "npx", args: ["tsx", "lib/view/jobSecurity.test.ts"], exitGates: true },
  { name: "famarket", cmd: "npx", args: ["tsx", "lib/view/faMarket.test.ts"], exitGates: true },
  { name: "tagledger", cmd: "npx", args: ["tsx", "lib/view/tagWindowLedger.test.ts"], exitGates: true },
  { name: "rebuildmarket", cmd: "npx", args: ["tsx", "lib/view/rebuildMarket.test.ts"], exitGates: true },
  { name: "playtestfixes", cmd: "npx", args: ["tsx", "lib/view/playtestFixes.test.ts"], exitGates: true },
  { name: "denver", cmd: "npx", args: ["tsx", "lib/view/denver.test.ts"], exitGates: true },
  { name: "economy", cmd: "npx", args: ["tsx", "lib/view/economy.test.ts"], exitGates: true },
  { name: "bidcheck", cmd: "npx", args: ["tsx", "lib/view/bidCheck.test.ts"], exitGates: true },
  { name: "portraits", cmd: "npx", args: ["tsx", "lib/view/portraits.test.ts"], exitGates: true },
  { name: "playtest3minor", cmd: "npx", args: ["tsx", "lib/view/playtest3Minor.test.ts"], exitGates: true },
  { name: "thinqb", cmd: "npx", args: ["tsx", "lib/view/thinQb.test.ts"], exitGates: true },
  { name: "fitbelief", cmd: "npx", args: ["tsx", "lib/core/schemeFitBelief.test.ts"], exitGates: true },
  { name: "presentedrating", cmd: "npx", args: ["tsx", "lib/core/presentedRating.test.ts"], exitGates: true },
  { name: "futureclass", cmd: "npx", args: ["tsx", "lib/core/futureClass.test.ts"], exitGates: true },
  { name: "scoutstaff", cmd: "npx", args: ["tsx", "lib/core/scoutStaff.test.ts"], exitGates: true },
  { name: "scoutcalendar", cmd: "npx", args: ["tsx", "lib/core/scoutingCalendarView.test.ts"], exitGates: true },
  { name: "developmentoutcomes", cmd: "npx", args: ["tsx", "lib/core/developmentOutcomes.test.ts"], exitGates: true },
  { name: "ledger", cmd: "npx", args: ["tsx", "lib/core/ledger.test.ts"], exitGates: true },
  { name: "bugreport", cmd: "npx", args: ["tsx", "lib/view/bugReport.test.ts"], exitGates: true },
  { name: "betanotes", cmd: "npx", args: ["tsx", "lib/view/betaNotes.test.ts"], exitGates: true },
  { name: "leagueyear", cmd: "npx", args: ["tsx", "lib/view/leagueYear.test.ts"], exitGates: true },
  { name: "peoplecheck", cmd: "npx", args: ["tsx", "lib/core/coaches.test.ts"], exitGates: true },
  { name: "ownercheck",  cmd: "npx", args: ["tsx", "lib/core/owner.test.ts"],   exitGates: true },
  { name: "psychology",  cmd: "npx", args: ["tsx", "lib/core/psychology.test.ts"], exitGates: true },
  { name: "secondscene", cmd: "npx", args: ["tsx", "lib/core/secondScene.test.ts"], exitGates: true },
  { name: "peopleteeth", cmd: "npx", args: ["tsx", "lib/core/peopleTeeth.test.ts"], exitGates: true },
  { name: "housekeeping", cmd: "npx", args: ["tsx", "lib/core/housekeeping.test.ts"], exitGates: true },
  { name: "wave25bugs", cmd: "npx", args: ["tsx", "lib/core/wave25Bugs.test.ts"], exitGates: true },
  { name: "injuries",    cmd: "npx", args: ["tsx", "lib/core/season/injuries.test.ts"], exitGates: true },
  { name: "determinism", cmd: "npx", args: ["tsx", "scripts/determinism.ts", "2"], exitGates: true },
  { name: "verify",      cmd: "npx", args: ["tsx", "scripts/verify.ts", "3"],      exitGates: true },
  { name: "sweep",       cmd: "npx", args: ["tsx", "scripts/sweep.ts", "5", "2"],  exitGates: true },
  { name: "calibrate",   cmd: "npx", args: ["tsx", "scripts/calibrate.ts", "300"], exitGates: false },
  // `--lead-tackles-panel 4` (playtest 3 round 3, Matt approved): only the
  // `statcheck.leadTackles` row reads four regular seasons in this tier; one
  // season's leader has a standard deviation near 8 against a 92–128 band.
  { name: "statcheck",   cmd: "npx", args: ["tsx", "scripts/statcheck.ts", "--lead-tackles-panel", "4"], exitGates: false },
  { name: "rbpanel", cmd: "npx", args: ["tsx", "scripts/rbPanel.ts"], exitGates: true, ownsPanel: true, requiredMetrics: ["statcheck.qb20PassYds"] },
  { name: "wrpanel", cmd: "npx", args: ["tsx", "scripts/wrPanel.ts"], exitGates: true, ownsPanel: true, requiredMetrics: ["statcheck.wr10RecYds"] },
  { name: "byepanel", cmd: "npx", args: ["tsx", "scripts/byePanel.ts"], exitGates: true, ownsPanel: true, requiredMetrics: ["conditions.byeWinPct"] },
  { name: "leverage",    cmd: "npx", args: ["tsx", "scripts/leverage.ts", "150"],  exitGates: false },
  // Cheap (one generated league + one headless draft) and it guards the four
  // claims the scouting system makes — including that no rendered surface can
  // reconstruct a prospect's true rating.
  { name: "scout",       cmd: "npx", args: ["tsx", "scripts/scoutcheck.ts"],       exitGates: true },
];

const FULL: Step[] = [
  { name: "openingleague", cmd: "npx", args: ["tsx", "lib/core/openingLeague.test.ts"], exitGates: true },
  { name: "typecheck",   cmd: "npx", args: ["tsc", "--noEmit"],                    exitGates: true },
  { name: "schedule", cmd: "npx", args: ["tsx", "lib/core/schedule.test.ts"], exitGates: true },
  { name: "difficulty", cmd: "npx", args: ["tsx", "lib/core/difficulty.test.ts"], exitGates: true },
  { name: "identity", cmd: "npx", args: ["tsx", "lib/core/identity.test.ts"], exitGates: true },
  { name: "budgetcommit", cmd: "npx", args: ["tsx", "lib/store/budgetCommit.test.ts"], exitGates: true },
  { name: "simtoast",    cmd: "npx", args: ["tsx", "lib/store/simToast.test.ts"],  exitGates: true },
  { name: "simto",       cmd: "npx", args: ["tsx", "lib/store/simTo.test.ts"],     exitGates: true },
  { name: "divisionrank", cmd: "npx", args: ["tsx", "lib/view/divisionRank.test.ts"], exitGates: true },
  { name: "offseasoncontinue", cmd: "npx", args: ["tsx", "lib/store/offseasonContinue.test.ts"], exitGates: true },
  { name: "rosterindex", cmd: "npx", args: ["tsx", "lib/core/rosterIndex.test.ts"], exitGates: true },
  { name: "draftnight", cmd: "npx", args: ["tsx", "lib/store/draftNight.test.ts"], exitGates: true },
  { name: "savelist",    cmd: "npx", args: ["tsx", "lib/store/saveList.test.ts"], exitGates: true },
  { name: "saveidentity", cmd: "npx", args: ["tsx", "lib/store/saveIdentity.test.ts"], exitGates: true },
  { name: "savesafety", cmd: "npx", args: ["tsx", "lib/store/saveSafety.test.ts"], exitGates: true },
  { name: "savesummary", cmd: "npx", args: ["tsx", "lib/store/saveSummary.test.ts"], exitGates: true },
  { name: "savecompat", cmd: "npx", args: ["tsx", "lib/store/saveCompat.test.ts"], exitGates: true },
  { name: "regularstats", cmd: "npx", args: ["tsx", "lib/core/season/regularStats.test.ts"], exitGates: true },
  { name: "playoffdraw", cmd: "npx", args: ["tsx", "lib/core/season/playoffs.test.ts"], exitGates: true },
  { name: "driftaging", cmd: "npx", args: ["tsx", "scripts/driftAging.test.ts"], exitGates: true },
  { name: "driftavailability", cmd: "npx", args: ["tsx", "scripts/driftAvailability.test.ts"], exitGates: true },
  { name: "guardmeasurements", cmd: "npx", args: ["tsx", "scripts/guardMeasurements.test.ts"], exitGates: true },
  { name: "staffpanel", cmd: "npx", args: ["tsx", "scripts/staffLeagueOvrDelta.test.ts"], exitGates: true },
  { name: "useroffers",  cmd: "npx", args: ["tsx", "lib/core/userOffers.test.ts"], exitGates: true },
  { name: "tradereview", cmd: "npx", args: ["tsx", "lib/core/tradeReview.test.ts"], exitGates: true },
  { name: "prorata", cmd: "npx", args: ["tsx", "lib/core/proRata.test.ts"], exitGates: true },
  { name: "preseason", cmd: "npx", args: ["tsx", "lib/core/preseason.test.ts"], exitGates: true },
  { name: "campgrade", cmd: "npx", args: ["tsx", "lib/core/campGrade.test.ts"], exitGates: true },
  { name: "drafttoast",  cmd: "npx", args: ["tsx", "lib/view/draftToast.test.ts"], exitGates: true },
  { name: "newgame",     cmd: "npx", args: ["tsx", "lib/view/newGameRoute.test.ts"], exitGates: true },
  { name: "simmenu",     cmd: "npx", args: ["tsx", "lib/view/simMenu.test.ts"],     exitGates: true },
  { name: "tradewindow", cmd: "npx", args: ["tsx", "lib/view/tradeWindow.test.ts"], exitGates: true },
  { name: "decisioninbox", cmd: "npx", args: ["tsx", "lib/view/decisionInbox.test.ts"], exitGates: true },
  { name: "polishbatch", cmd: "npx", args: ["tsx", "lib/view/polishBatch.test.ts"], exitGates: true },
  { name: "retiredplayer", cmd: "npx", args: ["tsx", "lib/view/retiredPlayer.test.ts"], exitGates: true },
  { name: "mobileflow",  cmd: "npx", args: ["tsx", "lib/view/mobileFlow.test.ts"], exitGates: true },
  { name: "glossary",    cmd: "npx", args: ["tsx", "lib/view/glossary.test.ts"], exitGates: true },
  { name: "weeklyattention", cmd: "npx", args: ["tsx", "lib/view/weeklyAttention.test.ts"], exitGates: true },
  { name: "tradereviewview", cmd: "npx", args: ["tsx", "lib/view/tradeReview.test.ts"], exitGates: true },
  { name: "clockofferreview", cmd: "npx", args: ["tsx", "lib/view/clockOfferReview.test.ts"], exitGates: true },
  { name: "tradeboard",  cmd: "npx", args: ["tsx", "lib/view/tradeBoard.test.ts"], exitGates: true },
  { name: "invitedisplay", cmd: "npx", args: ["tsx", "lib/view/inviteDisplay.test.ts"], exitGates: true },
  { name: "scoutfog",    cmd: "npx", args: ["tsx", "lib/view/scoutFog.test.ts"],    exitGates: true },
  { name: "rostercap",    cmd: "npx", args: ["tsx", "lib/view/rosterCap.test.ts"],  exitGates: true },
  { name: "resignstep",   cmd: "npx", args: ["tsx", "lib/view/resignStep.test.ts"], exitGates: true },
  { name: "silentrostercap", cmd: "npx", args: ["tsx", "lib/view/silentRosterCap.test.ts"], exitGates: true },
  { name: "contractproposal", cmd: "npx", args: ["tsx", "lib/view/contractProposal.test.ts"], exitGates: true },
  { name: "rookiebill", cmd: "npx", args: ["tsx", "lib/view/rookieBill.test.ts"], exitGates: true },
  { name: "tagreview", cmd: "npx", args: ["tsx", "lib/view/tagReview.test.ts"], exitGates: true },
  { name: "carousel",     cmd: "npx", args: ["tsx", "lib/view/coachingCarousel.test.ts"], exitGates: true },
  { name: "waiverdesk",   cmd: "npx", args: ["tsx", "lib/view/waiverDesk.test.ts"], exitGates: true },
  { name: "teamleaders",  cmd: "npx", args: ["tsx", "lib/view/teamLeaders.test.ts"], exitGates: true },
  { name: "playbyplay",   cmd: "npx", args: ["tsx", "lib/view/playByPlay.test.ts"], exitGates: true },
  { name: "playart",      cmd: "npx", args: ["tsx", "lib/view/playArt.test.ts"], exitGates: true },
  { name: "ownerpace",    cmd: "npx", args: ["tsx", "lib/view/ownerPace.test.ts"], exitGates: true },
  { name: "postseason",   cmd: "npx", args: ["tsx", "lib/view/postseason.test.ts"], exitGates: true },
  { name: "irps",         cmd: "npx", args: ["tsx", "lib/core/rosterStatus.test.ts"], exitGates: true },
  { name: "rostermgmt",   cmd: "npx", args: ["tsx", "lib/core/rosterManagement.test.ts"], exitGates: true },
  { name: "inactives",    cmd: "npx", args: ["tsx", "lib/core/inactives.test.ts"], exitGates: true },
  { name: "waivers",      cmd: "npx", args: ["tsx", "lib/core/waivers.test.ts"], exitGates: true },
  { name: "waiverclearing",      cmd: "npx", args: ["tsx", "lib/core/waiverClearing.test.ts"], exitGates: true },
  { name: "deadifcut",    cmd: "npx", args: ["tsx", "lib/core/deadIfCut.test.ts"], exitGates: true },
  { name: "callsheet",    cmd: "npx", args: ["tsx", "lib/core/callSheet.test.ts"], exitGates: true },
  { name: "endhalfclock", cmd: "npx", args: ["tsx", "lib/core/sim/clock.test.ts"], exitGates: true },
  { name: "targetshare", cmd: "npx", args: ["tsx", "lib/core/sim/targetShare.test.ts"], exitGates: true },
  { name: "tackleshare", cmd: "npx", args: ["tsx", "lib/core/sim/tackleShare.test.ts"], exitGates: true },
  { name: "coveragetackle", cmd: "npx", args: ["tsx", "lib/core/sim/coverageTackle.test.ts"], exitGates: true },
  { name: "kickevents", cmd: "npx", args: ["tsx", "lib/core/sim/kickingEvents.test.ts"], exitGates: true },
  // Fixed internal seeds (paired calm vs 32mph games); GG_SEED does not reach it.
  { name: "windkicking", cmd: "npx", args: ["tsx", "scripts/windKicking.test.ts"], exitGates: true, ownsPanel: true },
  { name: "snapintent",   cmd: "npx", args: ["tsx", "lib/core/snapIntent.test.ts"], exitGates: true },
  { name: "livegame",     cmd: "npx", args: ["tsx", "lib/core/liveGame.test.ts"], exitGates: true },
  { name: "franchisetag", cmd: "npx", args: ["tsx", "lib/core/franchiseTag.test.ts"], exitGates: true },
  { name: "fifthyearoption", cmd: "npx", args: ["tsx", "lib/core/fifthYearOption.test.ts"], exitGates: true },
  { name: "tagextension", cmd: "npx", args: ["tsx", "lib/core/tagExtension.test.ts"], exitGates: true },
  { name: "halloffame",   cmd: "npx", args: ["tsx", "lib/core/hallOfFame.test.ts"], exitGates: true },
  { name: "historychair", cmd: "npx", args: ["tsx", "lib/core/historyChair.test.ts"], exitGates: true },
  { name: "hofinduction", cmd: "npx", args: ["tsx", "lib/core/hofInduction.test.ts"], exitGates: true },
  { name: "jersey",       cmd: "npx", args: ["tsx", "lib/core/jersey.test.ts"], exitGates: true },
  { name: "contractoffice", cmd: "npx", args: ["tsx", "lib/core/contractOffice.test.ts"], exitGates: true },
  { name: "capmechanics", cmd: "npx", args: ["tsx", "lib/core/capMechanics.test.ts"], exitGates: true },
  { name: "startseason", cmd: "npx", args: ["tsx", "lib/core/startSeasonCap.test.ts"], exitGates: true },
  { name: "cutdownplan", cmd: "npx", args: ["tsx", "lib/view/cutdownPlan.test.ts"], exitGates: true },
  { name: "cutdowncap", cmd: "npx", args: ["tsx", "lib/view/cutdownCapPreview.test.ts"], exitGates: true },
  { name: "rosterbehaviour", cmd: "npx", args: ["tsx", "lib/core/rosterBehaviour.test.ts"], exitGates: true },
  { name: "userfareserve", cmd: "npx", args: ["tsx", "lib/core/userFaReserve.test.ts"], exitGates: true },
  { name: "trimidentity", cmd: "npx", args: ["tsx", "lib/core/trimIdentity.test.ts"], exitGates: true },
  { name: "retirementdead", cmd: "npx", args: ["tsx", "lib/core/retirementDead.test.ts"], exitGates: true },
  { name: "contractapy", cmd: "npx", args: ["tsx", "lib/core/contractApy.test.ts"], exitGates: true },
  { name: "qbplan", cmd: "npx", args: ["tsx", "lib/core/qbPlan.test.ts"], exitGates: true },
  { name: "freeagentpool", cmd: "npx", args: ["tsx", "lib/core/freeAgentPool.test.ts"], exitGates: true },
  { name: "top51", cmd: "npx", args: ["tsx", "lib/core/top51.test.ts"], exitGates: true },
  { name: "contractceiling", cmd: "npx", args: ["tsx", "lib/core/contractCeiling.test.ts"], exitGates: true },
  { name: "draftrules", cmd: "npx", args: ["tsx", "lib/core/draftRules.test.ts"], exitGates: true },
  { name: "boardgrade", cmd: "npx", args: ["tsx", "lib/core/scouting-reports.test.ts"], exitGates: true },
  { name: "draftconsensus", cmd: "npx", args: ["tsx", "lib/core/draftConsensus.test.ts"], exitGates: true },
  { name: "qbdemandconsensus", cmd: "npx", args: ["tsx", "lib/core/qbDemandConsensus.test.ts"], exitGates: true },
  { name: "jobsecurity", cmd: "npx", args: ["tsx", "lib/view/jobSecurity.test.ts"], exitGates: true },
  { name: "famarket", cmd: "npx", args: ["tsx", "lib/view/faMarket.test.ts"], exitGates: true },
  { name: "tagledger", cmd: "npx", args: ["tsx", "lib/view/tagWindowLedger.test.ts"], exitGates: true },
  { name: "rebuildmarket", cmd: "npx", args: ["tsx", "lib/view/rebuildMarket.test.ts"], exitGates: true },
  { name: "playtestfixes", cmd: "npx", args: ["tsx", "lib/view/playtestFixes.test.ts"], exitGates: true },
  { name: "denver", cmd: "npx", args: ["tsx", "lib/view/denver.test.ts"], exitGates: true },
  { name: "economy", cmd: "npx", args: ["tsx", "lib/view/economy.test.ts"], exitGates: true },
  { name: "bidcheck", cmd: "npx", args: ["tsx", "lib/view/bidCheck.test.ts"], exitGates: true },
  { name: "portraits", cmd: "npx", args: ["tsx", "lib/view/portraits.test.ts"], exitGates: true },
  { name: "playtest3minor", cmd: "npx", args: ["tsx", "lib/view/playtest3Minor.test.ts"], exitGates: true },
  { name: "thinqb", cmd: "npx", args: ["tsx", "lib/view/thinQb.test.ts"], exitGates: true },
  { name: "fitbelief", cmd: "npx", args: ["tsx", "lib/core/schemeFitBelief.test.ts"], exitGates: true },
  { name: "presentedrating", cmd: "npx", args: ["tsx", "lib/core/presentedRating.test.ts"], exitGates: true },
  { name: "futureclass", cmd: "npx", args: ["tsx", "lib/core/futureClass.test.ts"], exitGates: true },
  { name: "scoutstaff", cmd: "npx", args: ["tsx", "lib/core/scoutStaff.test.ts"], exitGates: true },
  { name: "scoutcalendar", cmd: "npx", args: ["tsx", "lib/core/scoutingCalendarView.test.ts"], exitGates: true },
  { name: "developmentoutcomes", cmd: "npx", args: ["tsx", "lib/core/developmentOutcomes.test.ts"], exitGates: true },
  { name: "ledger", cmd: "npx", args: ["tsx", "lib/core/ledger.test.ts"], exitGates: true },
  { name: "bugreport", cmd: "npx", args: ["tsx", "lib/view/bugReport.test.ts"], exitGates: true },
  { name: "betanotes", cmd: "npx", args: ["tsx", "lib/view/betaNotes.test.ts"], exitGates: true },
  { name: "leagueyear", cmd: "npx", args: ["tsx", "lib/view/leagueYear.test.ts"], exitGates: true },
  { name: "peoplecheck", cmd: "npx", args: ["tsx", "lib/core/coaches.test.ts"], exitGates: true },
  { name: "ownercheck",  cmd: "npx", args: ["tsx", "lib/core/owner.test.ts"],   exitGates: true },
  { name: "psychology",  cmd: "npx", args: ["tsx", "lib/core/psychology.test.ts"], exitGates: true },
  { name: "secondscene", cmd: "npx", args: ["tsx", "lib/core/secondScene.test.ts"], exitGates: true },
  { name: "peopleteeth", cmd: "npx", args: ["tsx", "lib/core/peopleTeeth.test.ts"], exitGates: true },
  { name: "housekeeping", cmd: "npx", args: ["tsx", "lib/core/housekeeping.test.ts"], exitGates: true },
  { name: "wave25bugs", cmd: "npx", args: ["tsx", "lib/core/wave25Bugs.test.ts"], exitGates: true },
  { name: "injuries",    cmd: "npx", args: ["tsx", "lib/core/season/injuries.test.ts"], exitGates: true },
  { name: "determinism", cmd: "npx", args: ["tsx", "scripts/determinism.ts", "3"], exitGates: true },
  { name: "verify",      cmd: "npx", args: ["tsx", "scripts/verify.ts", "10"],     exitGates: true },
  { name: "sweep",       cmd: "npx", args: ["tsx", "scripts/sweep.ts", "25", "2"], exitGates: true },
  { name: "calibrate",   cmd: "npx", args: ["tsx", "scripts/calibrate.ts", "300"], exitGates: false },
  { name: "statcheck",   cmd: "npx", args: ["tsx", "scripts/statcheck.ts"],        exitGates: false },
  { name: "rbpanel", cmd: "npx", args: ["tsx", "scripts/rbPanel.ts"], exitGates: true, ownsPanel: true, requiredMetrics: ["statcheck.qb20PassYds"] },
  { name: "wrpanel", cmd: "npx", args: ["tsx", "scripts/wrPanel.ts"], exitGates: true, ownsPanel: true, requiredMetrics: ["statcheck.wr10RecYds"] },
  { name: "byepanel", cmd: "npx", args: ["tsx", "scripts/byePanel.ts"], exitGates: true, ownsPanel: true, requiredMetrics: ["conditions.byeWinPct"] },
  { name: "leverage",    cmd: "npx", args: ["tsx", "scripts/leverage.ts", "150"],  exitGates: false },
  { name: "tails",       cmd: "npx", args: ["tsx", "scripts/tails.ts", "16"],      exitGates: false },
  { name: "conditions",  cmd: "npx", args: ["tsx", "scripts/conditions.ts", "6"],  exitGates: true },
  { name: "coherence",   cmd: "npx", args: ["tsx", "scripts/coherence.ts", "5"],   exitGates: true },
  { name: "drift",       cmd: "npx", args: ["tsx", "scripts/drift.ts", "20"],      exitGates: true },
  // The draft was the last major system with no regression protection: this
  // harness existed, printed a table, emitted nothing and was not wired in, so
  // the CPU board could be rewritten and the gate would stay green.
  //
  // It is also the most expensive step here by a distance — it plays 24 full
  // seasons and snapshots every career in the league every year. Budget for it
  // before running the full tier, and prefer `--seeds 1` or `--seeds 2` on a
  // small box. 24 is not negotiable downward: the harness discards an 8-season
  // burn-in (a new league is generated rather than drafted, so its filler
  // absorbs all the early churn) and cannot judge anyone inside his first four
  // years, so a shorter run measures almost nobody.
  //
  // `--path2-horizon 40`: every careers table is still read at 24 seasons;
  // the league then plays to 40 and only the pooled path-2 burn-in row
  // (`careers.path2BurnIn*`) is read there. At 24 seasons five seeds pooled
  // about 110 QBs, a standard error near 4 points, and main's fixed panel
  // read 26.61 against a 26.7 ceiling while the 30-seed rate was 22.1%
  // (playtest 3 gate follow-up, Matt approved). Forty seasons pool about
  // 2.7x the QBs for about 1.7x the careers step.
  { name: "careers",     cmd: "npx", args: ["tsx", "scripts/careers.ts", "24", "12345", "--path2-horizon", "40"], exitGates: false },
  // Cheap next to `careers` — it plays two short leagues rather than one long
  // one — and it guards the one invariant the whole staff design rests on.
  // panel 15 (playtest 3 round 2, Matt approved): `staff.leagueOvrDelta`
  // reads about 0.4 per seed (main e45ee0e, seeds 1–15: 0.29–1.37), so the
  // five-seed mean has a standard error near 0.18 against a 1.2 cap and main
  // itself was one draw from red. Fifteen seeds cut that to about 0.10. Every
  // staff row reads the same 15 seeds. Cost: about 70 s a seed, +12 minutes.
  { name: "staff",       cmd: "npx", args: ["tsx", "scripts/staffcheck.ts", "8"],  exitGates: true, panel: 15 },
  { name: "scout",       cmd: "npx", args: ["tsx", "scripts/scoutcheck.ts"],       exitGates: true },
];

// The seeded canaries and locked baselines were measured on the pinned Node.
// Another major reorders the same seeded league, so even unchanged main fails
// on it (Node 24: trimIdentity cut 0 got 1557, recorded 1001149). Refuse to
// grade rather than report a red that no code change caused.
const pinnedNode: string = JSON.parse(readFileSync("package.json", "utf8")).engines.node;
if (process.versions.node !== pinnedNode) {
  console.error(`gate: Node ${process.versions.node} is not the pinned ${pinnedNode} (.nvmrc). Run \`fnm use\` or \`nvm use\` first.`);
  process.exit(2);
}

const BASELINES = "docs/baselines.json";
const mode = process.argv[2] ?? "fast";
const lock = process.argv.includes("--lock");
const serialEnv = (process.env.GATE_SERIAL ?? "").toLowerCase();
const serial =
  process.argv.includes("--serial") ||
  serialEnv === "1" ||
  serialEnv === "true" ||
  serialEnv === "yes";
const steps = mode === "full" ? FULL : FAST;

/**
 * The seed panel.
 *
 * Fast tier stays single-seed: it is a smoke test run after every edit and has
 * to stay quick. The full tier sweeps a panel so its numbers mean something.
 * `--seeds N` overrides; `--seeds 1` restores the old single-sample behaviour.
 */
const seedArg = process.argv.findIndex((a) => a === "--seeds");
const PANEL = seedArg >= 0 ? Number(process.argv[seedArg + 1]) : mode === "full" ? 5 : 1;
const seeds = PANEL <= 1 ? [0] : Array.from({ length: PANEL }, (_, i) => 1 + i);

const baselines: Baselines = JSON.parse(readFileSync(BASELINES, "utf8"));

interface Result {
  step: Step;
  code: number;
  /** Mean of each metric across the seed panel. */
  metrics: Record<string, number>;
  /** Standard deviation of each metric across the panel. */
  spread: Record<string, number>;
  seeds: number;
  ms: number;
  tail: string;
}

function once(step: Step, seed: number): Promise<{ code: number; metrics: Record<string, number>; tail: string }> {
  return new Promise((resolve) => {
    const env = seed > 0 ? { ...process.env, GG_SEED: String(seed) } : { ...process.env };
    const child = spawn(step.cmd, step.args, { env });
    let out = "";
    const take = (d: Buffer | string) => {
      const s = typeof d === "string" ? d : d.toString();
      out += s;
      if (serial) process.stdout.write(s);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("close", (code) => {
      const metrics: Record<string, number> = {};
      for (const line of out.split("\n")) {
        const m = /^##M (\S+) (\S+)$/.exec(line.trim());
        if (m) metrics[m[1]] = Number(m[2]);
      }
      resolve({
        code: code ?? 1,
        metrics,
        tail: out.split("\n").filter(Boolean).slice(-14).join("\n"),
      });
    });
  });
}

/**
 * Rates graded as a pooled k-of-n across the panel, not a mean of rates.
 *
 * careers.path2BurnInTop10PrPct: Packet 4, Matt SIGNED 2026-10-08.
 * coherence.outlierExplainedPct: one seed is ~150 outlier games and reads
 * 82-93 on unchanged code, so the 85 bar is a panel bar (all explained over
 * all outliers). coherence.ts keeps a loose per-seed floor of its own.
 */
const POOLED: readonly { rate: string; num: string; den: string }[] = [
  { rate: "careers.path2BurnInTop10PrPct", num: "careers.path2BurnInEvents", den: "careers.path2BurnInPopN" },
  { rate: "coherence.outlierExplainedPct", num: "coherence.outlierExplainedN", den: "coherence.outlierN" },
];

/**
 * Run a step once per seed in the panel and average.
 *
 * Every metric used to be a single sample from a single seed, which meant a
 * red number could not distinguish "you broke the game" from "your change
 * moved the RNG stream". Averaging across a panel gives each metric a real
 * sampling distribution, and the standard deviation it produces is what tells
 * a human whether a tolerance is tight enough to mean anything.
 *
 * Rows are not all means. After the average, each rate in POOLED is replaced
 * with 100 * sum(num) / sum(den) across the seeds that emitted both counts.
 * No other name is read that way.
 *
 * Seeds run sequentially inside a step so the whole panel does not land on the
 * machine at once. Steps still run in parallel with each other unless
 * `--serial` / `GATE_SERIAL=1` is set.
 */
function run(step: Step): Promise<Result> {
  return new Promise(async (resolve) => {
    const started = Date.now();
    const wide = step.panel && seeds.length > 1 && step.panel > seeds.length
      ? Array.from({ length: step.panel }, (_, i) => 1 + i)
      : null;
    const panel = step.ownsPanel ? [0] : wide ?? (seeds.length ? seeds : [0]);
    const runs: Record<string, number>[] = [];
    let worstCode = 0;
    let tail = "";

    for (const seed of panel) {
      if (serial) {
        const label = seed > 0 ? `seed ${seed}` : "default seed";
        console.log(`\n--- ${step.name}  ${label} ---\n`);
      }
      const r = await once(step, seed);
      runs.push(r.metrics);
      if (r.code !== 0 && worstCode === 0) { worstCode = r.code; tail = r.tail; }
      if (!tail) tail = r.tail;
    }

    const names = new Set<string>();
    for (const r of runs) for (const k of Object.keys(r)) names.add(k);
    const metrics: Record<string, number> = {};
    const spread: Record<string, number> = {};
    for (const n of names) {
      const vals = runs.map((r) => r[n]).filter((v) => Number.isFinite(v));
      if (!vals.length) continue;
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const varr = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length - 1);
      metrics[n] = mean;
      spread[n] = vals.length > 1 ? Math.sqrt(varr) : 0;
    }

    // Pooled k-of-n. The mean of per-seed rates is a different number (a
    // seed with a small population weighs the same as a seed with a large
    // one). Sum the counts, then divide. The rate's own ##M line must still
    // have been emitted; this does not invent the metric. spread[name] stays
    // the sd of the per-seed rates and is unused: these bands are min/max,
    // not tol.
    for (const { rate, num: numName, den: denName } of POOLED) {
      if (names.has(rate) && names.has(numName) && names.has(denName)) {
        let num = 0;
        let den = 0;
        for (const r of runs) {
          const k = r[numName];
          const pop = r[denName];
          if (!Number.isFinite(k) || !Number.isFinite(pop)) continue;
          num += k;
          den += pop;
        }
        metrics[rate] = den > 0 ? (100 * num) / den : 0;
      } else if (names.has(rate)) {
        // The graded read is the pool. Do not grade the mean of the rates
        // when the counts are absent; dropping the rate makes the gate
        // report it missing.
        delete metrics[rate];
      }
    }

    resolve({ step, code: worstCode, metrics, spread, seeds: panel.length, ms: Date.now() - started, tail });
  });
}

/** Returns a failure string, or null if the metric is within bounds. */
function checkBound(name: string, value: number, b: Bound): string | null {
  const show = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));
  if (b.max !== undefined && value > b.max) {
    return `FAIL  ${name}  ${show(value)}  expected <= ${b.max}${b.note ? `  (${b.note})` : ""}`;
  }
  if (b.min !== undefined && value < b.min) {
    return `FAIL  ${name}  ${show(value)}  expected >= ${b.min}${b.note ? `  (${b.note})` : ""}`;
  }
  if (b.target !== undefined && b.tol !== undefined) {
    if (Math.abs(value - b.target) > b.tol) {
      return `FAIL  ${name}  ${show(value)}  expected ${show(b.target)} +/-${b.tol}` +
        (b.nfl !== undefined ? `  (NFL ~${b.nfl})` : "");
    }
  }
  return null;
}

function printStepRow(r: Result, failures: string[]): void {
  const secs = (r.ms / 1000).toFixed(0).padStart(3);
  const bad = r.step.exitGates && r.code !== 0;
  console.log(
    `  ${bad ? "FAIL" : "ok  "}  ${r.step.name.padEnd(12)} ${secs}s  ` +
    `${Object.keys(r.metrics).length} metrics` +
    `${r.seeds > 1 ? ` x${r.seeds} seeds` : ""}${bad ? `  (exit ${r.code})` : ""}`
  );
  if (bad) {
    failures.push(`FAIL  ${r.step.name}  exited ${r.code}`);
    console.log(r.tail.split("\n").map((l) => `        ${l}`).join("\n"));
  }
}

(async () => {
  const cores = cpus().length;
  console.log(
    `\n=== gate (${mode}${serial ? ", serial" : ", parallel"})  ` +
    `${seeds.length} seed${seeds.length === 1 ? "" : "s"}  ${cores} cores ===\n`
  );
  if (!serial && mode === "full" && cores <= 4) {
    console.log(
      "note: full tier still fans steps with Promise.all. On this box use\n" +
      "      npm run gate:full:serial   or   GATE_SERIAL=1 / --serial\n"
    );
  }

  const failures: string[] = [];
  const seen: Record<string, number> = {};
  const noise: Record<string, number> = {};

  if (serial) {
    for (const step of steps) {
      const r = await run(step);
      printStepRow(r, failures);
      Object.assign(seen, r.metrics);
      Object.assign(noise, r.spread);
    }
  } else {
    const batch = await Promise.all(steps.map(run));
    for (const r of batch) {
      printStepRow(r, failures);
      Object.assign(seen, r.metrics);
      Object.assign(noise, r.spread);
    }
  }

  if (lock) {
    // Re-lock every target from this run, keeping tolerances, max/min bounds
    // and notes exactly as they are. Only a human does this, and only after
    // deciding the new numbers are correct.
    let relocked = 0;
    for (const [name, b] of Object.entries(baselines.metrics)) {
      if (b.target !== undefined && seen[name] !== undefined) {
        b.target = Number(seen[name].toFixed(3));
        relocked++;
      }
    }
    baselines.lockedAt = new Date().toISOString().slice(0, 10);
    baselines.lockedSeeds = seeds.length > 1 ? seeds.length : 1;
    writeFileSync(BASELINES, JSON.stringify(baselines, null, 2) + "\n");
    console.log(`\nre-locked ${relocked} targets in ${BASELINES}`);
    process.exit(0);
  }

  // Every baseline whose harness ran, or whose owned-panel metric is required, must be emitted.
  const ranHarnesses = new Set(steps.map((s) => s.name));
  const requiredMetrics = new Set(steps.flatMap(s => s.requiredMetrics ?? []));
  for (const [name, b] of Object.entries(baselines.metrics)) {
    const harness = name.split(".")[0];
    if (!ranHarnesses.has(harness) && !requiredMetrics.has(name)) continue;
    if (seen[name] === undefined) {
      failures.push(`FAIL  ${name}  MISSING  the harness stopped emitting this metric`);
      continue;
    }
    const f = checkBound(name, seen[name], b);
    if (f) failures.push(f);
  }

  // ---- tolerance vs noise -------------------------------------------------
  // A tolerance narrower than the metric's own sampling spread cannot tell a
  // regression from a reshuffle: it will fail on a change that did nothing and
  // pass on one that did real damage. This does not fail the gate — it tells a
  // human which baselines are not yet measurements.
  // The gate compares the MEAN of the panel, so the relevant noise is the
  // standard error of that mean (sd / sqrt(n)), not the spread of one run.
  // The POOLED rates are the exception: pooled k-of-n, no tol, so they are
  // not judged here.
  // Getting this wrong over-flags: a metric with a wide per-run spread can
  // still have a perfectly stable mean once it is averaged.
  const fragile: string[] = [];
  const panelN = seeds.length > 1 ? seeds.length : 1;
  for (const [name, b] of Object.entries(baselines.metrics)) {
    const sd = noise[name];
    if (b.tol === undefined || sd === undefined || sd === 0 || panelN < 2) continue;
    const sem = sd / Math.sqrt(panelN);
    if (b.tol < 2 * sem) {
      fragile.push(
        `NOISE ${name.padEnd(30)} tol +/-${b.tol}  but the panel mean has a ` +
        `standard error of ${sem.toFixed(2)} (per-run sd ${sd.toFixed(2)}, n=${panelN})` +
        `  (needs +/-${(2 * sem).toFixed(1)}, or a bigger panel)`
      );
    }
  }
  if (fragile.length) {
    console.log(`\n${fragile.length} baseline${fragile.length === 1 ? " is" : "s are"} tighter than their own noise:`);
    for (const f of fragile) console.log(`  ${f}`);
    console.log("  These cannot distinguish a regression from a stream shift.");
    console.log("  Widening one is a decision — orchestrator, then Matt.");
  }

  console.log("");
  if (failures.length === 0) {
    console.log(`GATE PASS  (${Object.keys(seen).length} metrics within baseline)`);
    process.exit(0);
  }
  for (const f of failures) console.log(f);
  console.log(`\nGATE FAIL  ${failures.length} problem${failures.length === 1 ? "" : "s"}`);
  console.log("Fix the cause. Do not edit docs/baselines.json or anything in scripts/.");
  process.exit(1);
})();
