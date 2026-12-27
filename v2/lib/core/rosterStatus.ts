import { recordDeparture } from "./cash";
import { postCharge } from "./accounting";
import {
  ACCRUED_SEASON_GAMES, Contract, GameState, IR_MIN_GAMES, IR_RETURN_DESIGNATIONS, REGULAR_SEASON_WEEKS, STARTERS, LEAGUE_MINIMUM, PRACTICE_SQUAD_LIMIT,
  PRACTICE_SQUAD_SALARY, PRACTICE_SQUAD_VETERAN_SALARY, PRACTICE_SQUAD_VETERAN_SLOTS, PS_ELEVATIONS_PER_PLAYER, Player,
  rosterLimit,
} from "./types";
import {
  departureBonus, capHit, deadMoney, irCount, isActiveRoster, practiceSquadCount, rosterCount, settlePaidWeeks,
  startContractNow, teamCap,
} from "./select";
import { playerById, teamPool } from "./rosterIndex";
import { pushLog } from "./news";

export interface RosterMoveResult {
  ok: boolean;
  reason?: string;
}

export function irReturnsRemaining(state: GameState, teamId: number): number {
  return Math.max(0, IR_RETURN_DESIGNATIONS - (state.teams[teamId]?.irReturnsUsed ?? 0));
}

export function elevationsLeft(p: Player): number {
  return Math.max(0, PS_ELEVATIONS_PER_PLAYER - (p.psElevations ?? 0));
}

export function canDesignateIr(p: Player): boolean {
  return p.teamId !== null && !p.retired && !p.prospect && isActiveRoster(p) && p.injuryWeeks >= IR_MIN_GAMES;
}

export function canActivateFromIr(state: GameState, p: Player): boolean {
  return irActivationBlock(state, p) === null;
}

/**
 * True when this return is an in-season one: it needs the 4-game minimum and
 * spends one of the year's return designations. A healed stint carried over
 * from a prior league year returns in the offseason (or in a preseason that
 * did not place him) without either.
 */
function irReturnIsInSeason(state: GameState, p: Player): boolean {
  if (state.phase === "regular" || state.phase === "playoffs") return true;
  return state.phase === "preseason" && p.irSeason === state.season;
}

/** Why this IR player cannot be activated now, or null when he can. */
export function irActivationBlock(state: GameState, p: Player): string | null {
  if (p.teamId === null || p.status !== "ir" || p.retired || p.prospect) return "Player is not on IR.";
  if (p.injuryWeeks > 0) return "Still injured — cannot activate yet.";
  const inSeason = irReturnIsInSeason(state, p);
  if (inSeason && (p.irGames ?? 0) < IR_MIN_GAMES) {
    return `Must miss ${IR_MIN_GAMES} games on IR before returning.`;
  }
  if (inSeason && irReturnsRemaining(state, p.teamId) <= 0) {
    return "No IR return designations left this season.";
  }
  const hold = rosterLimit(state.phase);
  if (rosterCount(state, p.teamId) >= hold) return `No open ${hold}-man roster slot — release a player first.`;
  return null;
}

export function canPlaceOnPs(state: GameState, p: Player): boolean {
  return (
    p.teamId !== null &&
    !p.retired &&
    !p.prospect &&
    isActiveRoster(p) &&
    practiceSquadCount(state, p.teamId) < PRACTICE_SQUAD_LIMIT
  );
}

export function canElevateFromPs(state: GameState, p: Player): boolean {
  if (p.teamId === null || p.status !== "ps") return false;
  if (elevationsLeft(p) <= 0) return false;
  return rosterCount(state, p.teamId) < rosterLimit(state.phase);
}

/**
 * A practice-squad deal: one year at the practice-squad rate, no bonus.
 * Every other deal pays at least the league minimum in every year
 * (`makeContract`), so the rate itself marks it.
 */
export function isPracticeSquadContract(c: Contract | null | undefined): boolean {
  return !!c && c.years === 1 && c.signingBonus === 0 && (c.baseSalary[0] ?? 0) < LEAGUE_MINIMUM;
}

/**
 * Accrued seasons, as the sim can read them: regular-season lines with
 * `ACCRUED_SEASON_GAMES` or more games (2020 CBA Article 8: six games on
 * full-pay status; games played is a lower bound). A man who entered through
 * a draft class has every season on file. A generated veteran's years before
 * he was on file (`yearsPro` past his lines) count as accrued. No draw.
 */
export function accruedSeasons(p: Player): number {
  const played = p.stats.filter((s) => s.games >= ACCRUED_SEASON_GAMES).length;
  if (p.draftClassSeason != null) return played;
  return played + Math.max(0, p.yearsPro - p.stats.length);
}

/** 3+ accrued seasons: the squad's veteran tier and its capped slots. */
export function practiceSquadVeteran(p: Player): boolean {
  return accruedSeasons(p) >= 3;
}

/**
 * Whether a man can join this club's practice squad (2020 CBA Article 33 as
 * the league runs it now, `docs/nfl-reference.md` §4): 2 or fewer accrued
 * seasons, or one of the club's `PRACTICE_SQUAD_VETERAN_SLOTS` veterans.
 * Squad size is checked separately. No draw.
 */
export function practiceSquadEligible(state: GameState, p: Player, teamId: number): boolean {
  if (!practiceSquadVeteran(p)) return true;
  let vets = 0;
  for (const q of state.players) {
    if (q.teamId === teamId && q.status === "ps" && q.id !== p.id && practiceSquadVeteran(q)) vets++;
  }
  return vets < PRACTICE_SQUAD_VETERAN_SLOTS;
}

/**
 * A practice-squad contract signed now: the standard rate, or the veteran
 * floor for a man with 3+ accrued seasons (`PRACTICE_SQUAD_SALARY`,
 * `PRACTICE_SQUAD_VETERAN_SALARY`, nfl-reference §4).
 */
export function practiceSquadContract(state: GameState, p?: Player): Contract {
  const pay = p && practiceSquadVeteran(p) ? PRACTICE_SQUAD_VETERAN_SALARY : PRACTICE_SQUAD_SALARY;
  return startContractNow(state, {
    years: 1, yearsRemaining: 1, baseSalary: [pay], signingBonus: 0,
    bonusProrationYears: 0, signedSeason: state.season, guaranteedYears: 0, apy: pay,
  });
}

/**
 * Park a man on the practice squad the way the league does it: his old deal
 * is released (whatever is left of it that the club still owes lands as dead
 * money, as a release would book it) and he signs a practice-squad contract.
 * Playtest 3: CPU stashes and the user's Place on PS used to keep the full
 * contract. Returns the dead money booked.
 */
export function signPracticeSquadContract(
  state: GameState, p: Player, teamId: number, fromActive = true,
): number {
  if (isPracticeSquadContract(p.contract)) return 0;
  // Straight from the 53, the weeks he was paid at his old rate stay booked.
  // Off waivers they were settled at the cut.
  if (p.contract && fromActive) settlePaidWeeks(state, p, teamId);
  if (p.contract && fromActive) recordDeparture(state,teamId,p.contract);
  const split = departureBonus(state,p.contract);
  const dead = deadMoney(p.contract) - split.deferred;
  if (state.economyVersion === 2) {
    const t = state.teams[teamId];
    t.guaranteesPaid = (t.guaranteesPaid ?? 0) + dead - split.now;
    postCharge(state,teamId,"rollover",split.deferred,p.id,"practice");
  }
  if (dead > 0) postCharge(state,teamId,"dead",dead,p.id,"practice");
  p.contract = practiceSquadContract(state, p);
  return dead;
}

/**
 * Off the practice squad and onto the 53: an active deal at the league
 * minimum for the same league year. Without the club's state the weeks he
 * already spent on the squad are not split out; `promoteFromPracticeSquad`
 * does that where the caller has it.
 */
function activeFromPracticeSquad(c: Contract): Contract {
  return { ...c, baseSalary: [LEAGUE_MINIMUM], apy: LEAGUE_MINIMUM };
}

/**
 * What moving him up from the squad adds to the club's cap this year: the
 * minimum for the weeks left, less what the squad deal charges. Zero for a
 * man on any other deal.
 */
export function promotionCost(state: GameState, p: Player): number {
  if (p.status !== "ps" || !isPracticeSquadContract(p.contract)) return 0;
  // Both from this week on: the squad weeks already paid stay booked either way.
  const squad = startContractNow(state, { ...p.contract!, weeksBefore: undefined });
  const active = startContractNow(state, activeFromPracticeSquad({ ...p.contract!, weeksBefore: undefined }));
  return Math.max(0, capHit(active) - capHit(squad));
}

/** Elevation, or any move up from the squad with the state at hand. */
export function promoteFromPracticeSquad(state: GameState, p: Player): void {
  if (p.status !== "ps" || p.teamId === null || !isPracticeSquadContract(p.contract)) return;
  settlePaidWeeks(state, p, p.teamId);
  p.contract = startContractNow(state, activeFromPracticeSquad(p.contract!));
}

export function clearRosterSlot(p: Player): void {
  // Leaving the squad by any route (released, claimed, folded at the cut)
  // ends the practice-squad deal: on a roster he is paid at least the minimum.
  if (p.status === "ps" && isPracticeSquadContract(p.contract)) p.contract = activeFromPracticeSquad(p.contract!);
  delete p.status;
  delete p.irGames;
  delete p.irSeason;
}

export function designateIr(state: GameState, playerId: number): RosterMoveResult {
  const p = playerById(state, playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (!canDesignateIr(p)) {
    return { ok: false, reason: "Only an injured active player out at least 4 weeks can go on IR." };
  }
  const teamId = p.teamId!;
  p.status = "ir";
  p.irGames = 0;
  p.irSeason = state.season;
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} placed ${p.firstName} ${p.lastName} (${p.pos}) on injured reserve`,
  });
  return { ok: true };
}

export function activateFromIr(state: GameState, playerId: number): RosterMoveResult {
  const p = playerById(state, playerId);
  if (!p) return { ok: false, reason: "No such player" };
  const reason = irActivationBlock(state, p);
  if (reason) return { ok: false, reason };
  const teamId = p.teamId!;
  const t = state.teams[teamId];
  if (irReturnIsInSeason(state, p)) t.irReturnsUsed = (t.irReturnsUsed ?? 0) + 1;
  clearRosterSlot(p);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${t.abbr} activated ${p.firstName} ${p.lastName} (${p.pos}) from injured reserve`,
  });
  return { ok: true };
}

export function placeOnPs(state: GameState, playerId: number): RosterMoveResult {
  const p = playerById(state, playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.teamId === null || p.retired || p.prospect) {
    return { ok: false, reason: "Player is not on a roster." };
  }
  if (!isActiveRoster(p)) return { ok: false, reason: "Player is not on the active roster." };
  if (practiceSquadCount(state, p.teamId) >= PRACTICE_SQUAD_LIMIT) {
    return { ok: false, reason: `Practice squad is full (${PRACTICE_SQUAD_LIMIT}).` };
  }
  const teamId = p.teamId;
  p.status = "ps";
  delete p.irGames;
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} placed ${p.firstName} ${p.lastName} (${p.pos}) on the practice squad`,
  });
  return { ok: true };
}

export function elevateFromPs(state: GameState, playerId: number): RosterMoveResult {
  const p = playerById(state, playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.status !== "ps" || p.teamId === null) {
    return { ok: false, reason: "Player is not on the practice squad." };
  }
  if (elevationsLeft(p) <= 0) {
    return { ok: false, reason: `Already elevated ${PS_ELEVATIONS_PER_PLAYER} times this season.` };
  }
  const hold = rosterLimit(state.phase);
  if (rosterCount(state, p.teamId) >= hold) {
    return { ok: false, reason: `No open ${hold}-man roster slot.` };
  }
  // On the 53 he is paid at least the minimum; that raise has to fit.
  const cost = promotionCost(state, p);
  if (cost > 0 && cost > teamCap(state, p.teamId).space) {
    return { ok: false, reason: "Not enough cap space to pay him the minimum on the 53." };
  }
  const teamId = p.teamId;
  p.psElevations = (p.psElevations ?? 0) + 1;
  promoteFromPracticeSquad(state, p);
  clearRosterSlot(p);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} elevated ${p.firstName} ${p.lastName} (${p.pos}) from the practice squad`,
  });
  return { ok: true };
}

/** Last year's PS compete for the 53; leftovers are re-stashed at cutdown. */
export function foldPracticeSquad(state: GameState, teamId: number): void {
  for (const p of state.players) {
    if (p.teamId === teamId && p.status === "ps") {
      // Back in camp competing for the 53, on an active deal. One cut again
      // clears waivers and, if he is stashed, signs a new squad deal.
      promoteFromPracticeSquad(state, p);
      delete p.status;
      delete p.irGames;
    }
  }
}

export function resetSeasonRosterFlags(state: GameState): void {
  for (const t of state.teams) delete t.irReturnsUsed;
  for (const p of state.players) {
    if (p.psElevations) delete p.psElevations;
  }
}

/** Credit a missed game to every IR player whose club played. */
export function tickIrGames(state: GameState, teamIds: Iterable<number>): void {
  const played = new Set(teamIds);
  for (const p of state.players) {
    if (p.status !== "ir" || p.teamId === null || !played.has(p.teamId)) continue;
    p.irGames = (p.irGames ?? 0) + 1;
  }
}

// A short absence can cost more on IR when a bye falls inside the
// four-game minimum. Count likely returns before committing another slot.
function needsIrSlot(state: GameState, p: Player): boolean {
  const id = p.teamId!;
  const weeksLeft = Math.max(0, REGULAR_SEASON_WEEKS - state.week) + 4;
  if (p.injuryWeeks >= weeksLeft || state.phase === "playoffs") return true;
  let cover = 0, pending = 0, injured = 0, better = 0;
  for (const other of teamPool(state, id)) {
    if (other.teamId !== id || other.retired || other.prospect || other === p) continue;
    if (other.status === "ir" && other.injuryWeeks < weeksLeft) pending++;
    if (!isActiveRoster(other)) continue;
    if (other.injuryWeeks > 0) injured++;
    if (other.pos !== p.pos) continue;
    if (other.ovr > p.ovr) better++;
    if (!other.injuryWeeks) cover++;
  }
  const starter = better < STARTERS[p.pos];
  const depleted = cover < STARTERS[p.pos];
  const uncommitted = irReturnsRemaining(state, id) - pending;
  // Keep a route back for a starter. A long-term reserve may still
  // need to give up his spot when all eight returns are spoken for.
  if (uncommitted <= 0) return !starter && (p.injuryWeeks >= 8 || depleted);
  if (depleted) return true;
  if (p.injuryWeeks === IR_MIN_GAMES) {
    if (starter || injured < 2 || uncommitted <= 1) return false;
    // Healing runs through byes. Only commit a covered reserve if the
    // next four calendar weeks actually contain four team games.
    return state.games.filter(g => g.season === state.season && !g.played &&
      g.week >= state.week && g.week <= state.week + IR_MIN_GAMES &&
      (g.homeId === id || g.awayId === id)).length === IR_MIN_GAMES;
  }
  return p.injuryWeeks >= 6 || uncommitted > 1;
}

export function autoDesignateIr(state: GameState): void {
  if (state.phase !== "regular" && state.phase !== "playoffs") return;
  for (const p of state.players) {
    if (p.teamId === null || p.teamId === state.userTeamId) continue;
    if (!canDesignateIr(p) || !needsIrSlot(state, p)) continue;
    designateIr(state, p.id);
  }
}

/**
 * CPU return: healthy, 4 games served, designation left. Caller must free
 * a 53 slot first when the club is already full.
 */
export function autoActivateFromIr(state: GameState, freeSlot: (teamId: number) => boolean): void {
  if (state.phase !== "regular" && state.phase !== "playoffs") return;
  const candidates = state.players.filter(p => p.teamId !== null && p.teamId !== state.userTeamId &&
    p.status === "ir" && !p.retired && !p.prospect && (p.irGames ?? 0) >= IR_MIN_GAMES && !p.injuryWeeks);
  candidates.sort((a, b) => b.ovr - a.ovr || a.id - b.id);
  for (const p of candidates) {
    if (p.teamId === null) continue;
    const left = irReturnsRemaining(state, p.teamId);
    if (!left) continue;
    // Reserve scarce designations for better players close to clearance.
    if (left <= 2 && state.phase === "regular" && state.week < REGULAR_SEASON_WEEKS) {
      const waiting = teamPool(state, p.teamId).filter(q => q.teamId === p.teamId &&
        q.status === "ir" && q.ovr > p.ovr && q.injuryWeeks <= IR_MIN_GAMES);
      if (waiting.length >= left) continue;
    }
    const hold = rosterLimit(state.phase);
    if (rosterCount(state, p.teamId) >= hold && !freeSlot(p.teamId)) continue;
    activateFromIr(state, p.id);
  }
}

export function rosterSlotLabel(p: Player): string {
  if (p.status === "ir") return "IR";
  if (p.status === "ps") return "PS";
  if (p.status === "future") return "Reserve/future";
  return "Active";
}

export { irCount, practiceSquadCount };
