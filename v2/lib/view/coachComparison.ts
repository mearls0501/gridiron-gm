/**
 * Compare first, then replace in one confirmed step.
 *
 * The /staff desk used to fire first and only then show the market. Now the
 * GM sees the incumbent next to the candidates, and a replacement is planned
 * on a copy: fire → `ensureCoachMarket` → hire, the same three calls the
 * desk made live. The market restocks from `coachesChildRng` (seed, season,
 * week), so the copy draws the same market the live sequence would. Confirm
 * adopts the planned copy; Cancel leaves the franchise as it was.
 */
import { Coach, CoachPerson, CoachRole, GameState, Team } from "../core/types";
import { coachAvailable, coachAsk, ensureCoachMarket, fireCoach, firstSeasonCoaching, hireCoach, roleLabel, userHireTerm } from "../core/coaches";
import { uniquifyPersonName } from "../core/peopleNames";
import { effectiveCoach } from "../core/callSheet";
import { schemeById } from "../core/staff";

/** Candidates for a chair, as the market will stand after the incumbent is let go. */
export function coachCandidates(state: GameState, role: CoachRole): CoachPerson[] {
  const copy = structuredClone(state);
  const teamId = copy.userTeamId;
  const incumbent = copy.teams[teamId]?.coaches?.[role];
  if (incumbent) fireCoach(copy, teamId, role);
  ensureCoachMarket(copy);
  return (copy.coachMarket ?? []).filter(
    (c) => c.id !== incumbent?.id && coachAvailable(copy,teamId,c) && (role === "hc" || c.role === role),
  ).map(candidate => {
    const name = candidate.name;
    const team = copy.teams[teamId];
    team.coaches ??= {};
    team.coaches[role] = candidate;
    uniquifyPersonName(copy, candidate);
    const preview = { ...candidate, salary:state.economyVersion === 2 || state.settings?.difficulty ? coachAsk(candidate,role) : candidate.salary };
    delete team.coaches[role];
    candidate.name = name;
    return preview;
  });
}

/** Profile dials the sim would actually read with `person` in `role`, call sheet included. */
export function resolvedCoach(team: Team, role: CoachRole, person: CoachPerson | undefined): Coach {
  const coaches = { ...(team.coaches ?? {}) };
  if (person) coaches[role] = person;
  else delete coaches[role];
  return effectiveCoach({ ...team, coaches });
}

/** Contract years the hire actually carries (`hireCoach`: at least the role's minimum term). */
export function coachHireYears(person: CoachPerson, role: CoachRole): number {
  return userHireTerm(person, role);
}

export function coachSchemeFit(team: Team, person: CoachPerson | undefined, role: CoachRole): string {
  if (!person) return "—";
  if (role === "stc") return "No scheme for this chair";
  const profile = schemeById(person.scheme);
  if (!profile) return person.scheme;
  const identity = profile.side === "defense" ? team.defScheme : team.offScheme;
  return `${profile.name} · ${person.scheme === identity ? "matches" : "differs from"} the club's ${profile.side} identity`;
}

export interface CoachChangePlan {
  ok: boolean;
  reason?: string;
  role: CoachRole;
  /** The franchise after fire → market → hire. Only set when `ok`. */
  state: GameState | null;
  incumbent: CoachPerson | null;
  /** The person as hired on the copy: role, term and start season are real. */
  hired: CoachPerson | null;
  firstSeason: number;
  message: string;
}

/**
 * Plan a staff change on a copy. `coachId` null fires without a hire.
 * Live state and `rngState` are untouched.
 */
export function planCoachChange(state: GameState, role: CoachRole, coachId: number | null): CoachChangePlan {
  const copy = structuredClone(state);
  const teamId = copy.userTeamId;
  const team = copy.teams[teamId];
  const incumbent = team?.coaches?.[role] ? structuredClone(team.coaches[role]!) : null;
  const fail = (reason: string): CoachChangePlan => ({
    ok: false, reason, role, state: null, incumbent, hired: null, firstSeason: firstSeasonCoaching(state), message: reason,
  });
  if (!team) return fail("No such club.");
  if (coachId === null && !incumbent) return fail("That chair is already empty.");
  if (incumbent) {
    const fired = fireCoach(copy, teamId, role);
    if (!fired.ok) return fail(fired.reason ?? "That coach could not be fired.");
  }
  if (coachId === null) {
    return {
      ok: true, role, state: copy, incumbent, hired: null, firstSeason: firstSeasonCoaching(copy),
      message: `Fired the ${roleLabel(role)}`,
    };
  }
  ensureCoachMarket(copy);
  const candidate = copy.coachMarket?.find((c) => c.id === coachId);
  if (!candidate || candidate.id === incumbent?.id) return fail("That coach is no longer available.");
  if (role !== "hc" && candidate.role !== role) {
    return fail(`${candidate.name} is not a ${roleLabel(role)} candidate.`);
  }
  const hired = hireCoach(copy, teamId, coachId, role);
  if (!hired.ok) return fail(hired.reason ?? "That hire could not be completed.");
  const person = copy.teams[teamId].coaches?.[role] ?? null;
  return {
    ok: true, role, state: copy, incumbent, hired: person ? structuredClone(person) : null,
    firstSeason: firstSeasonCoaching(copy),
    message: incumbent
      ? `Replaced ${incumbent.name} with ${person?.name ?? candidate.name} as ${roleLabel(role)}`
      : `Hired ${person?.name ?? candidate.name}`,
  };
}
