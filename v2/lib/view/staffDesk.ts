import { CoachRole } from "../core/types";

/** What the staff card prints. STC does not show scheme, pass bias, or shadow. */
export function staffCardFields(role: CoachRole): { scheme: boolean; dials: readonly string[] } {
  if (role === "stc") return { scheme: false, dials: ["Off", "Def", "Dev", "Agg"] };
  return { scheme: true, dials: ["Off", "Def", "Dev", "Agg", "Pass", "Shad"] };
}

/** The remaining term used by hireCoach, including future-start offseason hires. */
export function coachTermLabel(
  person: { role: CoachRole; years: number; yearsRemaining: number; hiredSeason: number },
  season: number,
): { value: string; sub: string } {
  return { value: `${person.yearsRemaining} yr left`, sub: `${person.years} year deal${person.hiredSeason > season ? ` · starts ${person.hiredSeason}` : ""}` };
}
