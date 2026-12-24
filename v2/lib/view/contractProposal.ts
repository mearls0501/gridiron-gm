/**
 * Contract review dialogs: Offer, Meet asking, Restructure, Void years, the
 * franchise tag, the July 15 tag extension, and free-agent bids/signings.
 *
 * Every preview runs the real writer on a `structuredClone` of the live
 * franchise. What the dialog shows is the copy after the write, so the
 * preview is the outcome: confirming adopts that copy (`adoptPlannedState`)
 * instead of running the writer a second time. Nothing here touches the live
 * state or its `rngState`.
 *
 * Pricing is the contract office's (#196): Offer sends the club number
 * `officeExtensionTerms().apy`; Meet asking sends `max(ask, club number)`.
 * Both go through `submitOfficeOffer`. There is no editable amount.
 */
import { Contract, GameState, Player, MAX_CONTRACT_SHARE, salaryCap } from "../core/types";
import { Rng } from "../core/rng";
import { leagueYear } from "./leagueYear";
import { defaultGuaranteedYears, makeContract, refreshUserDepthChart } from "../core/generate";
import { startSeason, chargedBase, departureBonus, releaseDead, capHit, deadMoney, formatMoney, remainingBonusProration } from "../core/select";
import {
  rolledContract,
  addVoidYearsPreview,
  applyFranchiseTag,
  applyRestructure,
  applyTagExtension,
  comingYearCapHit,
  extensionAskingApy,
  applyVoidYears,
  restructurePreview,
  signPlayer,
  submitOfficeOffer,
} from "../core/offseason/contracts";
import { placeUserBid } from "../core/offseason/freeAgency";
import { screenCap, screenContract } from "./resignStep";
import { rookieBillSigningWarning } from "./rookieBill";

export type ContractProposalKind = "offer" | "security" | "counter" | "meet-asking" | "restructure" | "void" | "tag" | "tag-extension";

export const CONTRACT_PROPOSAL_ACTION: Record<ContractProposalKind, string> = {
  offer: "Offer",
  "meet-asking": "Meet asking",
  security: "Guarantee offer",
  counter: "Counteroffer",
  restructure: "Restructure",
  void: "Convert salary with void years",
  tag: "Franchise tag",
  "tag-extension": "Tag extension",
};

/**
 * The live writer for each kind, with the toast each desk already showed.
 * Mutates `s`. The plan below only ever calls this on a copy.
 */
export function runContractWriter(
  s: GameState, kind: ContractProposalKind, playerId: number,
): { ok: boolean; message: string } {
  const teamId = s.userTeamId;
  const p = s.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, message: "No such player" };
  const name = `${p.firstName} ${p.lastName}`;
  if (kind === "offer" || kind === "security" || kind === "counter" || kind === "meet-asking") {
    return submitOfficeOffer(s, teamId, playerId, kind === "meet-asking", kind === "counter", kind === "security");
  }
  if (kind === "restructure") {
    const preview = restructurePreview(s, teamId, p);
    const r = applyRestructure(s, teamId, playerId);
    if (!r.ok) return { ok: false, message: r.reason ?? "That deal could not be restructured." };
    return { ok: true, message: `Restructured ${name} — saved ${formatMoney(preview.savings)} ${s.phase === "offseason-tag" ? "next season" : "this season"}` };
  }
  if (kind === "void") {
    const preview = addVoidYearsPreview(s, teamId, p);
    const r = applyVoidYears(s, teamId, playerId);
    if (!r.ok) return { ok: false, message: r.reason ?? "Void years could not be added." };
    return {
      ok: true,
      message: `Added ${preview.add} void year${preview.add === 1 ? "" : "s"} to ${name} — saved ${formatMoney(preview.savings)} ${s.phase === "offseason-tag" ? "next season" : "this season"}`,
    };
  }
  if (kind === "tag") {
    // The hub's Tag button: parent stream, coming-year meter (`tagWindowCap`).
    const rng = new Rng(s.rngState);
    const r = applyFranchiseTag(s, teamId, playerId, rng, "comingYear");
    s.rngState = rng.state;
    if (!r.ok) return { ok: false, message: r.reason ?? "That player could not be tagged." };
    return { ok: true, message: `${name} is franchise-tagged — 1yr at ${formatMoney(p.contract?.baseSalary[0] ?? 0)}` };
  }
  // Tag extension draws its contract from the parent stream, as the Hub did.
  const rng = new Rng(s.rngState);
  const r = applyTagExtension(s, teamId, playerId, rng);
  s.rngState = rng.state;
  if (!r.ok) return { ok: false, message: r.reason ?? "That extension could not be completed." };
  const c = p.contract;
  return { ok: true, message: `${name} extended — ${c?.years ?? 0}yr` };
}

/**
 * A review dialog shows the writer's toast before anything is signed. The
 * toast is past tense ("Extended…", "Signed…") because it is also what the
 * hub says after Confirm. Before Confirm it reads as what will happen.
 * Unknown messages pass through unchanged.
 */
export function pendingMessage(message: string): string {
  const m = message.replace(/ — saved /, " — saves ");
  const rules: [RegExp, (...g: string[]) => string][] = [
    [/^Extended (.+)$/, (rest) => `Extends ${rest}`],
    [/^(.+) extended — (.+)$/, (name, rest) => `Extends ${name} — ${rest}`],
    [/^Restructured (.+)$/, (rest) => `Restructures ${rest}`],
    [/^Added (.+)$/, (rest) => `Adds ${rest}`],
    [/^Signed (.+)$/, (rest) => `Signs ${rest}`],
    [/^(.+) is franchise-tagged — (.+)$/, (name, rest) => `Tags ${name} — ${rest}`],
    [/^Bid submitted for (.+?)\. Advance the market to see if it holds\.$/,
      (rest) => `Places a bid for ${rest}. Advance the market after confirming to see if it holds.`],
  ];
  for (const [re, fn] of rules) {
    const hit = re.exec(m);
    if (hit) return fn(...hit.slice(1));
  }
  return m;
}

export interface ChargeRow {
  season: number;
  base: number;
  /** Cap charge that league year if he is kept. */
  cap: number;
  /** Dead cap if released at the start of that league year. */
  dead: number;
  partialGuarantee?: number;
  guaranteed: boolean;
  /** Void-year remainder that accelerates when the playing term ends. */
  acceleration: boolean;
}

/**
 * The league year the cap meter is charging right now. `state.season` only
 * rolls at the end of camp, but contracts roll when free agency opens
 * (`expireContracts`), so from free agency through camp the charges on the
 * books are the coming league year's. The tag window's meter is the coming
 * year too (`tagWindowCap`). Every review dialog labels its schedule from
 * here, so a re-sign in the tag window, a free-agent bid and a July 15
 * extension name the same year for the same charge.
 */
export function capLeagueYear(state: Pick<GameState, "season" | "phase">): number {
  // The one year rule lives in leagueYear.ts (playtest 3, m11).
  return leagueYear(state);
}

/**
 * Charges year by year, rolling a copy of the contract the way
 * `expireContracts` does. In the tag window the season is over, so the
 * schedule starts at the coming league year (the same meter as the desk).
 * Rows are labelled from `capLeagueYear`.
 */
export function chargeSchedule(c: Contract | null, state: Pick<GameState, "season" | "phase">): ChargeRow[] {
  if (!c) return [];
  const k: Contract = { ...c, baseSalary: [...c.baseSalary] };
  let season = capLeagueYear(state);
  if (k.startsNextLeagueYear) {
    delete k.startsNextLeagueYear;
    season = state.season + 1;
  } else if (state.phase === "offseason-tag") {
    rollContract(k);
  }
  const rows: ChargeRow[] = [];
  while (k.yearsRemaining > 0 && k.baseSalary.length > 0) {
    rows.push({
      season,
      base: chargedBase(k),
      cap: capHit(k),
      dead: deadMoney(k),
      ...(k.partialGuarantee && !k.guaranteedYears ? {partialGuarantee: Math.round(k.partialGuarantee * chargedBase(k) / k.baseSalary[0])} : {}),
      guaranteed: k.guaranteedYears > 0,
      acceleration: false,
    });
    rollContract(k);
    season++;
  }
  const leftover = Math.round(remainingBonusProration(k));
  if (leftover > 0) {
    rows.push({ season, base: 0, cap: leftover, dead: leftover, guaranteed: false, acceleration: true });
  }
  return rows;
}

function rollContract(k: Contract): void {
  k.yearsRemaining -= 1;
  k.baseSalary = k.baseSalary.slice(1);
  delete k.weeksBefore;
  if (!k.guaranteedYears) delete k.partialGuarantee;
  k.guaranteedYears = Math.max(0, k.guaranteedYears - 1);
}

export interface ContractTotals {
  yearsRemaining: number;
  /** Value left on the deal: base still to be paid plus bonus not yet charged. */
  totalCash: number;
  /** Base salary still to be paid. */
  baseLeft: number;
  /**
   * Signing bonus not yet charged to the cap (`remainingBonusProration`).
   * Includes outstanding allocations on later conversions.
   */
  signingBonus: number;
  /** Guaranteed base still owed plus the bonus not yet charged. */
  guaranteed: number;
  /** Dead cap if he were released today. */
  deadNow: number;
}

export function contractTotals(c: Contract | null): ContractTotals | null {
  if (!c) return null;
  const base = c.baseSalary.reduce((a, b) => a + b, 0);
  const gBase = (c.partialGuarantee ?? 0) + c.baseSalary.slice(0, c.guaranteedYears).reduce((a, b) => a + b, 0);
  const bonusLeft = Math.round(remainingBonusProration(c));
  return {
    yearsRemaining: c.yearsRemaining,
    totalCash: Math.round(base + bonusLeft),
    baseLeft: Math.round(base),
    signingBonus: bonusLeft,
    guaranteed: Math.round(gBase + bonusLeft),
    deadNow: deadMoney(c),
  };
}

// Use the same cap year and paid-week adjustments on the choice cards
// and the comparison table, including extensions during the tag window.
export function remainingDeal(state: GameState, deal: Contract | null) {
  if (!deal) return null;
  const c = state.phase === "offseason-tag" && !deal.startsNextLeagueYear ? rolledContract(deal) : deal;
  if (!c) return null;
  const totals = {...contractTotals(c)!,deadNow:releaseDead(state,c),later:departureBonus(state,c).deferred};
  if (!c.weeksBefore) return totals;
  const prior = (c.baseSalary[0] ?? 0) - chargedBase(c);
  return { ...totals, baseLeft: totals.baseLeft - prior, totalCash: totals.totalCash - prior,
    guaranteed: totals.guaranteed - (c.guaranteedYears ? prior : Math.round((c.partialGuarantee ?? 0) * prior / Math.max(1,c.baseSalary[0]))) };
}

export function guaranteeChange(state: GameState, before: Contract | null, after: Contract) {
  const prior = remainingDeal(state,before)?.guaranteed ?? 0;
  const total = remainingDeal(state,after)?.guaranteed ?? 0;
  return { total, change: total - prior };
}

/** Isolate the new exposure on years the team already had under contract.
 * Only use for extensions that preserve the prior salary schedule. */
export function newlyGuaranteedBalance(state: GameState, before: Contract, after: Contract) {
  const guaranteedYears = Math.min(before.yearsRemaining,after.guaranteedYears);
  return Math.max(0,guaranteeChange(state,before,{...before,guaranteedYears,partialGuarantee: guaranteedYears < before.yearsRemaining ? after.partialGuarantee : undefined}).change);
}

/** Compare the same added term. Use the live guarantee calculation, which
 * excludes base already paid and rolls the tag window forward. */
export function extensionComparison(state: GameState, old: Contract, club: Contract, asking: Contract) {
  const added = club.yearsRemaining - old.yearsRemaining;
  const newPay = (deal: Contract) => deal.baseSalary.slice(old.yearsRemaining).reduce((a,b) => a+b,0);
  const askTotal = newPay(asking);
  const annualAsk = askTotal / added;
  // The stored season rolls at cutdown, contracts roll at free agency.
  const left = remainingDeal(state,old)?.yearsRemaining ?? 0;
  const firstYear = capLeagueYear(state) + left;
  const cap = salaryCap(state.season, startSeason(state));
  return {
    firstYear,
    askShare: annualAsk / salaryCap(state.season + left, startSeason(state)),
    atLimit: annualAsk === Math.round(cap * MAX_CONTRACT_SHARE),
    savings: askTotal - newPay(club),
    extraRisk: guaranteeChange(state,old,club).total - guaranteeChange(state,old,asking).total,
  };
}

/**
 * One line for the restructure review: how much base becomes bonus, and that
 * the value left on the deal does not change. Read from the two contracts the
 * dialog already shows.
 */
export function restructureSummary(before: Contract | null, after: Contract | null): string {
  const a = contractTotals(before), b = contractTotals(after);
  if (!a || !b) return "";
  const moved = a.baseLeft - b.baseLeft;
  const drift = b.totalCash - a.totalCash;
  const same = Math.abs(drift) < 1000;
  return `${formatMoney(moved)} of base salary becomes bonus. `
    + (same
      ? `The value left on his deal stays ${formatMoney(b.totalCash)}; the bonus is charged evenly over the years left, which frees room ${after?.startsNextLeagueYear ? "next season" : "this season"}.`
      : `The value left on his deal goes ${formatMoney(a.totalCash)} → ${formatMoney(b.totalCash)}.`);
}

/**
 * What a standing free-agent bid guarantees: guaranteed base plus the signing
 * bonus, built the same way the bid review builds it (`planFreeAgentOffer`),
 * so the outstanding-bids table and the dialog show one number.
 */
export function bidGuaranteed(bid: { apy: number; years: number }, season: number): number {
  const c = makeContract(new Rng(1), bid.apy, bid.years, season, defaultGuaranteedYears(bid.apy, bid.years));
  return contractTotals(c)!.guaranteed;
}

/**
 * What a restructure does to the cost of releasing him, from the two
 * contracts the dialog already shows. "Gets more expensive" was printed even
 * when the dead money if released now did not move (the converted base was
 * already guaranteed); the cost lands in the later years instead.
 */
export function restructureReleaseNote(
  before: Contract | null, after: Contract | null, state: GameState,
): string {
  const a = remainingDeal(state,before), b = remainingDeal(state,after);
  if (!a || !b) return "";
  const oldTotal = a.deadNow + a.later, newTotal = b.deadNow + b.later;
  const now = newTotal - oldTotal;
  if (now > 0) {
    return `Releasing him now would leave ${formatMoney(now)} more dead money across all years (${formatMoney(oldTotal)} → ${formatMoney(newTotal)}).`;
  }
  if (now < 0) return `Total dead money across all years falls from ${formatMoney(oldTotal)} to ${formatMoney(newTotal)}.`;
  const old = new Map(chargeSchedule(before, state).map((r) => [r.season, r.dead]));
  const later = chargeSchedule(after, state).slice(1).find((r) => r.dead > (old.get(r.season) ?? 0));
  if (later) {
    return `Total dead money across all years if he is released now is unchanged (${formatMoney(newTotal)}). `
      + `Releasing him from the ${later.season} league year on costs more, because the moved charges land as dead cap.`;
  }
  return `Total dead money across all years if he is released is unchanged (${formatMoney(newTotal)} now).`;
}

export interface ContractProposalPlan {
  kind: ContractProposalKind;
  playerId: number;
  name: string;
  ok: boolean;
  /** The writer's toast on success, or its refusal. */
  message: string;
  /** The franchise after the write. Only set when `ok`. */
  state: GameState | null;
  before: Contract | null;
  after: Contract | null;
  roomBefore: number;
  roomAfter: number;
  /** Draft class this room still has to pay (`rookieBillSigningWarning`). */
  rookieWarning: string | null;
  /** Franchise tag only: the tender as the writer wrote it on the copy. */
  tag: TagPreview | null;
}

/**
 * What the franchise-tag review shows, all read from the copy the writer
 * tagged. The charge is his line on the tag-window meter (`comingYearCapHit`),
 * the same meter `roomBefore` / `roomAfter` come from (`screenCap`).
 */
export interface TagPreview {
  keepsTender?: boolean;
  testingMarket?: boolean;
  /** One-year tender salary. */
  tender: number;
  /** His cap charge in the coming league year once tagged. */
  charge: number;
  /** The league year that charge lands in (`capLeagueYear`). */
  leagueYear: number;
  /** 1 = first tag, 2 = second consecutive, 3 = third. */
  consecutive: number;
  /** His re-sign ask before the tag and on the tagged copy. */
  askBefore: number;
  askAfter: number;
}

function tagPreview(state: GameState, copy: GameState, playerId: number): TagPreview | null {
  const live = state.players.find((x) => x.id === playerId);
  const p = copy.players.find((x) => x.id === playerId);
  const entry = copy.franchiseTags?.find((t) => t.season === copy.season && t.playerId === playerId);
  if (!live || !p?.contract || !entry) return null;
  return {
    ...(state.settings?.difficulty ? {keepsTender:true,testingMarket:!!entry.testingMarket} : {}),
    tender: p.contract.baseSalary[0] ?? 0,
    charge: comingYearCapHit(copy, p),
    leagueYear: capLeagueYear(copy),
    consecutive: entry.consecutiveTags ?? 1,
    askBefore: extensionAskingApy(state, state.userTeamId, live),
    askAfter: extensionAskingApy(copy, copy.userTeamId, p),
  };
}

/** Run the real writer on a copy. Live state and `rngState` are untouched. */
export function planContractProposal(
  state: GameState, kind: ContractProposalKind, playerId: number,
): ContractProposalPlan {
  const copy = structuredClone(state);
  const live = state.players.find((x) => x.id === playerId) ?? null;
  const result = runContractWriter(copy, kind, playerId);
  const planned = copy.players.find((x) => x.id === playerId) ?? null;
  const roomBefore = screenCap(state).space;
  const roomAfter = result.ok ? screenCap(copy).space : roomBefore;
  return {
    kind,
    playerId,
    name: live ? `${live.firstName} ${live.lastName}` : "Unknown player",
    ok: result.ok,
    message: result.message,
    state: result.ok ? copy : null,
    before: state.phase === "offseason-tag" && (kind === "restructure" || kind === "void") && live && screenContract(state,live)
      ? { ...structuredClone(screenContract(state,live)!), startsNextLeagueYear: true }
      : live?.contract ? structuredClone(live.contract) : null,
    after: result.ok ? planned?.contract ?? null : null,
    roomBefore,
    roomAfter,
    rookieWarning: result.ok ? rookieBillSigningWarning(state, roomBefore, roomAfter) : null,
    tag: result.ok && kind === "tag" ? tagPreview(state, copy, playerId) : null,
  };
}

// ---------------------------------------------------------------------------
// Free agency
// ---------------------------------------------------------------------------

export function faMarketOpen(state: GameState): boolean {
  return !!state.fa && !state.fa.complete && state.phase === "offseason-fa";
}

/** Bid while the market is open; immediate signing otherwise. Mutates `s`. */
export function runFreeAgentWriter(
  s: GameState, p: Player, years: number, apy: number,
): { ok: boolean; message: string } {
  const name = `${p.firstName} ${p.lastName}`;
  if (faMarketOpen(s)) {
    const res = placeUserBid(s, p.id, years, apy);
    if (!res.ok) return { ok: false, message: res.reason ?? "That bid was rejected." };
    return {
      ok: true,
      message: `Bid submitted for ${name} — ${years}yr at ${formatMoney(apy)}. Advance the market to see if it holds.`,
    };
  }
  const rng = new Rng(s.rngState);
  const res = signPlayer(s, p.id, s.userTeamId, years, apy, rng);
  s.rngState = rng.state;
  if (!res.ok) return { ok: false, message: res.reason ?? "That offer was turned down." };
  // Slot him now, at healthy standing, so the newcomer is not placed above
  // a starter who is only hurt (playtest 2, minor 6).
  refreshUserDepthChart(s, s.teams[s.userTeamId]);
  return { ok: true, message: `Signed ${name} — ${years} year${years === 1 ? "" : "s"} at ${formatMoney(apy)} per year` };
}

export interface FreeAgentPlan {
  ok: boolean;
  message: string;
  bidding: boolean;
  state: GameState | null;
  /** The signed deal, or for a bid the deal the wave would write if it holds. */
  contract: Contract | null;
  roomBefore: number;
  /** Cap room after this deal and, for a bid, every other outstanding bid. */
  roomAfter: number;
  /** Cap held by the user's other outstanding bids. */
  reserved: number;
  /** Draft class this room still has to pay (`rookieBillSigningWarning`). */
  rookieWarning: string | null;
}

/** Same rules the bid/sign writer enforces, because it is that writer, on a copy. */
export function planFreeAgentOffer(
  state: GameState, playerId: number, years: number, apy: number,
): FreeAgentPlan {
  const bidding = faMarketOpen(state);
  const roomBefore = screenCap(state).space;
  const p = state.players.find((x) => x.id === playerId);
  const empty = {
    bidding, state: null, contract: null, roomBefore, roomAfter: roomBefore, reserved: 0, rookieWarning: null,
  };
  if (!p) return { ok: false, message: "No such player", ...empty };
  if (!Number.isFinite(years) || years < 1 || years > 6) return { ok: false, message: "Contracts run 1 to 6 years.", ...empty };
  if (!Number.isFinite(apy) || apy <= 0) return { ok: false, message: "Enter a salary greater than zero.", ...empty };
  const copy = structuredClone(state);
  const cp = copy.players.find((x) => x.id === playerId)!;
  const result = runFreeAgentWriter(copy, cp, years, apy);
  if (!result.ok) return { ok: false, message: result.message, ...empty };
  if (!bidding) {
    const roomAfter = screenCap(copy).space;
    return {
      ok: true, message: result.message, bidding, state: copy, contract: cp.contract,
      roomBefore, roomAfter, reserved: 0,
      rookieWarning: rookieBillSigningWarning(state, roomBefore, roomAfter),
    };
  }
  const mine = copy.fa!.bids.filter((b) => b.teamId === copy.userTeamId);
  const hit = (b: { apy: number; years: number }) =>
    capHit(makeContract(new Rng(1), b.apy, b.years, copy.season, defaultGuaranteedYears(b.apy, b.years)));
  const bid = mine.find((b) => b.playerId === playerId)!;
  const contract = makeContract(new Rng(1), bid.apy, bid.years, copy.season, defaultGuaranteedYears(bid.apy, bid.years));
  const reserved = mine.filter((b) => b.playerId !== playerId).reduce((n, b) => n + hit(b), 0);
  const roomAfter = roomBefore - reserved - capHit(contract);
  return {
    ok: true, message: result.message, bidding, state: copy, contract,
    roomBefore, roomAfter, reserved,
    rookieWarning: rookieBillSigningWarning(state, roomBefore, roomAfter),
  };
}
