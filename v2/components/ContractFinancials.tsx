import { rolledContract } from "@/lib/view/resignStep";
import { chargedBase, departingPaidOut, departureBonus, releaseDead } from "@/lib/core/select";
import { Contract, GameState } from "@/lib/core/types";
import { formatMoney } from "@/lib/view/format";
import { chargeSchedule, contractTotals } from "@/lib/view/contractProposal";
import { Cell, Row, Table } from "./ui";
import { Term } from "./Term";
import type { GlossaryKey } from "@/lib/view/glossary";

/** Review-dialog rows that open a glossary definition. */
const LINE_TERM: Record<string, GlossaryKey | undefined> = {
  "Bonus still to charge": "signingBonus",
  "Guaranteed left": "guarantees",
  "Dead money if released now": "deadMoney",
};

/**
 * Before / after for one contract decision: value left, base, bonus, guarantees,
 * cap-room change, dead money, and the charge schedule year by year.
 * `after` is the deal the real writer produced on a copy.
 */
export function ContractFinancials({
  state, before, after, roomBefore, roomAfter, roomLabel = "Cap room",
}: {
  state: GameState;
  before: Contract | null;
  after: Contract | null;
  roomBefore: number;
  roomAfter: number;
  roomLabel?: string;
}) {
  const remaining = (deal: Contract | null) => {
    if (!deal) return null;
    const c = state.phase === "offseason-tag" && !deal.startsNextLeagueYear ? rolledContract(deal) : deal;
    if (!c) return null;
    const totals = {...contractTotals(c)!,deadNow:releaseDead(state,c),later:departureBonus(state,c).deferred};
    if (!c.weeksBefore) return totals;
    const prior = (c.baseSalary[0] ?? 0) - chargedBase(c);
    return { ...totals, baseLeft: totals.baseLeft - prior, totalCash: totals.totalCash - prior,
      guaranteed: totals.guaranteed - (c.guaranteedYears ? prior : 0) };
  };
  const a = remaining(before);
  const b = remaining(after);
  const alreadyPaid = before && after && !after.conversions?.length && (after.weeksBefore ?? 0) > (before.weeksBefore ?? 0)
    ? departingPaidOut(state, before) : 0;
  const oldRows = chargeSchedule(before, state);
  const newRows = chargeSchedule(after, state);
  const seasons = [...new Set([...oldRows, ...newRows].map((r) => r.season))].sort((x, y) => x - y);
  // An expiring deal has no league year left on this meter: its cash is
  // already paid, so its totals are not a comparison for the new deal.
  const expiring = !!before && oldRows.length === 0;
  const delta = roomAfter - roomBefore;
  const money = (v: number | undefined) => (v === undefined ? "—" : formatMoney(v));
  const cur = expiring ? undefined : a;
  const lines: [string, number | undefined, number | undefined][] = [
    ["Value left (base + bonus)", cur?.totalCash, b?.totalCash],
    ["Base salary left", cur?.baseLeft, b?.baseLeft],
    ["Bonus still to charge", cur?.signingBonus, b?.signingBonus],
    ["Guaranteed left", cur?.guaranteed, b?.guaranteed],
    ["Dead money if released now", a?.deadNow, b?.deadNow],
  ];
  if (a?.later || b?.later) lines.push(["Dead next year if released",a?.later,b?.later]);
  return (
    <div className="space-y-3 text-sm">
      <p>
        {roomLabel}: {formatMoney(roomBefore)} → <span className="font-semibold">{formatMoney(roomAfter)}</span>{" "}
        <span className={delta < 0 ? "text-[var(--color-bad)]" : delta > 0 ? "text-[var(--color-good)]" : "text-[var(--color-muted)]"}>
          ({delta >= 0 ? "+" : "−"}{formatMoney(Math.abs(delta))})
        </span>
      </p>
      <Table head={[<span key="term" className="sr-only">Term</span>, expiring ? "Current deal · expiring" : "Current deal", "After"]}>
        <Row>
          <Cell align="left">Years left</Cell>
          <Cell>{expiring ? 0 : a ? a.yearsRemaining : "—"}</Cell>
          <Cell>{b ? b.yearsRemaining : "—"}</Cell>
        </Row>
        {lines.map(([label, x, y]) => (
          <Row key={label}>
            <Cell align="left">{LINE_TERM[label] ? <Term k={LINE_TERM[label]}>{label}</Term> : label}</Cell>
            <Cell>{money(x)}</Cell>
            <Cell>{money(y)}</Cell>
          </Row>
        ))}
      </Table>
      {alreadyPaid > 0 && <p className="text-xs">The new deal covers the remaining weeks. The first year includes {formatMoney(alreadyPaid)} already paid under the old deal in the club charge. Base shown covers the new deal only.</p>}
      {seasons.length > 0 && (
        <Table head={["League year", "Current cap", "After club charge", "Base charged", "Dead if released"]}>
          {seasons.map((season) => {
            const o = oldRows.find((r) => r.season === season);
            const n = newRows.find((r) => r.season === season);
            return (
              <Row key={season}>
                <Cell align="left">{season}{n?.acceleration ? " · void acceleration" : ""}</Cell>
                <Cell>{o ? formatMoney(o.cap) : "—"}</Cell>
                <Cell>{n ? formatMoney(n.cap + (season === state.season ? alreadyPaid : 0)) : "—"}</Cell>
                <Cell>{n ? `${formatMoney(n.base)}${n.guaranteed ? " · gtd" : ""}` : "—"}</Cell>
                <Cell>{n ? formatMoney(n.dead) : "—"}</Cell>
              </Row>
            );
          })}
        </Table>
      )}
      {expiring && (
        <p className="text-xs text-[var(--color-muted)]" data-expiring-deal>
          His current deal expires; its cash is already paid, so only the new deal&apos;s totals are shown.
        </p>
      )}
      <p className="text-xs text-[var(--color-muted)]">
        Player cap charges only, assuming the deal is kept to term. A void-acceleration row is the
        leftover bonus that lands as dead cap when the playing years run out.
      </p>
    </div>
  );
}
