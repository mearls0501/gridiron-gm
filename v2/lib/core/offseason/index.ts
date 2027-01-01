import { fillCpuFocus } from "../staff";
import { closeCashYear } from "../cash";
import { Rng } from "../rng";
import { recordDevelopmentReview, snapshotDevelopmentBefore } from "../developmentOutcomes";
import { refreshUserDepthChart, refreshDepthCharts, refreshTeamDepthChart } from "../generate";
import { teamRoster, applyCapCarryover, captureCapCarryover, clearDeadCap, positionCount, rosterCount, teamCap } from "../select";
import { GameState, LEAGUE_MINIMUM, isCampPhase, POSITION_MIN, Phase, Position, ROSTER_LIMIT } from "../types";
import { activateFromIr, foldPracticeSquad, resetSeasonRosterFlags } from "../rosterStatus";
import { settleWaivers } from "../waivers";
import { headCoachDevelopment, recordSeasonHistory, reapplyRetirementDead, runProgression, OffseasonReport } from "./progression";
import { closeCpuCampDecisions, enforceCap, replenishCpuSquads, retainCpuStarters, openJuneWindow, extensionResponse, applyRestructure, restructurePreview, cpuResign, cpuRenewalQuotes, expireContracts, fillCampRosters, reconcileRoster, refillCpuRostersAfterWaivers, rookieBillsByTeam, runCpuFifthYearOptions, runCpuFranchiseTags, runCpuTagExtensions, runCpuVoidYears, spendLegalCpuBackToFloor, spendToFloor, upgradeRoster } from "./contracts";
import { FA_ROUNDS, openMarket, openCpuBidding, resolveFaWave } from "./freeAgency";
import { buildDraftPicks, convertUndrafted, initDraft, runDraftUntilUser, runFullDraft, runUdfaChase } from "./draft";
import { ensureFutureClasses, promoteDraftClass } from "../futureClass";
import { ensureScouting, pruneScouting } from "../scouting";
import { dropSpentInboxOffers, ensurePickInventory, generateUserOffers, prunePickInventory, pruneStaleTradeInbox, rolloverTradeCounter, runCpuTrades, runDraftDayTrades } from "../trades";
import { runHousekeeping } from "../housekeeping";
import { refreshCpuStaff } from "../staff";
import { closeExpiredDemands, runPsychology } from "../psychology";
import { fireCpuHeadCoaches, runCoachCarousel, tickCoachContracts } from "../coaches";
import { applyUserGmFiring, ensureOwners, isPendingForcedMove, stampSeasonExpectedWins } from "../owner";
import { runHofInduction, tickHofCareerLabels } from "../hallOfFame";
import { maybeRetireNumbersForHallOfFame } from "../jersey";
import { playPreseasonWeek, preseasonWeeksLeft } from "../preseason";
import { recordLedger, watchUserClub } from "../ledger";
import { withRosterIndex } from "../rosterIndex";
import { pushLog } from "../news";

export * from "./contracts";
export * from "./draft";
export * from "./freeAgency";
export * from "./progression";

/**
 * Offseason orchestration.
 *
 * Five phases, each advanced by one call. Every phase leaves the save in a
 * valid, playable state — there is no half-completed rollover that can strand a
 * franchise with no active season.
 */

export interface OffseasonStep {
  phase: Phase;
  title: string;
  description: string;
  action: string;
}

export const OFFSEASON_STEPS: Record<string, OffseasonStep> = {
  "offseason-recap": {
    phase: "offseason-recap",
    title: "Season Review",
    description: "Awards, retirements, and player development for the year just finished.",
    action: "Continue to the Franchise Tag",
  },
  "offseason-tag": {
    phase: "offseason-tag",
    title: "Franchise Tag",
    description: "One exclusive tag this year. Tag him, or let the window close and he hits free agency.",
    action: "Continue to Free Agency",
  },
  "offseason-fa": {
    phase: "offseason-fa",
    title: "Free Agency",
    description: "Contracts have expired. Sign replacements before the draft.",
    action: "Continue to the Draft",
  },
  "offseason-draft": {
    phase: "offseason-draft",
    title: "The Draft",
    description: "Scout the class and make your picks.",
    action: "Finish the Draft",
  },
  "offseason-final": {
    phase: "offseason-final",
    title: "Roster Cutdown",
    description: "Fifth-year option and tagged-player extension on the desk. Camp may hold 90 and plays three preseason games; then Start the Season begins the year. A roster that is not a legal 53 gets a cutdown plan to review first. It stays disabled while the club is over the cap.",
    action: "Start the Season",
  },
};

export interface OffseasonState {
  report: OffseasonReport | null;
  faRound: number;
}

// Revisit a full roster when expired deals clear and again when camp expands.
// The normal activation writer keeps injured players and slot limits intact.
export function returnHealthyReserves(state: GameState): void {
  if (!state.phase.startsWith("offseason")) return;
  for (const p of state.players) {
    // The CPU reinstates the whole recovered group when the roster
    // expands, before camp invites compete for those spots.
    if (p.teamId !== state.userTeamId && !isCampPhase(state.phase)) continue;
    if (p.status === "ir" && p.teamId !== null && p.injuryWeeks <= 0)
      activateFromIr(state, p.id);
  }
}

/** Season review: history, awards, aging, development, retirement. */
export function runRecap(state: GameState): OffseasonReport {
  ensureOwners(state);
  const rng = new Rng(state.rngState);

  // An agent's refusal predates the ratings change at the end of Review.
  if (state.settings?.difficulty) for (const p of state.players) {
    if (p.teamId !== null && (state.economyVersion === 2 || p.teamId === state.userTeamId) &&
        !p.retired && !p.prospect && p.contract?.yearsRemaining === 1 &&
        extensionResponse(state,p.teamId,p) === "market") {
      p.contract.marketRefusal = {season:state.season, teamId:p.teamId};
    }
  }
  // Close the full roster before retirement, expiry and new-year spending.
  closeCashYear(state);
  const bank = state.economyVersion === 2 || state.settings?.difficulty ? captureCapCarryover(state) : null;
  const history = recordSeasonHistory(state);
  if (state.economyVersion === 2 && bank) {
    history.gmUnusedShare = bank[state.userTeamId] / teamCap(state,state.userTeamId).cap;
  }
  state.history.push(history);
  // Credit the coach who finished the year, before expirations and new hires.
  // The store versions both new and reopened franchises. Preserve the
  // original progression rules for offline replays of unversioned leagues.
  const seasonDevelopment = state.teams.map(team =>
    state.economyVersion ? headCoachDevelopment(team) : team.coach.development
  );
  // Two-season rule before the expiry tick. fireCpuHeadCoaches extends
  // an expiring CPU HC who is clear of the bar, or counts one within a
  // win of it as a fire; tick must not empty that chair first.
  // Expiring coordinators and an OC poached by a CPU club leave the
  // user's staff without his say: ledger rows, read-only around the calls.
  watchUserClub(state, "staff", () => {
    fireCpuHeadCoaches(state);
    tickCoachContracts(state);
    runCoachCarousel(state);
  });
  const wasPending = isPendingForcedMove(state);
  applyUserGmFiring(state);
  if (!wasPending && isPendingForcedMove(state)) {
    recordLedger(state, { k: "fired", a: 1, t: state.userTeamId });
  }

  // Labels use this season's OVR, before aging. Zero RNG.
  tickHofCareerLabels(state);

  fillCpuFocus(state);
  // Read-only before/after OVR snapshot of the user's roster. Zero RNG.
  const developmentRows = snapshotDevelopmentBefore(state);
  const report = watchUserClub(state, "retire", () => runProgression(state, rng, seasonDevelopment));
  recordDevelopmentReview(state, developmentRows);

  for (const r of report.retirements) {
    r.player.retiredSeason = state.season;
    pushLog(state, {
      season: state.season, week: 0, kind: "milestone",
      text: `${r.player.firstName} ${r.player.lastName} (${r.player.pos}, ${r.player.ovr} OVR) retires at ${r.age}.`,
    });
  }

  runHofInduction(state);
  maybeRetireNumbersForHallOfFame(state);

  state.rngState = rng.state;
  if (bank) applyCapCarryover(state, bank);
  delete state.closingRoom;
  state.phase = "offseason-tag";
  returnHealthyReserves(state);
  return report;
}

/** Contracts expire, CPU teams re-sign their own, then the market opens. */
export function runFreeAgencyOpen(state: GameState): void {
  const rng = new Rng(state.rngState);

  clearDeadCap(state);
  // Retirement was posted at progression, on the closing book. The wipe
  // drops every prior-year dollar. Re-post the same `deadMoney` figure so
  // offseason retirement counts on the new league year (FA through the
  // opening-day snapshot), the same side of the wipe as void acceleration.
  // Not a June-1 split and not a carry of in-season cuts or trades.
  reapplyRetirementDead(state);
  // Record rights before expiry clears the roster link. A midseason
  // acquisition or an injured starter may have no stats with this club.
  const incumbents = state.settings?.difficulty
    ? new Map(state.players.map(p => [p.id, p.teamId])) : null;
  const quotes = cpuRenewalQuotes(state);
  const expiring = watchUserClub(state, "expiry", () => expireContracts(state));
  closeExpiredDemands(state, expiring);

  // CPU teams get first crack at retaining their own expiring players.
  const byTeam = new Map<number, typeof expiring>();
  for (const p of expiring) {
    // A playoff replacement may have no regular-season line with his last club.
    const last = incumbents?.get(p.id) ?? p.postseasonUsage?.find((s) => s.season === state.season)?.teamId
      ?? p.stats[p.stats.length - 1]?.teamId ?? null;
    if (last === null || last === state.userTeamId) continue;
    const arr = byTeam.get(last) ?? [];
    arr.push(p);
    byTeam.set(last, arr);
  }
  const reserves = incumbents ? rookieBillsByTeam(state) : null;
  for (const [teamId, players] of byTeam) {
    cpuResign(state, teamId, players, rng, reserves?.get(teamId) ?? 0, quotes);
  }

  // The board is open: from here the user bids and clubs bid back.
  // CPU opening bids are a separate step (`openFaBidding`) so a headless
  // advance still writes `FaBid`s onto `state.fa` the way PR #3 does.
  openMarket(state);

  state.rngState = rng.state;
  state.phase = "offseason-fa";
  if (state.economyVersion === 2) {
    for (const team of state.teams) {
      if (team.id === state.userTeamId) continue;
      coverCampDeficit(state,team.id,reserves?.get(team.id) ?? 0);
      if (teamCap(state,team.id).space < 0) coverCampDeficit(state,team.id);
    }
  }
  returnHealthyReserves(state);
}

/** CPU clubs place the opening wave of bids. User club is not auto-bid for. */
export function openFaBidding(state: GameState): void {
  withRosterIndex(state, () => {
    const rng = new Rng(state.rngState);
    openCpuBidding(state, rng);
    state.rngState = rng.state;
  });
}

/** Settle the published board for all clubs and open the next wave. */
export function runFaWave(state: GameState, round: number) {
  // The free-agency page calls this directly, outside an engine step.
  return withRosterIndex(state, () => {
    const rng = new Rng(state.rngState);
    const outcome = resolveFaWave(state, rng, round);
    state.rngState = rng.state;
    return outcome;
  });
}

/** Skip ahead: run every remaining CPU wave at once. */
export function runAllFaWaves(state: GameState): void {
  for (let r = 1; r <= FA_ROUNDS; r++) {
    if (state.fa?.complete) break;
    runFaWave(state, r);
  }
}

/** Clubs work the phones. Returns how many deals were struck. */
export function runOffseasonTrades(state: GameState): number {
  const rng = new Rng(state.rngState);
  const n = runCpuTrades(state, rng);
  generateUserOffers(state, rng);
  state.rngState = rng.state;
  return n;
}

export function fundDraftClasses(state: GameState): void {
  if (state.economyVersion !== 2) return;
  for (const p of state.players) {
    if (p.status === "future") delete p.status;
  }
  for (const [id, bill] of rookieBillsByTeam(state)) {
    if (id === state.userTeamId) continue;
    coverCampDeficit(state, id, bill);
    // A club with no convertible salaries still owes its draft class.
    // Use the normal CPU cap process before committing those salaries.
    if (teamCap(state, id).space < bill) enforceCap(state, id, bill);
  }
}

export function enterDraft(state: GameState): void {
  const rng = new Rng(state.rngState);
  if (!state.draft || state.draft.season !== state.season) {
    state.draft = initDraft(state, rng);
  }
  // Opening swaps precede the live market for specific prospects.
  runDraftDayTrades(state, rng);
  if (state.draft) state.draft.picks = buildDraftPicks(state, state.draft.season);
  fundDraftClasses(state);
  runDraftUntilUser(state, rng);
  state.rngState = rng.state;
  state.phase = "offseason-draft";
  returnHealthyReserves(state);
}

export function simToUserPick(state: GameState): void {
  const rng = new Rng(state.rngState);
  runDraftUntilUser(state, rng);
  state.rngState = rng.state;
}

export function simEntireDraft(state: GameState): void {
  const rng = new Rng(state.rngState);
  runFullDraft(state, rng);
  state.rngState = rng.state;
}

/**
 * Close the priority UDFA window and enter camp. Remaining undrafted
 * hit the street; every CPU club fills toward 90. The user's roster and cap
 * are left as the user left them. Board cap of 4 is unchanged.
 */
export function enterCampAfterDraft(state: GameState, rng: Rng): number {
  if (state.draft && !state.draft.complete) return 0;
  dropSpentInboxOffers(state);
  openJuneWindow(state);
  const n = runUdfaChase(state, rng);
  if (state.draft) convertUndrafted(state, state.draft.season);
  const TIME = typeof process !== "undefined" && process.env.WAIVER_TIME === "1";
  if (TIME) console.time("fillCampRosters");
  fillCampRosters(state, rng);
  if (TIME) console.timeEnd("fillCampRosters");
  state.phase = "offseason-final";
  returnHealthyReserves(state);
  runCpuFifthYearOptions(state);
  runCpuTagExtensions(state, rng);
  if (state.economyVersion === 2) closeCpuCampDecisions(state);
  if (state.economyVersion) {
    for (const t of state.teams) {
      if (t.id !== state.userTeamId) coverCampDeficit(state,t.id);
    }
  }
  runPsychology(state);
  return n;
}

/** After picks and camp signings the 52nd contract can displace a
 * restructured one. Plan the whole correction before committing anything.
 * No roster churn, no void years and no action on a user-controlled club. */
function coverCampDeficit(state: GameState, id: number, reserve = 0): void {
  let gap = reserve - teamCap(state,id).space;
  if (gap <= 0) return;
  // Reprice after each conversion. The replacement's exempt base can change
  // even when the next largest total hit is unchanged.
  const trial = {...state, players:teamRoster(state,id).map(p=>({...p})), log:[]};
  const plan: number[] = [];
  while (gap > 0) {
    const options = teamRoster(trial,id).map(p=>({id:p.id, preview:restructurePreview(trial,id,p)}))
      .filter(r=>r.preview.ok && r.preview.savings>0)
      .sort((a,b)=>a.preview.savings-b.preview.savings || a.id-b.id);
    const best = options.find(r=>r.preview.savings>=gap) ?? options.at(-1);
    if (!best || !applyRestructure(trial,id,best.id).ok) return;
    plan.push(best.id);
    gap = reserve - teamCap(trial,id).space;
  }
  for (const playerId of plan) applyRestructure(state,id,playerId);
}

/**
 * The user's club can start the season as it stands: exactly 53 active and
 * every position minimum met. The cap is a separate gate (`hubAdvanceBlock`).
 */
export function userCutdownLegal(state: GameState): boolean {
  const teamId = state.userTeamId;
  if (rosterCount(state, teamId) !== ROSTER_LIMIT) return false;
  for (const pos of Object.keys(POSITION_MIN) as Position[]) {
    if (positionCount(state, teamId, pos) < POSITION_MIN[pos]) return false;
  }
  return true;
}

/**
 * The cutdown to a legal 53 for the user's club. Playtest 2 (2026-12-08,
 * N1): this used to run unseen inside Start the Season. The hub now runs it
 * on a copy (`planRosterRepair(state, "cutdown")`) and shows the moves
 * before anything changes; this function is that plan. A legal roster is
 * left exactly as it is: no practice-squad fold, no draw.
 *
 * When it does run, a healthy player still on IR from last season comes off
 * IR first and competes for the 53 (playtest 1 minor 14), and extra quarterbacks
 * are considered before ordinary surplus cuts. The starter and two best
 * healthy quarterbacks are protected when reducing an oversized room.
 *
 * Both reviewed and delegated v2 plans take surplus from over-stocked
 * positions first. Legacy simulations retain their original ordering.
 */
export function runUserCutdown(state: GameState, rng: Rng, opts: { balance?: boolean } = {}): void {
  if (userCutdownLegal(state)) return;
  const teamId = state.userTeamId;
  for (const p of state.players) {
    if (p.teamId === teamId && p.status === "ir" && !p.retired && !p.prospect && p.injuryWeeks <= 0) {
      activateFromIr(state, p.id);
    }
  }
  reconcileRoster(state, teamId, rng, ROSTER_LIMIT, true, false, opts.balance === true);
}

// Only unattended cutdowns and explicitly requested previews move salary. Preserve the
// roster and total pay. If ordinary restructures cannot cover the entire
// gap, leave the book untouched for the GM at the preseason gate.
export function coverAutomatedCutdown(state: GameState, reserve = 0): void {
  const id = state.userTeamId;
  let gap = reserve - teamCap(state, id, true).space;
  if (gap <= 0) return;
  const deals = state.players.filter(p => p.teamId === id)
    .map(p => ({ id: p.id, ...restructurePreview(state, id, p) }))
    .filter(d => d.ok && d.savings > 0)
    .sort((a, b) => a.savings - b.savings || a.id - b.id);
  if (deals.reduce((total, d) => total + d.savings, 0) < gap) return;
  while (gap > 0 && deals.length) {
    // Smallest deal that closes the gap, otherwise the largest available.
    const index = deals.findIndex(d => d.savings >= gap);
    const [deal] = deals.splice(index, 1);
    if (!applyRestructure(state, id, deal.id).ok) break;
    gap = reserve - teamCap(state, id, true).space;
  }
}

// The interactive caller runs this on a private proposal only. Use full
// charges and allow for any missing contracts before retrying the fill.
export function prepareUserCutdown(state: GameState, rng: Rng, allowRestructure: boolean): void {
  const id = state.userTeamId;
  runUserCutdown(state, rng, { balance: true });
  if (allowRestructure && state.economyVersion === 2) {
    const missing = Math.max(0, ROSTER_LIMIT - rosterCount(state,id));
    coverAutomatedCutdown(state, missing * LEAGUE_MINIMUM);
    if (missing) runUserCutdown(state, rng, { balance: true });
  }
  refreshUserDepthChart(state,state.teams[id]);
}

export interface FinalizeOptions {
  onRenewal?: Parameters<typeof retainCpuStarters>[2];
  /**
   * Run the user's cutdown and post-carryover cap cover. True for headless
   * runs, where nobody else will. The hub passes false: the user has
   * already reviewed and applied the cutdown plan, or chose to leave his
   * roster as it is, and the game does not cut or sign for him.
   */
  userCutdown?: boolean;
}

/**
 * Close out the offseason: undrafted players hit the pool, every roster is
 * brought to a legal 53 under the cap, and the calendar rolls to next season.
 */
export function finalizeOffseason(state: GameState, opts: FinalizeOptions = {}): void {
  const userCutdown = opts.userCutdown ?? true;
  const TIME = typeof process !== "undefined" && process.env.WAIVER_TIME === "1";
  if (TIME) console.time("finalizeOffseason");
  const rng = new Rng(state.rngState);

  // Use the same player pool and RNG as the hub before CPU clubs shop.
  const earlyCutdown = userCutdown && state.economyVersion === 2;
  if (earlyCutdown) watchUserClub(state, "cutdown", () => prepareUserCutdown(state,rng,true));

  if (state.draft) {
    convertUndrafted(state, state.draft.season);
    // That class is spent; its pick rows can go.
    prunePickInventory(state, state.draft.season);
  }

  // Legacy simulations still close the user roster after CPU housekeeping.
  // Explicit 53: this call is the cutdown, and the phase is still
  // offseason-final (camp ceiling 90) until the calendar rolls below.
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    foldPracticeSquad(state, t.id);
    reconcileRoster(state, t.id, rng, ROSTER_LIMIT, true);
    // Then spend up to the league floor. Deliberately not applied to the user's
    // club: how much of their own cap they use is their decision, not ours.
    spendToFloor(state, t.id, rng);
    // Then contest every roster spot against the open market — the cutdown.
    // Also not applied to the user, for the same reason: deciding who is worth
    // a place is the job, and doing it for them would be doing the job for
    // them. It does mean a headless run leaves the user's club stale, which is
    // the same known bias `checkParity` already corrects for.
    upgradeRoster(state, t.id, rng);
    reconcileRoster(state, t.id, rng, ROSTER_LIMIT, true);
  }
  runCpuVoidYears(state);
  // The cutdown to a legal 53 for the user: the same plan the hub reviews.
  if (userCutdown && !earlyCutdown) watchUserClub(state, "cutdown", () => runUserCutdown(state, rng));

  // Close the league-year trade counter after cutdown (the last
  // executeTrade window of the year). Drift snapshots after this
  // function returns, so the closed year lives on tradesExecutedLast.
  rolloverTradeCounter(state);

  // Preset leagues already banked at Review. For an older mid-offseason
  // save keep the posted balance, never manufacture room from camp cuts.
  const carryover = state.economyVersion === 2 || state.settings?.difficulty ? null : captureCapCarryover(state);

  // Roll the calendar.
  state.season += 1;
  if (carryover) applyCapCarryover(state, carryover);
  state.week = 0;
  state.phase = "preseason";
  resetSeasonRosterFlags(state);
  state.games = [];
  // Games for the new year are gone, so outlook reads last year's
  // archive. That lock is the target the season about to start is graded on.
  stampSeasonExpectedWins(state);
  state.playoffs = null;
  state.draft = null;
  state.fa = null;
  // Intel and board notes on the class that was just drafted are dead weight.
  pruneScouting(state);
  // CPU clubs re-allocate their staff for the new year. The user's own
  // split is left alone — it is theirs until they change it. Visits reset
  // with the calendar the same way `ensureScouting` reseasons.
  refreshCpuStaff(state);
  ensureScouting(state);

  // The class that was living in the future becomes this year's board.
  // Same two parent draws as a fresh roll. Camp bodies are a child stream.
  promoteDraftClass(state, rng);
  ensureFutureClasses(state);

  refreshDepthCharts(state);
  // Roll the pick horizon forward so next year's class is tradeable too.
  ensurePickInventory(state);
  state.tradeOffers = [];
  state.rngState = rng.state;

  // Last, so the entry announcing the new season is never the one trimmed.
  runHousekeeping(state);

  pushLog(state, {
    season: state.season, week: 0, kind: "system",
    text: `${state.season} preseason begins.`,
  });

  // Cutdown extras already hit the wire above. Close that window and the
  // claim-cut chain in this advance so the preseason desk is not the
  // whole camp dump. Play Week stays one window.
  settleWaivers(state);
  // Carryover enlarges room for the claim-cut chain; a rounded hit can
  // land a club a few thousand over. Legalize before the desk opens.
  for (const t of state.teams) {
    if (teamCap(state, t.id).space < 0) {
      if (t.id !== state.userTeamId) reconcileRoster(state, t.id, rng, ROSTER_LIMIT, true, true);
    }
  }
  // That legalize does not see a CPU club enforceCap already returned to
  // non-negative space. Refill those short rosters, and apply the active
  // ceiling, without touching the user's club.
  refillCpuRostersAfterWaivers(state, rng);
  // The cover can rewrite a deal down to the minimum after spendToFloor
  // has already run. A CPU book that is still legal spends back to that
  // same floor. Nothing here is signed if it would cross the cap.
  spendLegalCpuBackToFloor(state, rng);
  // The top-51 meter ran through camp and the cut. The season is a full
  // count: every CPU club starts it legal on every contract it carries.
  // Last, after the refill. Draws only for a club that is over.
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    if (teamCap(state, t.id, true).space < 0) reconcileRoster(state, t.id, rng, ROSTER_LIMIT, true, true);
  }
  // A tight camp budget can leave an unattended team short. Fill after
  // rollover so the final cap check includes the actual replacement deals.
  if (userCutdown && rosterCount(state, state.userTeamId) < ROSTER_LIMIT) {
    watchUserClub(state, "cutdown", () => runUserCutdown(state, rng));
    refreshTeamDepthChart(state, state.teams[state.userTeamId]);
  }
  if (userCutdown && teamCap(state, state.userTeamId, true).space < 0) {
    watchUserClub(state, "cap", () => coverAutomatedCutdown(state));
  }
  replenishCpuSquads(state);
  // Waiver claims and cap repairs occur after the earlier depth refresh.
  if (state.economyVersion === 2) {
    for (const t of state.teams) if (t.id !== state.userTeamId) {
      refreshTeamDepthChart(state, t);
      retainCpuStarters(state, t.id, opts.onRenewal);
    }
  }
  state.rngState = rng.state;
  if (TIME) console.timeEnd("finalizeOffseason");
}

export const TAG_CLOSED = "Franchise tag window closed — free agency is open";

/**
 * Closing the tag window, in the order `advanceOffseason` runs it. The hub
 * runs one stage per paint (`offseasonContinueStepper`); the headless path
 * runs them back to back. Same calls either way, so the save is the same.
 */
export function tagCloseStages(state: GameState): { label: string; run: () => void }[] {
  return [
    {
      label: "Simming… Franchise tags",
      run: () => {
        const left = state.forcedMove?.fromTeamId;
        const skip = left !== undefined && left !== state.userTeamId ? [left] : undefined;
        runCpuFranchiseTags(state, new Rng(state.rngState), skip);
      },
    },
    { label: "Simming… Contracts expire", run: () => runFreeAgencyOpen(state) },
    { label: "Simming… Free agency trades", run: () => { runOffseasonTrades(state); } },
    { label: "Simming… Free agency opens", run: () => openFaBidding(state) },
  ];
}

/**
 * One-call offseason advance used by the headless harness and by Hub
 * Continue on the short phases. Free agency and the draft are the same
 * calls, stepped in `offseasonContinueStepper` so the hub can paint.
 * Returns a human-readable description of what just happened.
 */
export function advanceOffseason(state: GameState, opts: FinalizeOptions = {}): string {
  return withRosterIndex(state, () => advanceOffseasonStep(state, opts));
}

function advanceOffseasonStep(state: GameState, opts: FinalizeOptions): string {
  if (state.forcedMove?.retired) {
    return "You retired from the chair. The save remains.";
  }
  // The reviewed plan already settled the previous window on its copy.
  // Its new releases must meet CPU cuts in the same window as delegated
  // releases, or a different claim can leave a different guarantee bill.
  const reviewedClose = opts.userCutdown === false && state.economyVersion === 2 &&
    state.phase === "offseason-final" && preseasonWeeksLeft(state) === 0 &&
    state.waivers?.some(w => w.reviewedCutdown);
  if (!reviewedClose) settleWaivers(state);
  pruneStaleTradeInbox(state);
  switch (state.phase) {
    case "offseason-recap": {
      const rng = new Rng(state.rngState);
      runRecap(state);
      const hold = isPendingForcedMove(state) ? state.forcedMove?.openChairs : undefined;
      runCpuFranchiseTags(state, rng, hold);
      state.rngState = rng.state;
      return "Season review complete — franchise tag window is open";
    }

    case "offseason-tag": {
      for (const stage of tagCloseStages(state)) stage.run();
      return TAG_CLOSED;
    }

    case "offseason-fa":
      runAllFaWaves(state);
      runOffseasonTrades(state);
      enterDraft(state);
      return "Free agency closed — the draft is on the clock";

    case "offseason-draft": {
      simEntireDraft(state);
      if (state.draft && !state.draft.complete) return "Draft paused. Open a roster spot before your pick.";
      // Priority chase (CPU only, board cap of 4), then street-FA /
      // remaining-undrafted fill toward 90. User Sign on the board
      // stays at UDFA_SIGNINGS_MAX. Idempotent if the room already closed.
      const rng = new Rng(state.rngState);
      enterCampAfterDraft(state, rng);
      state.rngState = rng.state;
      return "Draft complete";
    }

    case "offseason-final":
      // Three preseason weeks in camp, then the cut (docs/preseason-games-design-2026-10-20.md).
      if (preseasonWeeksLeft(state) > 0) return playPreseasonWeek(state);
      finalizeOffseason(state, opts);
      runPsychology(state);
      return `${state.season} preseason begins`;

    default:
      return "";
  }
}

export function isOffseason(phase: Phase): boolean {
  return phase.startsWith("offseason");
}
