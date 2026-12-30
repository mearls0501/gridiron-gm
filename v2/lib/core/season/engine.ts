import { fillCpuFocus } from "../staff";
import { bookError } from "../accounting";
import { captureCapCarryover, teamCap, formatMoney } from "../select";
import { Rng } from "../rng";
import { observeUserAvailability } from "../developmentOutcomes";
import { cohortOffsets, simulateGame } from "../sim/game";
import { refreshDepthCharts } from "../generate";
import { generateSchedule } from "../schedule";
import { Game, GameState, Player, REGULAR_SEASON_WEEKS, TRADE_DEADLINE_WEEK } from "../types";
import { applyGameStats } from "./stats";
import { recordGame } from "./records";
import { dropCpuPlays, ensureCurrentRoundGames, initPlayoffs, simulatePlayoffRound } from "./playoffs";
import { applyGameWear, healWeek, healthySet, rollWeeklyInjuries } from "./injuries";
import { generateUserOffers, pruneStaleTradeInbox, runCpuTrades } from "../trades";
import { fillCpuIrReplacements, prepareCpuLineups } from "../irFill";
import { dressEmergencyQuarterbacks } from "../emergencyQb";
import { replenishCpuSquads, coverCpuCapInSeason, fillCpuRosterShortfall, freeActiveSlot, trimCpuRosterSanity } from "../offseason/contracts";
import { autoActivateFromIr, autoDesignateIr, tickIrGames } from "../rosterStatus";
import { clearInactives, declareGamedayInactives } from "../inactives";
import { clearCallSheets, userSimOpts } from "../callSheet";
import { applySealedLive, clearSealedLive, finishPendingGame } from "../liveGame";
import { resolveWaivers, settleWaivers } from "../waivers";
import { runPsychology } from "../psychology";
import { tickFutureClasses } from "../futureClass";
import { tickFocusFilm } from "../scouting";
import { withRosterIndex } from "../rosterIndex";
import { pushLog } from "../news";

/**
 * Share of in-season trade activity by distance from the deadline, derived
 * from nflverse trades.csv 2018-2025 (docs/nfl-reference.md §1.3b, n=128):
 * deadline week ~40%, the week before ~18%, then a fast falloff into a
 * September floor of ~3-4% per week. Index = weeks until the deadline.
 */
const TRADE_WEEK_WEIGHTS = [0.40, 0.18, 0.11, 0.07, 0.06, 0.05, 0.045, 0.04, 0.035];

/**
 * Week-by-week engine.
 *
 * One entry point — `advance(state)` — moves the franchise forward by exactly
 * one step, whatever that step happens to be for the current phase. Every
 * transition the game can make is reachable from it, so there is no state the
 * UI can get into with no way out.
 */

export function leagueAccountingBlock(state: GameState): string | null {
  if (!state.economyVersion) return null;
  for (const team of state.teams) {
    const error = bookError(team);
    if (error) return error;
    if (team.id === state.userTeamId) continue;
    const room = teamCap(state,team.id,true).space;
    if (room < 0) return `Season not started. ${team.abbr} is $${-room} over the cap after legal roster moves. Signed guarantees are protected.`;
  }
  return null;
}

export function startRegularSeason(state: GameState): string | undefined {
  const room = teamCap(state, state.userTeamId, true).space;
  if (room < 0) return `Season not started. Over the salary cap by ${formatMoney(-room)}. Release or restructure first.`;
  const block = leagueAccountingBlock(state);
  if (block) return block;
  // Camp's preseason results and camp lines are done once the season starts.
  delete state.preseason;
  settleWaivers(state);
  const rng = new Rng(state.rngState);
  state.games = generateSchedule(state, rng);
  state.phase = "regular";
  state.week = 1;
  state.playoffs = null;
  refreshDepthCharts(state);
  const fillRng = new Rng(rng.int(1, 0x7ffffffe));
  applyCpuIrAndFill(state, fillRng);
  replenishCpuSquads(state);
  fillCpuFocus(state);
  if (state.economyVersion === 2 && state.history.length) {
    state.seasonSkills = {
      season: state.season,
      adjustments: cohortOffsets(state.teams, new Map(state.players.map(p => [p.id, p])), "rotation"),
    };
  }
  state.rngState = rng.state;
  pushLog(state, {
    season: state.season, week: 1, kind: "system",
    text: `The ${state.season} season is underway.`,
  });
  runPsychology(state);
}

/** Optional observation point after roster/active declarations, before any game or healing. */
export type RegularKickoffObserver = (state: Readonly<GameState>, games: readonly Game[]) => void;

/** Simulate every unplayed game in the current week. */
export function simulateWeek(state: GameState, onKickoff?: RegularKickoffObserver): void {
  finishPendingGame(state);
  dropCpuPlays(state);
  resolveWaivers(state);
  const rng = new Rng(state.rngState);
  // Older saves run fixed units and keep their original pre-trim order.
  if (state.economyVersion !== 2) refreshDepthCharts(state);
  // Cuts do not draw. A child stream is opened only when a club is actually
  // short, so a legal week does not move the parent RNG.
  if (trimCpuRosterSanity(state)) {
    const fillRng = new Rng(rng.int(1, 0x7ffffffe));
    fillCpuRosterShortfall(state, fillRng);
  }

  prepareCpuLineups(state);
  // Include replacements signed by the final roster trim before choosing inactives.
  if (state.economyVersion === 2) refreshDepthCharts(state);
  const games = state.games.filter(
    (g) => g.season === state.season && g.week === state.week && !g.played && g.playoffRound === null
  );

  const dressing = new Set<number>();
  for (const g of games) {
    dressing.add(g.homeId);
    dressing.add(g.awayId);
  }
  declareGamedayInactives(state, dressing);
  dressEmergencyQuarterbacks(state, dressing);
  // Read-only kickoff observation of the user's club. Zero RNG.
  observeUserAvailability(state, games);
  onKickoff?.(state, games);

  // Who was fit at kickoff, so anything that turns serious during the games can
  // be charged against the player's durability afterwards.
  const healthyBefore = healthySet(state);

  for (const g of games) {
    // A finished /play game is already the result. Do not draw it again.
    const sealed = applySealedLive(state, g.id);
    const result = sealed ?? simulateGame(state, g, rng, userSimOpts(state, g));
    g.homeScore = result.homeScore;
    g.awayScore = result.awayScore;
    g.boxScore = result.box;
    if (!g.boxScore.plays && result.plays.length) g.boxScore.plays = result.plays;
    g.played = true;
    applyGameStats(state, g);
    recordGame(state, g);
  }

  // Log the user's result prominently.
  const userGame = games.find(
    (g) => g.homeId === state.userTeamId || g.awayId === state.userTeamId
  );
  if (userGame) {
    const isHome = userGame.homeId === state.userTeamId;
    const us = isHome ? userGame.homeScore : userGame.awayScore;
    const them = isHome ? userGame.awayScore : userGame.homeScore;
    const opp = state.teams[isHome ? userGame.awayId : userGame.homeId];
    const verb = us > them ? "beat" : us < them ? "lost to" : "tied";
    pushLog(state, {
      season: state.season, week: state.week, kind: "result",
      text: `Week ${state.week}: You ${verb} ${opp.city} ${opp.name} ${us}-${them}`,
    });
  }

  // Charge new injuries once. Only injuries carried into the week heal,
  // including on a bye. IR credit below still requires a game.
  applyGameWear(state, healthyBefore, rng);
  healWeek(state, healthyBefore);
  rollWeeklyInjuries(state, games);
  const played = new Set<number>();
  for (const g of games) {
    played.add(g.homeId);
    played.add(g.awayId);
  }
  const fillRng = new Rng(rng.int(1, 0x7ffffffe));
  applyCpuIrAndFill(state, fillRng, played);
  clearInactives(state);
  clearCallSheets(state);
  clearSealedLive(state);

  // The phones stay on until the deadline, but September is quiet and the
  // deadline week is a frenzy: real in-season trades put ~3-4% of the year's
  // activity in each of weeks 1-4 and ~40% in the deadline week itself
  // (docs/nfl-reference.md §1.3b, nflverse trades.csv 2018-2025, n=128).
  // Attempt volume follows that shape; total in-season volume is unchanged.
  //
  // The whole trade block runs on a CHILD stream from one parent draw, so the
  // week's attempt count can never move the season's RNG stream — same
  // pattern as generateDraftClass, for the same reason.
  if (state.week <= TRADE_DEADLINE_WEEK) {
    const tradeRng = new Rng(rng.int(1, 0x7ffffffe));
    const d = TRADE_DEADLINE_WEEK - state.week; // weeks until the deadline
    const weight = TRADE_WEEK_WEIGHTS[Math.min(d, TRADE_WEEK_WEIGHTS.length - 1)];
    // 185 total weekly attempts across the window lands on the real ~16
    // in-season trades a year now that every in-season proposal is a player
    // deal (player deals clear ~2x as often per attempt as pick swaps did).
    runCpuTrades(state, tradeRng, Math.max(3, Math.round(185 * weight)));
    // A GM's phone follows the same calendar: an offer most weeks was noise.
    // Two can sit. The gate above is what keeps Plan Now from stopping every week.
    if (tradeRng.next() < Math.min(1, 3.6 * weight)) {
      generateUserOffers(state, tradeRng, 2);
    }
  } else if (state.week > TRADE_DEADLINE_WEEK) {
    if (state.week === TRADE_DEADLINE_WEEK + 1) {
      pushLog(state, {
        season: state.season, week: state.week, kind: "system",
        text: "The trade deadline has passed.",
      });
    }
    // A save already sitting past the deadline still has the old inbox
    // until this week is played. Drop it before anything else reads it.
    pruneStaleTradeInbox(state);
  }

  prepareCpuLineups(state);
  replenishCpuSquads(state);
  state.rngState = rng.state;
  fillCpuFocus(state);
  // College news for classes that are not this year's. Child stream only —
  // the week's parent state is already stored.
  tickFutureClasses(state);
  // Focus-list film for the user's desk. Child stream only. Empty list
  // writes a tick and no intel, and does not touch a CPU read.
  tickFocusFilm(state);
}

/**
 * Advance the franchise one step. Returns a short description of what happened
 * so the UI can surface it without re-deriving the phase.
 */
export function advance(state: GameState, onRegularKickoff?: RegularKickoffObserver): string {
  return withRosterIndex(state, () => advanceStep(state, onRegularKickoff));
}

function advanceStep(state: GameState, onRegularKickoff?: RegularKickoffObserver): string {
  switch (state.phase) {
    case "preseason": {
      return startRegularSeason(state) ?? `${state.season} season started`;
    }

    case "regular": {
      simulateWeek(state, onRegularKickoff);
      if (state.week >= REGULAR_SEASON_WEEKS) {
        if (state.economyVersion === 2)
          state.closingRoom = {season:state.season, amounts:captureCapCarryover(state)};
        state.phase = "playoffs";
        state.playoffs = initPlayoffs(state);
        state.week = 19;
        // Same rng state the first playoff Sim used to roll weather.
        ensureCurrentRoundGames(state);
        pruneStaleTradeInbox(state);
        runPsychology(state);
        return "Regular season complete — playoff field set";
      }
      state.week += 1;
      // The inbox ages even when no club made a new offer this week.
      pruneStaleTradeInbox(state);
      runPsychology(state);
      return `Week ${state.week - 1} complete`;
    }

    case "playoffs": {
      const rng = new Rng(state.rngState);
      const before = state.playoffs?.round;
      simulatePlayoffRound(state, rng);
      state.rngState = rng.state;

      if (state.playoffs?.complete) {
        state.phase = "offseason-recap";
        pruneStaleTradeInbox(state);
        return "Champion crowned";
      }
      state.week += 1;
      // Next round's weather uses the rng state just saved, which is
      // what the following Sim would have rolled at kickoff.
      ensureCurrentRoundGames(state);
      runPsychology(state);
      return `${before} round complete`;
    }

    default:
      // Offseason phases are driven by lib/core/offseason.
      return "";
  }
}

/** Games for a given week, sorted so the user's game is first. */
export function weekGames(state: GameState, week = state.week) {
  return state.games
    .filter((g) => g.season === state.season && g.week === week)
    .sort((a, b) => {
      const aUser = a.homeId === state.userTeamId || a.awayId === state.userTeamId ? 0 : 1;
      const bUser = b.homeId === state.userTeamId || b.awayId === state.userTeamId ? 0 : 1;
      return aUser - bUser || a.id - b.id;
    });
}

export function userNextGame(state: GameState) {
  return state.games.find(
    (g) =>
      g.season === state.season &&
      !g.played &&
      (g.homeId === state.userTeamId || g.awayId === state.userTeamId)
  );
}

export function isOnBye(state: GameState, teamId: number, week = state.week): boolean {
  if (state.phase !== "regular") return false;
  return !state.games.some(
    (g) => g.season === state.season && g.week === week && (g.homeId === teamId || g.awayId === teamId)
  );
}

export function injuredPlayers(state: GameState, teamId: number): Player[] {
  return state.players
    .filter((p) => p.teamId === teamId && p.injuryWeeks > 0 && !p.retired && p.status !== "ir" && p.status !== "ps")
    .sort((a, b) => b.injuryWeeks - a.injuryWeeks);
}

function applyCpuIrAndFill(state: GameState, rng: Rng, played?: Set<number>): void {
  // Only players already on IR at kickoff can earn credit for this game.
  if (played) tickIrGames(state, played);
  autoDesignateIr(state);
  // Child stream: signing must not move the week's parent draws (trades, next week).
  fillCpuIrReplacements(state, rng);
  autoActivateFromIr(state, (teamId) => freeActiveSlot(state, teamId));
  if (trimCpuRosterSanity(state)) fillCpuRosterShortfall(state, rng);
  coverCpuCapInSeason(state, rng);
  prepareCpuLineups(state);
}
