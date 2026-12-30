import type { ReactNode } from "react";
import { CoachPerson, CoachRole, Team } from "@/lib/core/types";
import { formatMoney, fmtDec, fmtSigned } from "@/lib/view/format";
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
  return fmtSigned(v, 2);
}

/**
 * Incumbent against candidates: profile dials, term, cash, scheme fit, and
 * the tendencies the sim would actually play with each in the chair (call
 * sheet overrides included).
 */
export function CoachComparison({
  team, role, rows, compact = false,
}: {
  team: Team;
  role: CoachRole;
  rows: CoachComparisonRow[];
  /**
   * Review dialogs: the dials, term, cash and fit only. The raw Pass / Shad
   * leans and the "Plays" columns stay on the market table.
   */
  compact?: boolean;
}) {
  const hasAction = rows.some((r) => r.action);
  const full = !compact;
  return (
    <Table
      head={[
        "Coach", role === "stc" ? "ST" : "Off", "Def", "Dev", "Agg", ...(full ? ["Pass", "Shad"] : []), "Term", "Cash / yr", "Cash over term",
        "Scheme fit", ...(full ? ["Plays: pass", "Plays: agg", "Plays: shad"] : []), ...(hasAction ? [""] : []),
      ]}
      // Phone: who, the two headline dials, cash and the Review button.
      cols={[
        "key", "key", "key", "sm", "sm", ...(full ? ["lg" as const, "lg" as const] : []), "sm", "key", "lg",
        "sm", ...(full ? ["lg" as const, "lg" as const, "lg" as const] : []), ...(hasAction ? ["key" as const] : []),
      ]}
      sticky={hasAction ? "both" : "first"}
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
            {full && <Cell>{p ? signed(p.passBias) : "—"}</Cell>}
            {full && <Cell>{p ? fmtDec(p.shadowTendency, 2) : "—"}</Cell>}
            <Cell>{p ? `${term} yr` : "—"}</Cell>
            <Cell>{p ? formatMoney(p.salary) : "—"}</Cell>
            <Cell>{p ? formatMoney(p.salary * term) : "—"}</Cell>
            <Cell className="whitespace-normal min-w-40 text-left">{coachSchemeFit(team, p, role)}</Cell>
            {full && <Cell>{signed(plays.passBias)}</Cell>}
            {full && <Cell>{Math.round(plays.aggression)}</Cell>}
            {full && <Cell>{fmtDec(plays.shadowTendency, 2)}</Cell>}
            {hasAction && <Cell>{r.action}</Cell>}
          </Row>
        );
      })}
    </Table>
  );
}
