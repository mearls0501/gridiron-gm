import { makeCoachName } from "./names";
import { dedupeOwnerAndCoachNames, uniquifyPersonName } from "./peopleNames";
import { OWNER_MIN_SEASONS, ownerJudgment, tenureRows } from "./owner";
import { Rng, clamp } from "./rng";
import {
  Coach,
  CoachPerson,
  CoachRole,
  CoachingStaff,
  GameState,
  Team,
} from "./types";
import { pushLog } from "./news";

/**
 * People-layer coaches: HC / OC / DC / STC with contracts and schemes.
 *
 * `Team.coach` is the existing seven-number dial object and is never rewritten
 * here. The head coach copies those dials. Coordinators draw their own on
 * first fill. A vacant OC, DC, or STC is priced on this same path: the
 * fallback rating minus `EMPTY_COORDINATOR_COST`.
 *
 * All draws come from a child stream keyed (seed, season, week, 'coaches').
 * `state.rngState` is not read or written.
 */

export const COACH_ROLES: CoachRole[] = ["hc", "oc", "dc", "stc"];

/** OC, DC, and STC. The head coach is not a coordinator chair. */
export const COORDINATOR_ROLES: readonly ("oc" | "dc" | "stc")[] = ["oc", "dc", "stc"];

/**
 * Rating points removed from the fallback when that coordinator chair is empty.
 *
 * OC and DC fall back to the head coach's rating for that side (else
 * `Team.coach`). STC has no special-teams dial on `Coach`; the fallback is
 * `COORD_RATING_CENTRE` (60), and the grade stored on the person is his
 * `offense` number.
 *
 * Vacancy costs are separate from the bounded grade effects for filled
 * chairs in versioned franchise games.
 *
 *   OC vacant: −0.096 yards on each run and each completion
 *     (`COORD_YARDS_PER_POINT` 0.012 × 8)
 *   DC vacant: +0.096 yards allowed on each of those plays
 *   STC vacant: −0.012 field-goal make probability, −0.8 punt yards
 *     Kickoffs are not adjusted.
 */
export const EMPTY_COORDINATOR_COST = 8;
export const COORD_RATING_CENTRE = 60;
export const COORD_YARDS_PER_POINT = 0.012;
export const STC_FG_PER_POINT = 0.0015;
export const STC_PUNT_YARDS_PER_POINT = 0.1;

/** Proposed defaults — flag for Matt. Cash only; not a cap charge. */
export const COACH_CONTRACT = {
  hc: { yearsLo: 4, yearsHi: 6, salaryLo: 8_000_000, salaryHi: 16_000_000 },
  oc: { yearsLo: 3, yearsHi: 4, salaryLo: 2_500_000, salaryHi: 7_000_000 },
  dc: { yearsLo: 3, yearsHi: 4, salaryLo: 2_500_000, salaryHi: 6_500_000 },
  stc: { yearsLo: 2, yearsHi: 3, salaryLo: 1_000_000, salaryHi: 3_000_000 },
} as const;

const MARKET_SIZE = 8;
const FIRST_COACH_ID = 1000;

/**
 * Unemployed coordinators the desk keeps available to hire.
 * CPU fill either takes a market body or mints one straight onto the
 * chair. Once unemployed head coaches fill `MARKET_SIZE`, the old
 * length check never opens again, so a role that hits zero stays there.
 */
const COORDINATOR_MARKET_FLOOR = 2;

export function coachesChildRng(state: GameState): Rng {
  return childRng(state.seed, state.season, state.week, "coaches");
}

function childRng(seed: number, season: number, week: number, tag: string): Rng {
  let h = seed >>> 0;
  h = Math.imul(h ^ season, 0x9e3779b9);
  h = Math.imul(h ^ (week + 1), 0x85ebca6b);
  for (let i = 0; i < tag.length; i++) h = Math.imul(h ^ tag.charCodeAt(i), 0xc2b2ae35);
  return new Rng((h >>> 0) || 0x9e3779b9);
}

function nextId(state: GameState): number {
  const id = state.nextCoachId ?? FIRST_COACH_ID;
  state.nextCoachId = id + 1;
  return id;
}

function contractFor(role: CoachRole, rng: Rng, season: number): {
  years: number; yearsRemaining: number; salary: number; hiredSeason: number;
} {
  const band = COACH_CONTRACT[role];
  const years = rng.int(band.yearsLo, band.yearsHi);
  return {
    years,
    yearsRemaining: rng.int(1, years),
    salary: rng.int(band.salaryLo, band.salaryHi),
    hiredSeason: season,
  };
}

function schemeFor(team: Team, role: CoachRole): string {
  if (role === "dc") return team.defScheme ?? "fourman";
  return team.offScheme ?? "westcoast";
}

function copyDials(coach: Coach): Pick<
  CoachPerson,
  "offense" | "defense" | "development" | "aggression" | "passBias" | "shadowTendency"
> {
  return {
    offense: coach.offense,
    defense: coach.defense,
    development: coach.development,
    aggression: coach.aggression,
    passBias: coach.passBias,
    shadowTendency: coach.shadowTendency,
  };
}

function makeStaffCoach(
  state: GameState,
  team: Team,
  role: CoachRole,
  rng: Rng,
): CoachPerson {
  const name = role === "hc" ? team.coach.name : makeCoachName(rng);
  const dials = role === "hc" ? copyDials(team.coach) : randomDials(rng);
  return {
    id: nextId(state),
    name,
    role,
    teamId: team.id,
    ...dials,
    scheme: schemeFor(team, role),
    ...contractFor(role, rng, state.season),
  };
}

function randomDials(rng: Rng): Pick<
  CoachPerson,
  "offense" | "defense" | "development" | "aggression" | "passBias" | "shadowTendency"
> {
  return {
    offense: clamp(Math.round(rng.normal(60, 14)), 25, 95),
    defense: clamp(Math.round(rng.normal(60, 14)), 25, 95),
    development: clamp(Math.round(rng.normal(60, 14)), 25, 95),
    aggression: clamp(Math.round(rng.normal(50, 18)), 10, 95),
    passBias: clamp(rng.normal(0, 0.125), -0.30, 0.30),
    shadowTendency: clamp(rng.normal(0.42, 0.26), 0, 0.95),
  };
}

const MARKET_SCHEMES_OFF = ["vertical", "westcoast", "power", "spread"] as const;
const MARKET_SCHEMES_DEF = ["fourman", "blitz", "twogap", "zone"] as const;

function makeMarketCoach(state: GameState, role: CoachRole, rng: Rng): CoachPerson {
  const scheme = role === "dc"
    ? rng.pick(MARKET_SCHEMES_DEF)
    : rng.pick(MARKET_SCHEMES_OFF);
  return {
    id: nextId(state),
    name: makeCoachName(rng),
    role,
    teamId: null,
    ...randomDials(rng),
    scheme,
    ...contractFor(role, rng, state.season),
  };
}

export function staffSlot(team: Team, role: CoachRole): CoachPerson | undefined {
  return team.coaches?.[role];
}

function vacantSide(filled: number | undefined, fallback: number): number {
  if (filled != null) return filled;
  return clamp(fallback - EMPTY_COORDINATOR_COST, 0, 100);
}

/** Dials the people layer feeds `effectiveCoach`, or null if nobody is named. */
export function peopleCoachDials(team: Team): Coach | null {
  const c = team.coaches;
  if (!c?.hc && !c?.oc && !c?.dc && !c?.stc) return null;
  return {
    name: c.hc?.name ?? team.coach.name,
    offense: vacantSide(c.oc?.offense, c.hc?.offense ?? team.coach.offense),
    defense: vacantSide(c.dc?.defense, c.hc?.defense ?? team.coach.defense),
    development: c.hc?.development ?? team.coach.development,
    aggression: c.hc?.aggression ?? team.coach.aggression,
    passBias: c.oc?.passBias ?? team.coach.passBias,
    shadowTendency: c.dc?.shadowTendency ?? team.coach.shadowTendency,
  };
}

/**
 * Sides trial in `scripts/coherence.ts`. Zero the shadow the play engine
 * reads. With a DC named, that is his `shadowTendency`. The head coach's
 * dial is left alone. A club with no DC still plays `Team.coach`.
 */
export function zeroPlayedShadow(team: Team): void {
  const dc = team.coaches?.dc;
  if (dc) {
    dc.shadowTendency = 0;
    return;
  }
  team.coach.shadowTendency = 0;
}

/**
 * Shadow trial in `scripts/coherence.ts`. Set the shadow the play engine
 * reads to 1. With a DC named, that is his `shadowTendency`. The head coach's
 * dial is left alone. A club with no DC still plays `Team.coach`.
 */
export function setPlayedShadow(team: Team): void {
  const dc = team.coaches?.dc;
  if (dc) {
    dc.shadowTendency = 1;
    return;
  }
  team.coach.shadowTendency = 1;
}

/** A five-point grade change is one step. Even the lowest grade
 * beats an empty chair. No additional random draws. */
export function coordinatorSteps(grade: number): number {
  return clamp((grade - COORD_RATING_CENTRE) / 5, -6, 6);
}

export function coordinatorQualityYards(offense: Team, defense: Team): number {
  const oc = offense.coaches?.oc, dc = defense.coaches?.dc;
  return COORD_YARDS_PER_POINT * ((oc ? coordinatorSteps(oc.offense) : 0) -
    (dc ? coordinatorSteps(dc.defense) : 0));
}

export function specialTeamsQuality(team: Team): number {
  return team.coaches?.stc ? coordinatorSteps(specialTeamsRating(team)) : 0;
}

/**
 * Yards added on a run or a completion from vacant coordinators.
 * Negative when the offense has no OC. Positive when the defense has no DC.
 * A filled chair, or a club with no people layer, contributes 0.
 */
export function coordinatorPlayYards(offense: Team, defense: Team): number {
  return vacantOcYards(offense) + vacantDcYards(defense);
}

export function vacantOcYards(team: Team): number {
  if (!team.coaches || team.coaches.oc) return 0;
  const fallback = team.coaches.hc?.offense ?? team.coach.offense;
  const rated = peopleCoachDials(team)?.offense ?? fallback;
  return (rated - fallback) * COORD_YARDS_PER_POINT;
}

export function vacantDcYards(team: Team): number {
  if (!team.coaches || team.coaches.dc) return 0;
  const fallback = team.coaches.hc?.defense ?? team.coach.defense;
  const rated = peopleCoachDials(team)?.defense ?? fallback;
  return (fallback - rated) * COORD_YARDS_PER_POINT;
}

/**
 * Special-teams grade. A filled STC keeps his own `offense` rating.
 * A vacant chair is the centre minus `EMPTY_COORDINATOR_COST`.
 * No people layer is the centre, so an old save before backfill is not taxed.
 */
export function specialTeamsRating(team: Team): number {
  if (!team.coaches) return COORD_RATING_CENTRE;
  if (team.coaches.stc) return team.coaches.stc.offense;
  return clamp(COORD_RATING_CENTRE - EMPTY_COORDINATOR_COST, 0, 100);
}

/** Field-goal make-probability added for a vacant STC. Filled is 0. */
export function vacantStcFgDelta(team: Team): number {
  if (!team.coaches || team.coaches.stc) return 0;
  return (specialTeamsRating(team) - COORD_RATING_CENTRE) * STC_FG_PER_POINT;
}

/** Punt yards added for a vacant STC. Filled is 0. */
export function vacantStcPuntDelta(team: Team): number {
  if (!team.coaches || team.coaches.stc) return 0;
  return (specialTeamsRating(team) - COORD_RATING_CENTRE) * STC_PUNT_YARDS_PER_POINT;
}

const CHAIR_NAME = {
  oc: "Offensive coordinator",
  dc: "Defensive coordinator",
  stc: "Special teams coordinator",
} as const;

export interface CoordinatorChairFlag {
  role: "oc" | "dc" | "stc";
  message: string;
  detail: string;
  href: "/staff";
}

/** Hub flags for empty coordinator chairs. No people layer means nothing to flag. */
export function emptyCoordinatorFlags(team: Team): CoordinatorChairFlag[] {
  if (!team.coaches) return [];
  const flags: CoordinatorChairFlag[] = [];
  for (const role of COORDINATOR_ROLES) {
    if (team.coaches[role]) continue;
    flags.push({
      role,
      message: `${CHAIR_NAME[role]} chair is empty`,
      detail: "That vacancy costs the club on the field until the chair is filled.",
      href: "/staff",
    });
  }
  return flags;
}

export interface StaffChairFlag {
  role: CoachRole;
  message: string;
  detail: string;
  href: "/staff";
}

/**
 * Hub notice for a vacant head coach. Coordinator flags do not include
 * this chair, and the carousel does not fill it for the user's club.
 */
export function emptyHeadCoachFlag(team: Team): StaffChairFlag | null {
  if (!team.coaches || team.coaches.hc) return null;
  return {
    role: "hc",
    message: "Head coach chair is empty",
    detail: "Hire a head coach from the market.",
    href: "/staff",
  };
}

/** Head coach first, then empty coordinator chairs. */
export function staffChairFlags(team: Team): StaffChairFlag[] {
  const hc = emptyHeadCoachFlag(team);
  const flags: StaffChairFlag[] = hc ? [hc] : [];
  for (const flag of emptyCoordinatorFlags(team)) flags.push(flag);
  return flags;
}

const CHAIR_SHORT: Record<CoachRole, string> = { hc: "HC", oc: "OC", dc: "DC", stc: "ST" };

/**
 * One urgent hub item for every empty chair on the user's staff. Read-only.
 *
 * The carousel refills CPU chairs the moment they open; the user's chairs
 * are interactive only (`runCoachCarousel`), and there is no coach re-sign,
 * so an expiring coordinator leaves his chair empty at Season Review until
 * the GM hires. Four separate quiet flags read as routine; this is one
 * decision, ranked with the others that cost games.
 */
export function staffVacancyItem(flags: StaffChairFlag[]): { label: string; detail: string } | null {
  if (flags.length === 0) return null;
  if (flags.length === 1) return { label: flags[0].message, detail: flags[0].detail };
  const coords = flags.filter((f) => f.role !== "hc").length;
  return {
    label: `${flags.length} coaching chairs are empty (${flags.map((f) => CHAIR_SHORT[f.role]).join(", ")})`,
    detail: coords > 0
      ? `Each empty coordinator chair costs the club on the field every game until it is filled. Hire from the staff market.`
      : "Hire from the staff market.",
  };
}

/** Last contract year: the chair empties at the next Season Review. */
export function coachInFinalYear(person: Pick<CoachPerson, "yearsRemaining">): boolean {
  return person.yearsRemaining <= 1;
}

export function sameCoachDials(a: Coach, b: Coach): boolean {
  return (
    a.offense === b.offense &&
    a.defense === b.defense &&
    a.development === b.development &&
    a.aggression === b.aggression &&
    a.passBias === b.passBias &&
    a.shadowTendency === b.shadowTendency
  );
}

function restockMarket(state: GameState, rng: Rng): void {
  if (!state.coachMarket) state.coachMarket = [];
  while (state.coachMarket.length < MARKET_SIZE) {
    const role = rng.pick(COACH_ROLES);
    state.coachMarket.push(makeMarketCoach(state, role, rng));
  }
}

function countMarketRole(state: GameState, role: CoachRole): number {
  let n = 0;
  for (const coach of state.coachMarket ?? []) if (coach.role === role) n++;
  return n;
}

/**
 * Child stream keyed with `nextCoachId` so a later top-up in the same
 * week does not redraw the coaches this call just added.
 */
function marketTopUpRng(state: GameState): Rng {
  const tag = `coach-market-${state.nextCoachId ?? FIRST_COACH_ID}`;
  return childRng(state.seed, state.season, state.week, tag);
}

function topUpCoordinatorMarket(state: GameState): void {
  if (state.nextCoachId == null) state.nextCoachId = FIRST_COACH_ID;
  if (!state.coachMarket) state.coachMarket = [];
  const rng = marketTopUpRng(state);
  let added = false;
  for (const role of COORDINATOR_ROLES) {
    let have = countMarketRole(state, role);
    while (have < COORDINATOR_MARKET_FLOOR) {
      state.coachMarket.push(makeMarketCoach(state, role, rng));
      have++;
      added = true;
    }
  }
  if (added) dedupeOwnerAndCoachNames(state);
}

export function ensureCoaches(state: GameState): void {
  const rng = coachesChildRng(state);
  if (state.nextCoachId == null) state.nextCoachId = FIRST_COACH_ID;

  for (const team of state.teams) {
    if (team.coaches) continue;
    team.coaches = {};
    for (const role of COACH_ROLES) {
      team.coaches[role] = makeStaffCoach(state, team, role, rng);
    }
  }

  // Staff that predates the STC chair. A vacancy after this stays empty.
  if (!state.stcSeeded) {
    for (const team of state.teams) {
      if (!team.coaches) team.coaches = {};
      if (!team.coaches.stc) {
        team.coaches.stc = makeStaffCoach(state, team, "stc", rng);
      }
    }
    state.stcSeeded = true;
  }

  if (state.coachMarket == null) restockMarket(state, rng);
  dedupeOwnerAndCoachNames(state);
}

/** Restock the unemployed pool. Child stream only. */
export function ensureCoachMarket(state: GameState): void {
  if (state.nextCoachId == null) state.nextCoachId = FIRST_COACH_ID;
  restockMarket(state, coachesChildRng(state));
  topUpCoordinatorMarket(state);
  // A dismissed coordinator still counts toward the public market floor.
  // Keep the user's shortlist fillable even after multiple dismissals.
  if (state.economyVersion === 2) {
    const pool = state.coachMarket!;
    const rng = marketTopUpRng(state);
    for (const role of COORDINATOR_ROLES) {
      if (!pool.some(p => p.role === role && coachAvailable(state,state.userTeamId,p))) {
        pool.push(makeMarketCoach(state,role,rng));
      }
    }
  }
  dedupeOwnerAndCoachNames(state);
}

function takeFromMarket(state: GameState, id: number): CoachPerson | null {
  const market = state.coachMarket ?? [];
  const i = market.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const [person] = market.splice(i, 1);
  return person ?? null;
}

/** First season this person will actually coach. Recap hires start next year. */
export function staffReviewYear(state: GameState) {
  return state.season + Number(state.phase.startsWith("offseason-") && state.phase !== "offseason-recap");
}

export function firstSeasonCoaching(state: GameState): number {
  if (
    state.phase === "offseason-recap" ||
    state.phase === "offseason-tag" ||
    state.phase === "offseason-fa" ||
    state.phase === "offseason-draft" || state.phase === "offseason-final"
  ) {
    return state.season + 1;
  }
  return state.season;
}

export function releaseCoach(
  state: GameState, teamId: number, role: CoachRole, kind: "fired" | "expired",
): { ok: boolean; reason?: string } {
  const team = state.teams[teamId];
  const staff = team?.coaches;
  const person = staff?.[role];
  if (!team || !staff || !person) return { ok: false, reason: "That chair is already empty." };
  if (kind === "fired" && state.economyVersion === 2) {
    person.dismissedBy = { teamId, season: state.season };
  }
  person.teamId = null;
  delete person.protectedReview;
  if (!state.coachMarket) state.coachMarket = [];
  state.coachMarket.push(person);
  delete staff[role];
  const verb = kind === "expired" ? "let" : "fired";
  const tail = kind === "expired" ? "'s contract expire." : ".";
  pushLog(state, {
    season: state.season, week: state.week, kind: "transaction",
    text: `The ${team.city} ${team.name} ${verb} ${roleLabel(role)} ${person.name}${tail}`,
  });
  return { ok: true };
}

/** A promoted coordinator negotiates for the chair being filled. */
export function coachAsk(person: CoachPerson, role: CoachRole): number {
  const band = COACH_CONTRACT[role];
  const skill = role === "hc" ? Math.max(person.offense,person.defense,person.development) :
    role === "oc" ? person.offense : role === "dc" ? person.defense : person.offense;
  const share = Math.min(1,Math.max(0,(skill - 50) / 45));
  return Math.round(band.salaryLo + share * (band.salaryHi - band.salaryLo));
}

export function coachingCash(state: GameState, id = state.userTeamId) {
  const team = state.teams[id];
  const year = firstSeasonCoaching(state);
  const budget = COACH_ROLES.reduce((sum,r) => sum + COACH_CONTRACT[r].salaryHi,0);
  const active = COACH_ROLES.reduce((sum,r) => sum + (staffSlot(team,r)?.salary ?? 0),0);
  const obligations = (team.coachSeverance ?? []).filter(c => c.through >= year);
  const severance = obligations.reduce((sum,c) => sum + c.annual,0);
  return {year,budget,active,obligations,severance,room: budget-active-severance};
}

export function dismissalCost(state: GameState, person: CoachPerson) {
  const completed = state.phase === "offseason-recap" && person.hiredSeason <= state.season ? 1 : 0;
  const years = Math.max(0,person.yearsRemaining-completed);
  return {years,total:years*person.salary,through:firstSeasonCoaching(state)+years-1};
}

export function fireCoach(
  state: GameState, teamId: number, role: CoachRole,
): { ok: boolean; reason?: string } {
  if (teamId !== state.userTeamId) {
    return { ok: false, reason: "Only your own staff can be fired from this desk." };
  }
  const team = state.teams[teamId];
  const person = staffSlot(team,role);
  const result = releaseCoach(state, teamId, role, "fired");
  if (result.ok && person && state.settings?.difficulty) {
    const cost = dismissalCost(state,person);
    if (cost.years) team.coachSeverance = [...coachingCash(state,teamId).obligations,
      {coachId:person.id,name:person.name,annual:person.salary,through:cost.through}];
  }
  return result;
}

/** Shorter commitments trade security for annual pay within the role's
 * existing pay band. Renewals keep at least the current salary. */
export function renewalAsk(coach: CoachPerson, role: CoachRole, term: number): number {
  const band = COACH_CONTRACT[role];
  const salary = Math.max(coach.salary,coachAsk(coach,role));
  const premium = Math.max(0, band.salaryHi - salary) * (band.yearsLo - term) / band.yearsLo;
  return Math.round(salary + Math.max(0, premium));
}

export function renewCoach(state: GameState, role: CoachRole, id: number, term: number, salary: number): string {
  const team = state.teams[state.userTeamId];
  const coach = staffSlot(team, role);
  if (!coach || coach.id !== id || coach.yearsRemaining !== 1) return "This coach is no longer up for renewal.";
  if (!Number.isInteger(term) || term < 1 || term > COACH_CONTRACT[role].yearsHi ||
      !Number.isSafeInteger(salary) || salary < renewalAsk(coach, role, term) || salary > Math.max(coach.salary, COACH_CONTRACT[role].salaryHi))
    return "The coach declined these terms. Review the counteroffer.";
  if (state.settings?.difficulty && salary - coach.salary > Math.max(0,coachingCash(state).room))
    return "The raise exceeds the coaching budget. Review outstanding dismissal pay.";
  coach.salary = salary;
  coach.years += term;
  coach.yearsRemaining += term;
  if (role === "oc" || role === "dc") coach.protectedReview = staffReviewYear(state);
  const text = `${team.abbr} extended ${coach.name} for ${term} more year${term === 1 ? "" : "s"} at $${salary.toLocaleString("en-US")} per year.`;
  pushLog(state, { season: state.season, week: state.week, kind: "transaction", text });
  return text;
}

export function coachAvailable(state: GameState, teamId: number, person: CoachPerson): boolean {
  if (person.dismissedBy?.teamId === teamId && person.dismissedBy.season === state.season) return false;
  return !state.teams[teamId].coachSeverance?.some(c =>
    c.through >= firstSeasonCoaching(state) &&
    (c.coachId != null ? c.coachId === person.id : c.name === person.name));
}

function signCoach(state: GameState, team: Team, person: CoachPerson, role: CoachRole): void {
  const term = userHireTerm(person, role);
  if (state.economyVersion === 2 || state.settings?.difficulty) person.salary = coachAsk(person, role);
  person.role = role;
  person.teamId = team.id;
  person.hiredSeason = firstSeasonCoaching(state);
  person.years = person.yearsRemaining = term;
  delete person.protectedReview;
  team.coaches ??= {};
  team.coaches[role] = person;
  uniquifyPersonName(state, person);
}

export function hireCoach(
  state: GameState, teamId: number, coachId: number, role: CoachRole,
): { ok: boolean; reason?: string } {
  if (teamId !== state.userTeamId) {
    return { ok: false, reason: "Only your own staff can be hired from this desk." };
  }
  const team = state.teams[teamId];
  if (!team) return { ok: false, reason: "No such club." };
  if (team.coaches?.[role]) {
    return { ok: false, reason: "That chair is filled. Fire them first." };
  }
  if ((state.coachMarket?.length ?? 0) === 0) ensureCoachMarket(state);
  const candidate = state.coachMarket?.find(c=>c.id===coachId);
  if (candidate && !coachAvailable(state, teamId, candidate))
    return {ok:false,reason:"A dismissed coach cannot return this season or while dismissal pay is owed."};
  if (candidate && role !== "hc" && candidate.role !== role)
    return {ok:false,reason:"That coach is unavailable for this position."};
  if (candidate && state.settings?.difficulty) {
    const ask = coachAsk(candidate,role);
    // Always allow a vacant chair to be filled by the lowest-cost candidate.
    const cheapest = Math.min(...(state.coachMarket ?? []).filter(c=>(role==="hc" || c.role===role) && coachAvailable(state, teamId, c))
      .map(c=>coachAsk(c,role)));
    if (ask > coachingCash(state).room && ask > cheapest)
      return {ok:false,reason:"This hire exceeds the coaching budget. The lowest-priced candidate can still fill the vacancy."};
  }
  const person = takeFromMarket(state, coachId);
  if (!person) return { ok: false, reason: "That coach is no longer available." };
  signCoach(state, team, person, role);
  pushLog(state, {
    season: state.season, week: state.week, kind: "transaction",
    text: `The ${team.city} ${team.name} hired ${person.name} as ${roleLabel(role)}.`,
  });
  return { ok: true };
}

/**
 * Years a user hire signs for: the role's minimum term (`COACH_CONTRACT`
 * `yearsLo`), or the market body's remaining term when that is longer.
 * The market body's remainder alone could be one year, and a one-year
 * hire expires at the next recap. No draw.
 */
export function userHireTerm(person: Pick<CoachPerson, "yearsRemaining">, role: CoachRole): number {
  return clamp(person.yearsRemaining, COACH_CONTRACT[role].yearsLo, COACH_CONTRACT[role].yearsHi);
}

export function roleLabel(role: CoachRole): string {
  if (role === "hc") return "head coach";
  if (role === "oc") return "offensive coordinator";
  if (role === "dc") return "defensive coordinator";
  return "special teams coordinator";
}

export interface CarouselEvent {
  kind: "poach" | "hire";
  teamId: number;
  role: CoachRole;
  coachName: string;
  fromTeamId?: number;
}

/**
 * CPU offseason carousel. User club is interactive-only: a CPU HC vacancy
 * may hire a coordinator, leaving any user vacancy for the GM to fill.
 *
 * Orchestrator hook: call from `offseason/index.ts` during `offseason-recap`
 * (after history is written) or `offseason-tag`. Do not call from this
 * module on a timer — there is no phase hook in the files this lane owns.
 */
export function tickCoachContracts(state: GameState): CoachPerson[] {
  ensureCoaches(state);
  const expired: CoachPerson[] = [];
  for (const team of state.teams) {
    if (!team.coaches) continue;
    for (const role of COACH_ROLES) {
      const person = team.coaches[role];
      if (!person || person.hiredSeason > state.season) continue;
      person.yearsRemaining -= 1;
      if (person.yearsRemaining > 0) continue;
      expired.push(person);
      const cpuHc = role === "hc" && team.id !== state.userTeamId;
      releaseCoach(state, team.id, role, "expired");
      if (cpuHc) {
        if (!state.seasonCounters) state.seasonCounters = {};
        state.seasonCounters.hcExpiries = (state.seasonCounters.hcExpiries ?? 0) + 1;
      }
    }
  }
  return expired;
}

function recordFiredHcTenure(state: GameState, teamId: number, hiredSeason: number): void {
  let wins = 0;
  let seasons = 0;
  for (const year of state.history) {
    if (year.season < hiredSeason) continue;
    const row = year.standings.find((r) => r.teamId === teamId);
    if (!row) continue;
    wins += row.w + row.t * 0.5;
    seasons += 1;
  }
  if (seasons === 0) return;
  if (!state.seasonCounters) state.seasonCounters = {};
  const c = state.seasonCounters;
  c.hcFireTenureWins = (c.hcFireTenureWins ?? 0) + wins;
  c.hcFireTenureSeasons = (c.hcFireTenureSeasons ?? 0) + seasons;
}

/**
 * Extend an expiring CPU HC so the following contract tick leaves a full
 * minimum term. No draw — the coaches child stream stays where it is.
 */
function extendCpuHeadCoach(person: CoachPerson): void {
  const term = COACH_CONTRACT.hc.yearsLo;
  person.years = term;
  person.yearsRemaining = term + 1;
}

/**
 * Two-season rule fires CPU head coaches. Same judgment as the GM chair
 * (`ownerJudgment` / `wouldFire`). Wins are only the seasons since
 * `hc.hiredSeason`, each carrying that row's `expectedWins`.
 * `firingEnabled` does not gate this — settings must not change the sim.
 *
 * An expiring deal (one year left, so the next tick would empty the
 * chair) is decided here: within 1.0 win of the bar (margin ≤ 1) is
 * not renewed and counts as a fire; otherwise the deal is extended.
 * Call before `tickCoachContracts`.
 */
export function fireCpuHeadCoaches(state: GameState): number {
  ensureCoaches(state);
  let n = 0;
  for (const team of state.teams) {
    if (team.id === state.userTeamId) continue;
    const hc = team.coaches?.hc;
    if (!hc || !team.owner) continue;
    const rows = tenureRows(state, team.id, hc.hiredSeason);
    const judged = ownerJudgment(
      team.owner.patience,
      rows.map((r) => r.wins),
      rows.map((r) => r.expectedWins),
      true,
    );
    const expiring = hc.yearsRemaining <= 1;
    // In term, `wouldFire` is weighted wins ≤ bar (one-and-done at four
    // or fewer, except a rebuild-target first season, and except a
    // winning season or a gain of three wins on the year before). An
    // expiring coach is also not renewed within a win of that same bar,
    // unless that same keep applies. A coach who is kept is extended.
    const wouldFire = expiring
      ? rows.length > 0 && judged.margin <= 1 && !judged.recordKeep
      : judged.wouldFire;

    const dismiss = (): boolean => {
      const hiredSeason = hc.hiredSeason;
      const r = releaseCoach(state, team.id, "hc", "fired");
      if (!r.ok) return false;
      n++;
      if (!state.seasonCounters) state.seasonCounters = {};
      const c = state.seasonCounters;
      c.hcFires = (c.hcFires ?? 0) + 1;
      const last = rows.length ? rows[rows.length - 1].wins : 0;
      c.hcFiredLastSeasonWins = (c.hcFiredLastSeasonWins ?? 0) + last;
      if (rows.length < OWNER_MIN_SEASONS) c.hcOneAndDone = (c.hcOneAndDone ?? 0) + 1;
      recordFiredHcTenure(state, team.id, hiredSeason);
      return true;
    };

    if (expiring && !wouldFire) extendCpuHeadCoach(hc);
    if (wouldFire) dismiss();
  }
  return n;
}

export function runCoachCarousel(state: GameState): CarouselEvent[] {
  const rng = coachesChildRng(state);
  ensureCoaches(state);
  const events: CarouselEvent[] = [];
  // Unversioned replays retain the original single OC interview.
  const openings = state.teams.filter(t => t.id !== state.userTeamId && !t.coaches?.hc);
  const interview = state.economyVersion !== 2 && state.settings?.difficulty && openings.length ? rng.pick(openings) : null;

  for (const team of state.teams) {
    if (team.id === state.userTeamId) continue;
    if (team.coaches?.hc) continue;
    const poached = state.economyVersion !== 2 && (!state.settings?.difficulty || team === interview) ? poachUserOc(state, team, rng) : null;
    if (poached) {
      events.push(poached);
      continue;
    }
    const hired = state.economyVersion === 2 ? recruitCoach(state,team,"hc",rng,true) : fillCpuChair(state, team, "hc", rng);
    if (hired) events.push(hired);
  }

  for (const team of state.teams) {
    if (team.id === state.userTeamId) continue;
    for (const role of COORDINATOR_ROLES) {
      if (team.coaches?.[role]) continue;
      const hired = fillCpuChair(state, team, role, rng);
      if (hired) events.push(hired);
    }
  }

  // After CPU chairs are filled. Same-tick hires keep the coaches they
  // already took; the user's desk still has coordinators to hire.
  topUpCoordinatorMarket(state);
  return events;
}

/**
 * The club a GM just left is a CPU club now. The carousel ran at the recap
 * while it was still his, so its open chairs were skipped and would sit empty
 * until the next recap. Fill them now, with the carousel's own hire
 * (`fillCpuChair`): the market first, a minted coach when the market has none
 * for that role. Head coach first, then the coordinators, then the
 * coordinator top-up, the same order as `runCoachCarousel`. No poach: the
 * user's new staff is not raided on his way in.
 *
 * Child stream keyed (seed, season, week, 'coaches-gm-move-<teamId>'), so
 * the parent `rngState` and the carousel's own stream do not move.
 */
export function fillVacatedCpuChairs(state: GameState, teamId: number): CarouselEvent[] {
  if (teamId === state.userTeamId) return [];
  const team = state.teams[teamId];
  if (!team) return [];
  ensureCoaches(state);
  const rng = childRng(state.seed, state.season, state.week, `coaches-gm-move-${teamId}`);
  const events: CarouselEvent[] = [];
  for (const role of COACH_ROLES) {
    if (team.coaches?.[role]) continue;
    const hired = fillCpuChair(state, team, role, rng);
    if (hired) events.push(hired);
  }
  if (events.length > 0) topUpCoordinatorMarket(state);
  return events;
}

function poachUserOc(state: GameState, hiring: Team, rng: Rng): CarouselEvent | null {
  const user = state.teams[state.userTeamId];
  const oc = user?.coaches?.oc;
  if (!oc || oc.hiredSeason > state.season || oc.protectedReview === state.season) return null;
  if (oc.offense < 58) return null;
  const chance = 0.55 + (oc.offense - 60) / 120;
  // A first-year coordinator has only one season of work here.
  const newHire = oc.hiredSeason === state.season;
  if (!rng.chance(state.settings?.difficulty && newHire ? chance / 2 : chance)) return null;

  delete user.coaches!.oc;
  oc.role = "hc";
  oc.teamId = hiring.id;
  oc.hiredSeason = firstSeasonCoaching(state);
  oc.years = COACH_CONTRACT.hc.yearsLo;
  oc.yearsRemaining = COACH_CONTRACT.hc.yearsLo;
  oc.salary = Math.max(oc.salary, COACH_CONTRACT.hc.salaryLo);
  if (!hiring.coaches) hiring.coaches = {};
  hiring.coaches.hc = oc;
  uniquifyPersonName(state, oc);
  pushLog(state, {
    season: state.season, week: state.week, kind: "transaction",
    text: `The ${hiring.city} ${hiring.name} hired ${oc.name} as head coach, poaching him from the ${user.city} ${user.name}.`,
  });
  return {
    kind: "poach",
    teamId: hiring.id,
    role: "hc",
    coachName: oc.name,
    fromTeamId: user.id,
  };
}

// A club values development in the head job, scheme continuity on each
// side of the ball and the price of the new contract, never pool position.
function staffScore(team: Team, p: CoachPerson, role: CoachRole): number {
  const fit = role !== "stc" && ((role !== "dc" && p.scheme === team.offScheme) ||
    (role !== "oc" && p.scheme === team.defScheme));
  const skill = role === "hc" ? .55 * p.development + .30 * Math.max(p.offense,p.defense) +
    .15 * Math.min(p.offense,p.defense) : role === "dc" ? p.defense : p.offense;
  const band = COACH_CONTRACT[role];
  const cost = (coachAsk(p,role) - band.salaryLo) / (band.salaryHi - band.salaryLo);
  return skill + (fit ? 5 : 0) - 6 * cost;
}

function recruitCoach(state: GameState, team: Team, role: CoachRole, rng: Rng, interviews: boolean): CarouselEvent {
  const market = state.coachMarket ??= [];
  const choices = market.filter(p => (role === "hc" || p.role === role) && coachAvailable(state,team.id,p));
  if (!choices.length) choices.push(makeMarketCoach(state,role,rng));
  if (interviews && role === "hc") {
    for (const source of state.teams) {
      if (source.id === team.id) continue;
      for (const side of ["oc","dc"] as const) {
        const p = source.coaches?.[side];
        if (!p || p.hiredSeason > state.season || p.protectedReview === state.season ||
            !coachAvailable(state,team.id,p)) continue;
        const grade = side === "oc" ? p.offense : p.defense;
        if (grade < 58) continue;
        // Independent interview draws keep a change of market order from
        // changing the finalists. First-year staff have less tape.
        const draw = childRng(state.seed,state.season,team.id,`interview-${p.id}`);
        if (draw.chance(p.hiredSeason === state.season ? .06 : .12)) choices.push(p);
      }
    }
  }
  const room = coachingCash(state,team.id).room;
  const affordable = choices.filter(p => coachAsk(p,role) <= room);
  const ranked = affordable.length ? affordable : choices;
  const best = ranked.sort((a,b) =>
    (!affordable.length ? coachAsk(a,role)-coachAsk(b,role) : 0) ||
    staffScore(team,b,role)-staffScore(team,a,role) || a.id-b.id)[0];
  const source = best.teamId == null ? null : state.teams[best.teamId];
  if (source) delete source.coaches![best.role];
  else {
    const index = market.indexOf(best);
    if (index >= 0) market.splice(index,1);
  }
  signCoach(state,team,best,role);
  const from = source ? `, poaching him from the ${source.city} ${source.name}` : "";
  pushLog(state, {season:state.season,week:state.week,kind:"transaction",
    text:`The ${team.city} ${team.name} hired ${best.name} as ${roleLabel(role)}${from}.`});
  return {kind:source ? "poach" : "hire",teamId:team.id,role,coachName:best.name,fromTeamId:source?.id};
}

function fillCpuChair(
  state: GameState, team: Team, role: CoachRole, rng: Rng,
): CarouselEvent | null {
  if (state.economyVersion === 2) return recruitCoach(state,team,role,rng,false);
  const market = state.coachMarket ?? [];
  const i = market.findIndex((c) => c.role === role || role === "hc");
  let person: CoachPerson;
  if (i >= 0) {
    person = market.splice(i, 1)[0];
  } else {
    person = makeMarketCoach(state, role, rng);
  }
  person.role = role;
  person.teamId = team.id;
  person.hiredSeason = firstSeasonCoaching(state);
  const band = COACH_CONTRACT[role];
  if (person.yearsRemaining < 1) {
    person.years = band.yearsLo;
    person.yearsRemaining = band.yearsLo;
  }
  if (!team.coaches) team.coaches = {};
  team.coaches[role] = person;
  uniquifyPersonName(state, person);
  pushLog(state, {
    season: state.season, week: state.week, kind: "transaction",
    text: `The ${team.city} ${team.name} hired ${person.name} as ${roleLabel(role)}.`,
  });
  return { kind: "hire", teamId: team.id, role, coachName: person.name };
}

export function coachingStaffOf(team: Team): CoachingStaff {
  return team.coaches ?? {};
}
