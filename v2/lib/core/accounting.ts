import type { GameState, Team } from "./types";

type Account = "paid" | "dead" | "retirement" | "rollover";
type Reason = "inherited guarantees" | "opening" | "salary" | "cut" | "trade" | "waiver" | "practice" | "expiry" | "retirement" | "replacement";
export interface Posting {
  playerId: number | null;
  account: Account;
  reason: Reason;
  amount: number;
  week: number;
}
export interface ClubBook {
  year: number;
  rows: Posting[];
  prior?: { year: number; paid: number; dead: number };
}

function balance(t: Team, account: Account): number {
  switch (account) {
    case "dead": return t.deadCap ?? 0;
    case "paid": return t.salaryPaidOut ?? 0;
    case "retirement": return t.retirementDeadPending ?? 0;
    case "rollover": return t.rolloverDeadPending ?? 0;
  }
}

const accounts: Account[] = ["paid", "dead", "retirement", "rollover"];

// Adopt pre-journal balances once. Their original player attribution is unknown.
function openBook(state: GameState, t: Team): ClubBook {
  if (t.book) return t.book;
  const year = state.season + Number(["offseason-fa","offseason-draft","offseason-final"].includes(state.phase));
  const rows: Posting[] = [];
  for (const account of accounts) {
    const amount = balance(t,account);
    if (amount) rows.push({account, amount, week:0, playerId:null, reason:"opening"});
  }
  return t.book = {year, rows};
}

/** One writer for settled amounts and next-year reservations. Active
 * contracts remain the authoritative schedule for uncharged amounts. */
export function postCharge(state: GameState, id: number, account: Account, dollars: number,
  playerId: number | null, reason: Reason): void {
  const t = state.teams[id];
  const amount = Math.round(dollars);
  if (!t || amount === 0) return;
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Invalid contract charge.");
  if (state.economyVersion) openBook(state,t).rows.push({account,amount,week:state.week,playerId,reason});
  if (state.economyVersion === 2 && reason === "waiver") t.guaranteesPaid = (t.guaranteesPaid ?? 0) + amount;
  const next = balance(t,account) + amount;
  switch (account) {
    case "paid": t.salaryPaidOut = next; break;
    case "dead": t.deadCap = next; break;
    case "retirement": t.retirementDeadPending = next; break;
    case "rollover": t.rolloverDeadPending = next; break;
  }
}

export function bookError(t: Team): string | null {
  if (!t.book) return null;
  const total = {paid:0,dead:0,retirement:0,rollover:0};
  for (const row of t.book.rows) {
    if (!accounts.includes(row.account) || !Number.isSafeInteger(row.amount) || row.amount <= 0)
      return `${t.abbr} has an invalid salary entry.`;
    total[row.account] += row.amount;
  }
  for (const a of accounts) {
    const gap = balance(t,a) - total[a];
    if (gap !== 0) return `${t.abbr} ${t.book.year} ${a} balance differs from its journal by $${gap}.`;
  }
  return null;
}

/** Called before clearing the old year's counters. Pending postings stay
 * separate until their matching liabilities become dead money at FA open. */
export function closeBook(state: GameState, t: Team): void {
  if (!state.economyVersion) return;
  const book = openBook(state,t);
  const error = bookError(t);
  if (error) throw new Error(error);
  const prior = {year:book.year, paid:balance(t,"paid"), dead:balance(t,"dead")};
  t.book = {year:state.season+1, prior, rows:book.rows.filter(r => r.account === "retirement" || r.account === "rollover")};
}

export function settlePending(state: GameState, t: Team): void {
  if (state.economyVersion) {
    const book = openBook(state,t);
    const error = bookError(t);
    if (error) throw new Error(error);
    book.rows = book.rows.map(r => r.account === "retirement" || r.account === "rollover"
      ? {...r, account:"dead"} : r);
  }
  t.deadCap = (t.deadCap ?? 0) + balance(t,"retirement") + balance(t,"rollover");
  t.retirementDeadPending = 0;
  delete t.rolloverDeadPending;
}

export function validateAccounting(state: GameState): void {
  if (state.economyVersion !== undefined && state.economyVersion !== 1 && state.economyVersion !== 2)
    throw new Error("This save uses an unsupported contract accounting version.");
  const dollars = (v:number) => Number.isSafeInteger(v) && v >= 0;
  if (state.closingRoom && (state.closingRoom.amounts.length !== state.teams.length ||
      !state.closingRoom.amounts.every(dollars))) throw new Error("Invalid closing cap balances.");
  if (state.veteranPremium !== undefined && (!Number.isFinite(state.veteranPremium) ||
      state.veteranPremium < 0 || state.veteranPremium > 0.25)) throw new Error("Invalid veteran market premium.");
  for (const t of state.teams) {
    if ((t.juneHolds?.length ?? 0) > 2 || t.juneHolds?.some(h =>
      ![h.hit,h.bonus,h.deferred].every(dollars) || h.hit < h.bonus || !h.deferred))
      throw new Error("Invalid June release charges.");
    for (const period of [t.cashPeriod,t.lastCashSettlement]) {
      if (period && (![period.cap,period.paid,period.distribution].every(dollars) ||
          period.through < period.start || period.through > period.end ||
          period.distribution !== (period.through === period.end ? Math.max(0,Math.round(period.cap*0.9)-period.paid) : 0)))
        throw new Error("Invalid cash settlement.");
    }
    if (![t.departedBonuses ?? 0,t.guaranteesPaid ?? 0].every(dollars)) throw new Error("Invalid player cash.");
    const error = bookError(t);
    if (error) throw new Error(error);
  }
  for (const p of state.players) {
    const c = p.contract;
    if (!c?.conversions) continue;
    const starts = new Set<number>();
    for (const part of c.conversions) {
      if (!Number.isSafeInteger(part.start) || part.start < 0 || part.start > c.years - c.yearsRemaining ||
          starts.has(part.start) || !Number.isSafeInteger(part.amount) || part.amount <= 0 ||
          !Number.isInteger(part.years) || part.years < 2 || part.years > 5 ||
          part.start + part.years > c.years + (c.voidYears ?? 0) ||
          !Number.isSafeInteger(part.earned) || part.earned < 0 || part.teamId !== p.teamId) {
        throw new Error(`Invalid bonus allocation for player #${p.id}.`);
      }
      starts.add(part.start);
    }
  }
}
