import { CoachPerson, CoachRole, GameState, Team } from "../core/types";
import { COACH_CONTRACT, ensureCoachMarket, fireCoach, firstSeasonCoaching, hireCoach } from "../core/coaches";
import { effectiveCoach } from "../core/callSheet";
import { schemeById } from "../core/staff";

/** Restocking is provisional until the GM confirms a hire. */
export function coachMarketForReview(state: GameState, role: CoachRole): CoachPerson[] {
  const copy = structuredClone(state); ensureCoachMarket(copy);
  return copy.coachMarket!.filter((c) => role === "hc" || c.role === role);
}
export function coachHireTerm(person: CoachPerson, role: CoachRole) {
  return person.yearsRemaining > 0 ? person.yearsRemaining : COACH_CONTRACT[role].yearsLo;
}
export function coachSchemeContext(team: Team, person: CoachPerson, role: CoachRole) {
  if (role === "stc") return "No scheme effect for this chair";
  const profile = schemeById(person.scheme);
  const identity = profile?.side === "defense" ? team.defScheme : team.offScheme;
  return `${profile?.name ?? person.scheme} · ${person.scheme === identity ? "matches" : "differs from"} club ${profile?.side ?? "offense"} identity (profile only; no hiring fit bonus)`;
}
export function coachEffectNotes(role: CoachRole): string[] {
  const shared = ["Hiring does not change the club's offensive/defensive identity or staff allocation.", "Named-coach development ratings are profiles; annual player development currently uses the club baseline coach, not these named hires."];
  if (role === "hc") return ["Aggression changes fourth-down and two-point tendencies unless the call sheet overrides it. Higher aggression is a preference, not a quality score.", "Offense/defense provide fallback ratings when coordinator chairs are vacant. With filled coordinators, those profiles do not add another performance bonus.", ...shared];
  if (role === "oc") return ["Pass lean changes the automatic run/pass mix unless the call sheet overrides it. Positive is more passing; negative is more running.", "Filling the chair removes the vacancy cost. A higher filled-coach offense grade does not add a separate yards bonus.", ...shared];
  if (role === "dc") return ["Shadow tendency controls how often the best corner follows the best receiver. Higher means more shadow coverage, not universally better defense.", "Filling the chair removes the vacancy cost. A higher filled-coach defense grade does not add a separate yards bonus.", ...shared];
  return ["Filling this chair removes the kicking and punting vacancy penalties. Profile grades do not further scale a filled chair's kicks or punts.", ...shared];
}
export function resolvedCoach(team: Team, role: CoachRole, candidate?: CoachPerson) {
  return effectiveCoach({ ...team, coaches: { ...team.coaches, [role]: candidate } });
}
/** Both replacement steps succeed on a private copy before any live write. */
export function planCoachChange(state: GameState, role: CoachRole, coachId: number | null) {
  const copy = structuredClone(state), teamId = state.userTeamId;
  let candidate: CoachPerson | undefined;
  if (coachId !== null) {
    ensureCoachMarket(copy);
    candidate = copy.coachMarket?.find((c) => c.id === coachId);
    if (!candidate || (role !== "hc" && candidate.role !== role)) return { ok: false as const, reason: "That candidate is no longer available for this chair." };
  }
  if (copy.teams[teamId].coaches?.[role]) {
    const fired = fireCoach(copy, teamId, role);
    if (!fired.ok) return { ok: false as const, reason: fired.reason };
  } else if (coachId === null) return { ok: false as const, reason: "That chair is already empty." };
  if (coachId !== null) {
    const hired = hireCoach(copy, teamId, coachId, role);
    if (!hired.ok) return { ok: false as const, reason: hired.reason };
  }
  return { ok: true as const, state: copy, candidate: copy.teams[teamId].coaches?.[role], starts: firstSeasonCoaching(copy) };
}
