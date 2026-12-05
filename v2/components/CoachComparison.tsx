import type { ReactNode } from "react";
import { CoachPerson, CoachRole, Team } from "@/lib/core/types";
import { formatMoney } from "@/lib/core/select";
import { coachHireYears, coachSchemeFit, resolvedCoach } from "@/lib/view/coachComparison";
import { Cell, Row, Table } from "./ui";

export interface CoachComparisonRow {
  key: string;
  label: string;
  person: CoachPerson | undefined;
  /** Incumbent and planned hires carry their real term; market bodies show the term a hire would get. */
  current: boolean;
  action?: ReactNode;
}

function signed(v: number): string {
  return v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2);
}

/**
 * Incumbent against candidates: profile dials, term, cash, scheme fit, and
 * the tendencies the sim would actually play with each in the chair (call
 * sheet overrides included).
 */
export function CoachComparison({
  team, role, rows,
}: {
  team: Team;
  role: CoachRole;
  rows: CoachComparisonRow[];
}) {
  const hasAction = rows.some((r) => r.action);
  return (
    <Table
      head={[
        "Coach", "Off", "Def", "Dev", "Agg", "Pass", "Shad", "Term", "Cash / yr", "Cash over term",
        "Scheme fit", "Plays: pass", "Plays: agg", "Plays: shad", ...(hasAction ? [""] : []),
      ]}
    >
      {rows.map((r) => {
        const p = r.person;
        const term = p ? (r.current ? p.yearsRemaining : coachHireYears(p, role)) : 0;
        const plays = resolvedCoach(team, role, p);
        return (
          <Row key={r.key}>
            <Cell align="left" className="whitespace-nowrap">
              <div className="font-medium">{p?.name ?? "Vacant"}</div>
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">{r.label}</div>
            </Cell>
            <Cell>{p ? p.offense : "—"}</Cell>
            <Cell>{p ? p.defense : "—"}</Cell>
            <Cell>{p ? p.development : "—"}</Cell>
            <Cell>{p ? p.aggression : "—"}</Cell>
            <Cell>{p ? signed(p.passBias) : "—"}</Cell>
            <Cell>{p ? p.shadowTendency.toFixed(2) : "—"}</Cell>
            <Cell>{p ? `${term} yr` : "—"}</Cell>
            <Cell>{p ? formatMoney(p.salary) : "—"}</Cell>
            <Cell>{p ? formatMoney(p.salary * term) : "—"}</Cell>
            <Cell className="whitespace-normal min-w-40 text-left">{coachSchemeFit(team, p, role)}</Cell>
            <Cell>{signed(plays.passBias)}</Cell>
            <Cell>{Math.round(plays.aggression)}</Cell>
            <Cell>{plays.shadowTendency.toFixed(2)}</Cell>
            {hasAction && <Cell>{r.action}</Cell>}
          </Row>
        );
      })}
    </Table>
  );
}
