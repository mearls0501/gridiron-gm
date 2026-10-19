import { Contract } from "@/lib/core/types";
import { capHit, deadMoney, formatMoney, remainingBonusProration } from "@/lib/core/select";
import { contractTimeline } from "@/lib/view/contractProposal";
import { Cell, Row, Table } from "./ui";

export function ContractFinancials({ current, proposed, season }: { current: Contract | null; proposed: Contract; season: number }) {
  const old = contractTimeline(current, season), next = contractTimeline(proposed, season);
  const years = [...new Set([...old, ...next].map((r) => r.season))].sort();
  const guaranteedBase = proposed.baseSalary.slice(0, proposed.guaranteedYears).reduce((a, b) => a + b, 0);
  return <div className="space-y-3 text-xs">
    <p>Current cap {formatMoney(capHit(current))} → proposed {formatMoney(capHit(proposed))}. Release now: {formatMoney(deadMoney(current))} → {formatMoney(deadMoney(proposed))} dead cap.</p>
    <p>{proposed.guaranteedYears} guaranteed base year{proposed.guaranteedYears === 1 ? "" : "s"} · {formatMoney(guaranteedBase)} guaranteed base · {formatMoney(remainingBonusProration(proposed))} uncharged bonus.</p>
    <Table head={["Contract year", "Current cap", "Proposed cap", "Proposed base", "Dead if released"]}>{years.map((year) => { const a = old.find((r) => r.season === year), b = next.find((r) => r.season === year); return <Row key={year}><Cell>Year {year - season + 1}</Cell><Cell>{formatMoney(a?.cap ?? 0)}</Cell><Cell>{formatMoney(b?.cap ?? 0)}</Cell><Cell>{formatMoney(b?.base ?? 0)}{b?.guaranteed ? " · guaranteed" : ""}</Cell><Cell>{formatMoney(b?.dead ?? 0)}</Cell></Row>; })}</Table>
    <p className="text-[var(--color-muted)]">Player charges only, assuming each deal is kept to expiry. Year 1 is the next salary on each deal, including offseason quotes for the coming season. An expiry row with no base salary is remaining bonus accelerating into dead cap. Future club cap room is not forecast.</p>
  </div>;
}
