import { commissioner, factor } from "./difficulty";
import { fillVacatedCpuChairs } from "./coaches";
import { teamOutlook, type Posture } from "./frontOffice";
import { runCpuFranchiseTags } from "./offseason/contracts";
import { makeCoachName } from "./names";
import { dedupeOwnerAndCoachNames } from "./peopleNames";
import { Rng, clamp } from "./rng";
import { ForcedMove, GameState, GAMES_PER_TEAM, Owner } from "./types";
import { computeRecords, startSeason } from "./select";
import { pushLog } from "./news";

/**
 * Club owners. Patience is generated once on a child stream keyed
 * (seed, season, week, 'owner'). The firing rule is a pure function of
 * the last two seasons under this coach, the locked win target, and
 * patience — no draws, no parent stream.
 *
 * Owners judge a coach on his last two seasons, weighted 60/40, against
 * a bar of 8.5 / 7.5 / 7.0 wins by expectation, moved by patience.
 * One-and-done only at four wins or fewer, and not when that season's
 * expected wins are the rebuild target. A winning season, or a gain of
 * three or more wins on the year before, is not a fire. An expiring
 * coach within a win of the bar is not renewed when that keep does not
 * apply (that clause lives on the coach tick).
 */

export const OWNER_PATIENCE = { lo: 0.35, hi: 0.80, mean: 0.55, sd: 0.12 } as const;

/** Wins the owner is paying this GM to produce, by `teamOutlook` posture. */
export const OWNER_WIN_TARGET: Record<Posture, number> = {
  contend: 10,
  retool: 8,
  rebuild: 6,
};

/**
 * The two-season weighted rule starts at this many completed seasons.
 * A shorter tenure is the one-and-done clause: one season fires only at
 * four wins or fewer, with the same patience shift as the bar.
 */
export const OWNER_MIN_SEASONS = 2;

/** One-and-done line before the patience shift. */
export const OWNER_ONE_AND_DONE_WINS = 4;

/** Typical patience. The bar moves by `4 × (patience − this)`. */
export const TYPICAL_PATIENCE = OWNER_PATIENCE.mean;

/**
 * Card words, one standard deviation off {@link TYPICAL_PATIENCE}.
 * The bar uses that same centre. Rounded to the hundredth the card
 * prints, so the word and the Patience stat share one cut.
 */
export const PATIENCE_PATIENT_AT = Math.round((TYPICAL_PATIENCE + OWNER_PATIENCE.sd) * 100) / 100;
export const PATIENCE_IMPATIENT_AT = Math.round((TYPICAL_PATIENCE - OWNER_PATIENCE.sd) * 100) / 100;

export function patienceWord(patience: number): "patient" | "typical" | "impatient" {
  if (patience >= PATIENCE_PATIENT_AT) return "patient";
  if (patience <= PATIENCE_IMPATIENT_AT) return "impatient";
  return "typical";
}

/** Ends of the Patience stat. Same cuts as {@link patienceWord}. */
export function patienceScaleLabel(): string {
  return `≤${PATIENCE_IMPATIENT_AT.toFixed(2)} impatient · ≥${PATIENCE_PATIENT_AT.toFixed(2)} patient`;
}

export function ownerChildRng(state: GameState): Rng {
  let h = state.seed >>> 0;
  h = Math.imul(h ^ state.season, 0x9e3779b9);
  h = Math.imul(h ^ (state.week + 1), 0x85ebca6b);
  const tag = "owner";
  for (let i = 0; i < tag.length; i++) h = Math.imul(h ^ tag.charCodeAt(i), 0xc2b2ae35);
  return new Rng((h >>> 0) || 0x9e3779b9);
}

export function ensureOwners(state: GameState): void {
  const rng = ownerChildRng(state);
  const hired = startSeason(state);
  for (const team of state.teams) {
    if (!team.owner) {
      team.owner = {
        name: makeCoachName(rng),
        patience: clamp(
          rng.normal(OWNER_PATIENCE.mean, OWNER_PATIENCE.sd),
          OWNER_PATIENCE.lo,
          OWNER_PATIENCE.hi,
        ),
      };
    }
    if (team.gmHiredSeason == null) team.gmHiredSeason = hired;
  }
  dedupeOwnerAndCoachNames(state);
}

export function gmHiredSeasonOf(state: GameState, teamId: number): number {
  return state.teams[teamId]?.gmHiredSeason ?? startSeason(state);
}

export function seasonsWithGm(state: GameState, teamId: number): number {
  const hired = gmHiredSeasonOf(state, teamId);
  return state.history.filter((h) => h.season >= hired).length;
}

export function isPendingForcedMove(state: GameState): boolean {
  return !!state.forcedMove && !state.forcedMove.resolved;
}

export type OwnerSeat = "safe" | "watched" | "hot" | "fired";

export interface OwnerJobView {
  owner: Owner;
  posture: Posture;
  expectedWins: number;
  recentWins: number | null;
  seasonsWithGm: number;
  margin: number;
  bar: number;
  weightedWins: number;
  firingEnabled: boolean;
  wouldFire: boolean;
  seat: OwnerSeat;
  line: string;
}

export interface OwnerJudgment {
  margin: number;
  bar: number;
  weightedWins: number;
  wouldFire: boolean;
  seat: OwnerSeat;
  seasons: number;
  rebuildRunway: boolean;
  /**
   * Newest season is a winning season, or it gained 3 or more wins on
   * the season before it. Either one blocks a fire.
   */
  recordKeep: boolean;
}

/**
 * Bar in wins. Expectation picks 8.5 / 7.5 / 7.0. Patience moves it by
 * `−4 × (patience − 0.55)`. A coach hired into a rebuild gets 1.0 off
 * at the two-year review only (`rebuildRunway`).
 */
export function ownerBar(expectedWins: number, patience: number, rebuildRunway: boolean): number {
  const base =
    expectedWins >= OWNER_WIN_TARGET.contend ? 8.5 :
    expectedWins >= OWNER_WIN_TARGET.retool ? 7.5 :
    7.0;
  const bar = base - 4 * (patience - TYPICAL_PATIENCE);
  return rebuildRunway ? bar - 1 : bar;
}

/** 60% of the newest season, 40% of the one before. A single season is itself. */
export function weightedWins(tenureSeasons: readonly number[]): number {
  const n = tenureSeasons.length;
  if (n === 0) return 0;
  if (n === 1) return tenureSeasons[0];
  const newer = tenureSeasons[n - 1];
  const older = tenureSeasons[n - 2];
  return newer * 0.6 + older * 0.4;
}

function oneAndDoneBar(patience: number): number {
  return OWNER_ONE_AND_DONE_WINS - 4 * (patience - TYPICAL_PATIENCE);
}

/**
 * More wins than losses in a 17-game year. Ties count half a win, the
 * same figure the bar uses, so 9-8 keeps the chair and 8-8-1 (8.5) does not.
 */
function isWinningSeason(wins: number): boolean {
  return wins > GAMES_PER_TEAM / 2;
}

/**
 * Matt SIGNED 2026-10-09. No fire after a winning season, or after the
 * newest season gained 3 or more wins on the year before. That year is
 * the prior season under this coach. A single season has no year before,
 * so only the winning-season clause can apply.
 */
function recordKeepsJob(tenureSeasons: readonly number[]): boolean {
  const n = tenureSeasons.length;
  if (n === 0) return false;
  const newest = tenureSeasons[n - 1];
  if (isWinningSeason(newest)) return true;
  if (n < 2) return false;
  return newest - tenureSeasons[n - 2] >= 3;
}

function seatFor(margin: number): OwnerSeat {
  if (margin <= 0) return "fired";
  if (margin <= 1) return "hot";
  if (margin <= 2.5) return "watched";
  return "safe";
}

/**
 * Pure firing read. `tenureSeasons` is wins (ties as half) oldest-first,
 * only seasons under this coach or GM. `expectedWins` is parallel; the
 * bar uses the newest. Rebuild runway applies only when the tenure is
 * exactly two seasons and the first of them was a rebuild target.
 * A single season whose expected wins are the rebuild target does not
 * fire (Matt SIGNED 2026-10-09). A winning season, or a gain of 3 or
 * more wins on the year before, does not fire either (Matt SIGNED
 * 2026-10-09).
 */
export function ownerJudgment(
  patience: number,
  tenureSeasons: readonly number[],
  expectedWins: readonly number[],
  firingEnabled: boolean,
): OwnerJudgment {
  const seasons = tenureSeasons.length;
  if (seasons < OWNER_MIN_SEASONS) {
    const bar = oneAndDoneBar(patience);
    if (seasons === 0) {
      return {
        margin: 0,
        bar,
        weightedWins: 0,
        wouldFire: false,
        seat: "safe",
        seasons: 0,
        rebuildRunway: false,
        recordKeep: false,
      };
    }
    const w = weightedWins(tenureSeasons);
    const margin = w - bar;
    const seasonExpected = expectedWins.length
      ? expectedWins[Math.min(expectedWins.length, seasons) - 1]
      : undefined;
    // Rebuild target (6): the one-and-done clause does not fire.
    const rebuildSeason = seasonExpected === OWNER_WIN_TARGET.rebuild;
    const recordKeep = recordKeepsJob(tenureSeasons);
    return {
      margin,
      bar,
      weightedWins: w,
      wouldFire: firingEnabled && margin <= 0 && !rebuildSeason && !recordKeep,
      seat: seatFor(margin),
      seasons,
      rebuildRunway: false,
      recordKeep,
    };
  }

  const newest = expectedWins.length
    ? expectedWins[Math.min(expectedWins.length, seasons) - 1]
    : OWNER_WIN_TARGET.retool;
  const rebuildRunway = seasons === 2 && expectedWins[0] === OWNER_WIN_TARGET.rebuild;
  const bar = ownerBar(newest, patience, rebuildRunway);
  const w = weightedWins(tenureSeasons);
  const margin = w - bar;
  const recordKeep = recordKeepsJob(tenureSeasons);
  return {
    margin,
    bar,
    weightedWins: w,
    wouldFire: firingEnabled && margin <= 0 && !recordKeep,
    seat: seatFor(margin),
    seasons,
    rebuildRunway,
    recordKeep,
  };
}

interface TenureRow {
  season: number;
  wins: number;
  expectedWins: number;
}

/** Completed seasons at or after `sinceSeason`, oldest first. */
export function tenureRows(state: GameState, teamId: number, sinceSeason: number): TenureRow[] {
  const fallback = OWNER_WIN_TARGET[teamOutlook(state, teamId).posture];
  const rows: TenureRow[] = [];
  for (const year of state.history) {
    if (year.season < sinceSeason) continue;
    const row = year.standings.find((r) => r.teamId === teamId);
    if (!row) continue;
    rows.push({
      season: year.season,
      wins: row.w + row.t * 0.5,
      expectedWins: row.expectedWins ?? fallback,
    });
  }
  rows.sort((a, b) => a.season - b.season);
  return rows;
}

/**
 * The card counts the season on the standings right now: regular season,
 * playoffs, and Season Review. Continue archives that table and then
 * judges it. `tenureRows` stays history-only — the sim fires from the
 * archive, and a second copy of the year would change the verdict.
 *
 * A regular-season 0-0, before this club has a result, is not that
 * table. Playoffs and Season Review are the finished year, so they
 * count even a club with no result.
 */
function liveSeasonRow(state: GameState, teamId: number): TenureRow | null {
  if (
    state.phase !== "regular" &&
    state.phase !== "playoffs" &&
    state.phase !== "offseason-recap"
  ) {
    return null;
  }
  const rec = computeRecords(state, state.season).get(teamId);
  if (!rec) return null;
  const played = rec.w + rec.l + rec.t;
  if (state.phase === "regular" && played === 0) return null;
  const fallback = OWNER_WIN_TARGET[teamOutlook(state, teamId).posture];
  return {
    season: state.season,
    wins: rec.w + rec.t * 0.5,
    expectedWins: state.teams[teamId]?.seasonExpectedWins ?? fallback,
  };
}

function viewRows(state: GameState, teamId: number, sinceSeason: number): TenureRow[] {
  const rows = tenureRows(state, teamId, sinceSeason);
  if (state.season < sinceSeason) return rows;
  if (rows.some((r) => r.season === state.season)) return rows;
  const live = liveSeasonRow(state, teamId);
  if (!live) return rows;
  rows.push(live);
  return rows;
}

/**
 * The margin band still says fired when a keep blocks the fire. The
 * pill follows the verdict. Firing off keeps the margin band — the
 * pill does not print it.
 */
function viewSeat(judged: OwnerJudgment, firingEnabled: boolean): OwnerSeat {
  if (!firingEnabled) return judged.seat;
  if (judged.wouldFire) return "fired";
  if (judged.seat === "fired") return "hot";
  return judged.seat;
}

function postureOf(expected: number): Posture {
  if (expected >= OWNER_WIN_TARGET.contend) return "contend";
  if (expected >= OWNER_WIN_TARGET.retool) return "retool";
  return "rebuild";
}

/**
 * Lock this year's win target from the preseason outlook. Call when
 * `phase` is preseason and this year's games are not on the state yet,
 * so `teamOutlook` reads last year's archived record.
 */
export function stampSeasonExpectedWins(state: GameState): void {
  for (const team of state.teams) {
    team.seasonExpectedWins = projectedTarget(state,team.id,state.season);
  }
}

function projectedTarget(state: GameState, id: number, season: number) {
  const team = state.teams[id];
  const base = OWNER_WIN_TARGET[teamOutlook(state,id).posture];
  if (id !== state.userTeamId || (state.settings?.difficulty?.owner ?? 0) < 2 || commissioner(state)) return base;
  if (team.forcedRebuildUntil != null && season <= team.forcedRebuildUntil) return OWNER_WIN_TARGET.rebuild;
  const last = state.history.find(h => h.season === season - 1);
  const record = last?.standings.find(r => r.teamId === id);
  if (!last || !record) return base;
  const sustained = record.w >= 12 && state.history.some(h =>
    h.season >= season - 3 && h.season < season - 1 && h.standings.some(r => r.teamId === id && r.w >= 12));
  const floor = sustained ? 11 : last.championId === id || record.w >= 11 ? OWNER_WIN_TARGET.contend :
    record.w >= 9 ? OWNER_WIN_TARGET.retool : 0;
  return Math.max(base,floor);
}

/** The live season target and the latest season judged can differ at 0-0. */
export function ownerSeasonGoal(state: GameState, teamId: number) {
  if (state.settings?.difficulty && state.phase.startsWith("offseason-") && state.phase !== "offseason-recap") {
    const expectedWins = projectedTarget(state,teamId,state.season+1);
    return {expectedWins,posture:postureOf(expectedWins)};
  }
  const team = state.teams[teamId];
  const forced = team.forcedRebuildUntil != null && state.season <= team.forcedRebuildUntil;
  const expectedWins = forced ? OWNER_WIN_TARGET.rebuild
    : team.seasonExpectedWins ?? OWNER_WIN_TARGET[teamOutlook(state,teamId).posture];
  return { expectedWins, posture: postureOf(expectedWins) };
}

/** The inbox and Staff must use the same effective patience. */
export function effectivePatience(state: GameState, teamId: number, patience: number) {
  const modifier = teamId === state.userTeamId ? factor(state, "owner") : 0;
  return Math.max(0, Math.min(1, patience + modifier));
}

export function ownerJobView(state: GameState, teamId: number): OwnerJobView | null {
  const team = state.teams[teamId];
  if (!team?.owner) return null;
  const rows = viewRows(state, teamId, gmHiredSeasonOf(state, teamId));
  const user = teamId === state.userTeamId;
  const firingEnabled = (state.settings?.firingEnabled ?? true) && !(user && commissioner(state));
  const patience = effectivePatience(state, teamId, team.owner.patience);
  const judged = ownerJudgment(
    patience,
    rows.map((r) => r.wins),
    rows.map((r) => r.expectedWins),
    firingEnabled,
  );
  const expectedWins = rows.length
    ? rows[rows.length - 1].expectedWins
    : ownerSeasonGoal(state, teamId).expectedWins;
  const posture = postureOf(expectedWins);
  const recentWins = rows.length ? rows[rows.length - 1].wins : null;

  const word = patienceWord(patience);
  const counted =
    judged.seasons === 0
      ? "No completed season is being counted yet."
      : judged.seasons === 1
        ? "He is counting this season alone."
        : "He is counting the last two seasons, weighted 60/40.";
  const runway = judged.rebuildRunway ? " Hired into a rebuild, so the bar is a win lower." : "";
  const keep =
    firingEnabled && judged.recordKeep && judged.margin <= 0
      ? " A winning season, or three more wins than the year before, keeps the chair."
      : "";

  let line: string;
  if (!firingEnabled) {
    line = `Firing is off — the chair is guaranteed, whatever the record. ${counted}`;
  } else if (judged.wouldFire) {
    line = `${team.owner.name} has seen enough. ${counted}${runway} The season is over — take an open chair or retire the save.`;
  } else if (judged.seasons < OWNER_MIN_SEASONS) {
    // Rebuild target: ownerJudgment does not apply the one-and-done clause.
    const oneAndDone = expectedWins === OWNER_WIN_TARGET.rebuild
      ? "There is no one-and-done."
      : `One-and-done is ${judged.bar.toFixed(1)} wins or fewer.`;
    line = `${team.owner.name} is ${word}. ${counted} ${oneAndDone}${keep}`;
  } else {
    line = `${team.owner.name} is ${word}. ${counted} The bar is ${judged.bar.toFixed(1)}.${runway}${keep}`;
  }

  return {
    owner: { ...team.owner, patience },
    posture,
    expectedWins,
    recentWins,
    seasonsWithGm: judged.seasons,
    margin: judged.margin,
    bar: judged.bar,
    weightedWins: judged.weightedWins,
    firingEnabled,
    wouldFire: judged.wouldFire,
    seat: viewSeat(judged, firingEnabled),
    line,
  };
}

function nextSeasonCoaching(state: GameState): number {
  if (
    state.phase === "offseason-recap" ||
    state.phase === "offseason-tag" ||
    state.phase === "offseason-fa" ||
    state.phase === "offseason-draft"
  ) {
    return state.season + 1;
  }
  return state.season;
}

function worstCpuChairs(state: GameState, n: number): number[] {
  const rows = state.history[state.history.length - 1]?.standings ?? [];
  return rows
    .filter((r) => r.teamId !== state.userTeamId)
    .slice()
    .sort((a, b) => (a.w + a.t * 0.5) - (b.w + b.t * 0.5) || a.teamId - b.teamId)
    .slice(0, n)
    .map((r) => r.teamId);
}

/** CPU clubs whose owner would have fired that GM — open chairs for a forced move. */
export function openGmChairs(state: GameState): number[] {
  const chairs: number[] = [];
  for (const team of state.teams) {
    if (team.id === state.userTeamId) continue;
    const job = ownerJobView(state, team.id);
    if (job?.wouldFire) chairs.push(team.id);
  }
  if (chairs.length > 0) return chairs.sort((a, b) => a - b);
  return worstCpuChairs(state, 3);
}

/**
 * After recap history is written: if the user's owner has had enough,
 * end the season for the user and offer open CPU chairs. Not game over.
 * Same `wouldFire` as a CPU head coach in term.
 */
export function applyUserGmFiring(state: GameState): ForcedMove | null {
  if (isPendingForcedMove(state)) return state.forcedMove ?? null;
  const job = ownerJobView(state, state.userTeamId);
  if (!job?.wouldFire) return null;
  const from = state.teams[state.userTeamId];
  const openChairs = openGmChairs(state);
  state.forcedMove = {
    fromTeamId: state.userTeamId,
    season: state.season,
    openChairs,
  };
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "milestone",
    text: `${from.owner?.name ?? "The owner"} fired the ${from.city} ${from.name} general manager. The season is over — take an open chair or retire.`,
  });
  return state.forcedMove;
}

export function acceptGmChair(
  state: GameState, teamId: number,
): { ok: boolean; reason?: string } {
  if (!isPendingForcedMove(state)) {
    return { ok: false, reason: "You still have a chair." };
  }
  if (state.forcedMove!.retired) {
    return { ok: false, reason: "This franchise has already retired." };
  }
  if (!state.forcedMove!.openChairs.includes(teamId)) {
    return { ok: false, reason: "That chair is not open." };
  }
  const team = state.teams[teamId];
  if (!team) return { ok: false, reason: "No such club." };
  const start = nextSeasonCoaching(state);
  const fromTeamId = state.forcedMove!.fromTeamId;
  state.userTeamId = teamId;
  team.gmHiredSeason = start;
  team.forcedRebuildUntil = start + 1;
  state.forcedMove!.resolved = true;
  state.forcedMove!.toTeamId = teamId;
  // The chair he took was held out of the CPU pass. Tag the other open
  // chairs now. The club he left stays untagged, same as a headless run.
  if (state.phase === "offseason-tag" || state.phase === "offseason-recap") {
    runCpuFranchiseTags(state, new Rng(state.rngState), [fromTeamId]);
  }
  // The club he left is a CPU club now. The recap carousel skipped its open
  // chairs while it was his; fill them now rather than a season from now.
  fillVacatedCpuChairs(state, fromTeamId);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "milestone",
    text: `Hired as general manager of the ${team.city} ${team.name}. Rebuild clock starts; patience is ${team.owner?.name ?? "the new owner"}'s.`,
  });
  return { ok: true };
}

export function retireFromLeague(state: GameState): { ok: boolean; reason?: string } {
  if (!isPendingForcedMove(state)) {
    return { ok: false, reason: "You still have a chair." };
  }
  state.forcedMove!.resolved = true;
  state.forcedMove!.retired = true;
  if (state.phase === "offseason-tag" || state.phase === "offseason-recap") {
    runCpuFranchiseTags(state, new Rng(state.rngState));
  }
  const from = state.teams[state.forcedMove!.fromTeamId];
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "milestone",
    text: `Retired from the ${from.city} ${from.name} chair. The save remains.`,
  });
  return { ok: true };
}
