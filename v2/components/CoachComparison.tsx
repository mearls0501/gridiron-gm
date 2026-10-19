import { CoachPerson, CoachRole, GameState } from "@/lib/core/types";
import { coachEffectNotes, coachHireTerm, coachSchemeContext, resolvedCoach } from "@/lib/view/coachComparison";
import { firstSeasonCoaching } from "@/lib/core/coaches";
import { formatMoney } from "@/lib/core/select";
import { Cell, Row, Table } from "./ui";
export function CoachComparison({ state, role, candidates }: { state: GameState; role: CoachRole; candidates: CoachPerson[] }) {
  const team = state.teams[state.userTeamId], incumbent = team.coaches?.[role];
  const columns = [{ person: incumbent, current: true }, ...candidates.map((person) => ({ person, current: false }))];
  const metrics = [ ["Offense profile", "offense"], ["Defense profile", "defense"], ["Development profile", "development"], ["Aggression profile", "aggression"], ["Pass lean profile", "passBias"], ["Shadow profile", "shadowTendency"] ] as const;
  return <div className="space-y-3">
    <Table head={["Compare", ...columns.map((c) => c.current ? "Incumbent" : "Candidate")] }>
      <Row><Cell align="left">Name</Cell>{columns.map((c, i) => <Cell key={i}>{c.person?.name ?? "Vacant"}</Cell>)}</Row>
      <Row><Cell align="left">Annual cash</Cell>{columns.map((c, i) => <Cell key={i}>{formatMoney(c.person?.salary ?? 0)}</Cell>)}</Row>
      <Row><Cell align="left">Actual remaining term</Cell>{columns.map((c, i) => <Cell key={i}>{c.person ? `${c.current ? c.person.yearsRemaining : coachHireTerm(c.person, role)} years` : "—"}</Cell>)}</Row>
      <Row><Cell align="left">Scheduled cash over term</Cell>{columns.map((c, i) => <Cell key={i}>{formatMoney(c.person ? c.person.salary * (c.current ? c.person.yearsRemaining : coachHireTerm(c.person, role)) : 0)}</Cell>)}</Row>
      <Row><Cell align="left">First coaching season</Cell>{columns.map((c, i) => <Cell key={i}>{c.person ? c.current ? c.person.hiredSeason : firstSeasonCoaching(state) : "—"}</Cell>)}</Row>
      {metrics.map(([label, field]) => <Row key={field}><Cell align="left">{label}</Cell>{columns.map((c, i) => <Cell key={i}>{c.person ? c.person[field].toFixed(field === "passBias" || field === "shadowTendency" ? 2 : 0) : "—"}</Cell>)}</Row>)}
      <Row><Cell align="left">Scheme / identity</Cell>{columns.map((c, i) => <Cell key={i} className="whitespace-normal min-w-36">{c.person ? coachSchemeContext(team, c.person, role) : "—"}</Cell>)}</Row>
      {(["passBias", "aggression", "shadowTendency"] as const).map((field) => <Row key={field}><Cell align="left">Resolved {field === "passBias" ? "pass lean" : field === "shadowTendency" ? "shadow" : "aggression"}</Cell>{columns.map((c, i) => <Cell key={i}>{resolvedCoach(team, role, c.person)[field].toFixed(field === "aggression" ? 0 : 2)}</Cell>)}</Row>)}
    </Table>
    <div className="text-xs space-y-2">{coachEffectNotes(role).map((text) => <p key={text}>{text}</p>)}<p>Annual development baseline: {team.coach.development}. Any call-sheet overrides are included in resolved tendencies above.</p><p>Salary is informational cash, not player cap. There is no enforced coaching payroll limit, severance charge, or minimum-tenure dismissal lock. Term is the remaining contract actually used on hire, not the profile's original term.</p></div>
  </div>;
}
