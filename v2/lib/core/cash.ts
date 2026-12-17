import { chargedBase, teamCap, teamRoster } from "./select";
import type { Contract, GameState } from "./types";

export interface CashPeriod {
  start: number;
  end: number;
  cap: number;
  paid: number;
  assumedThrough?: number;
  through: number;
  distribution: number;
}

export function financialYear(s: GameState): number {
  return s.season + Number(s.phase.startsWith("offseason-") && s.phase !== "offseason-recap");
}

// CBA Art. 12 §9. Continue four-year windows after the published 2030 end.
export function cashWindow(year: number) {
  const start = year < 2027 ? 2021 + 3 * Math.floor((year - 2021) / 3)
    : 2027 + 4 * Math.floor((year - 2027) / 4);
  return {start, end:start + (year < 2027 ? 2 : 3)};
}

function bonuses(c: Contract, year: number): number {
  // Opening rosters lack payment dates. Only count a new, unelapsed deal.
  const paid = c.cashYear ?? (c.years === c.yearsRemaining ? c.signedSeason : -1);
  return (paid === year ? c.signingBonus : 0) +
    (c.conversions ?? []).reduce((n,b) => n + (b.season === year ? b.amount : 0),0);
}

// A departed player's original bonuses stay with the paying club. The cap
// accounting of those payments is independent of the year cash changed hands.
export function recordDeparture(s: GameState, id: number, c: Contract): void {
  if (s.economyVersion !== 2) return;
  const team = s.teams[id];
  const amount = bonuses(c,financialYear(s));
  if (amount) team.departedBonuses = (team.departedBonuses ?? 0) + amount;
}

export function cashStatus(s: GameState, id: number) {
  const year = financialYear(s);
  const team = s.teams[id];
  const {start,end} = cashWindow(year);
  const last = team.cashPeriod;
  const current = last?.start === start ? last : undefined;
  const closed = current?.through === year;
  const opening = current?.assumedThrough ?? (!current && year > start ? year-1 : undefined);
  const cap = teamCap(s,id).cap;
  const yearCap = (current?.cap ?? 0) + (closed ? 0 : cap);
  const active = teamRoster(s,id).reduce((sum,p) => {
    const c = p.contract;
    if (!c) return sum;
    const base = s.phase === "offseason-tag" ? (c.startsNextLeagueYear ||
      s.franchiseTags?.some(t=>t.season===s.season && t.playerId===p.id)
      ? c.baseSalary[0] : c.baseSalary[1]) ?? 0 : chargedBase(c);
    return sum + base + bonuses(c,year);
  },0);
  const settled = (s.phase === "offseason-tag" ? 0 : (team.salaryPaidOut ?? 0)) + (team.guaranteesPaid ?? 0);
  const paid = (current?.paid ?? 0) + (closed ? 0 : active + settled + (team.departedBonuses ?? 0));
  const minimum = Math.round(yearCap * 0.90);
  const shortfall = Math.max(0,minimum-paid);
  return {start,end,year,cap:yearCap,paid,minimum,shortfall,assumedThrough:opening,closed};
}

/** Book a club-level player distribution once. It never consumes cap room. */
export function closeCashYear(s: GameState): void {
  if (s.economyVersion !== 2) return;
  for (const t of s.teams) {
    const row = cashStatus(s,t.id);
    if (row.closed) continue;
    const {start,end,cap,paid,assumedThrough,year,shortfall} = row;
    const distribution = end === year ? shortfall : 0;
    t.cashPeriod = {start,end,cap,paid,assumedThrough,through:year,distribution};
    if (end === year) t.lastCashSettlement = {...t.cashPeriod};
    t.departedBonuses = 0;
    t.guaranteesPaid = 0;
  }
}
