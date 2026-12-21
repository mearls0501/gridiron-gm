/**
 * Contract review dialogs: the preview is the outcome.
 *
 * Each preview runs the real writer on a copy. Confirming adopts that copy.
 * These checks hold the preview to the writer the desks used to call
 * directly (Offer / Meet asking at #196 prices, Restructure, Void years, the
 * July 15 tag extension, FA bids and signings), refusals included, and
 * prove previewing never touches the live franchise or its RNG.
 *
 * Run: npx tsx lib/view/contractProposal.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { refreshUserDepthChart } from "../core/generate";
import { Rng } from "../core/rng";
import { Contract, GameState, LEAGUE_MINIMUM, Player } from "../core/types";
import {
  applyFranchiseTag, applyRestructure, applyTagExtension, applyVoidYears, askingPrice,
  expireContracts, extensionAskingApy, isOfficeExtensionEligible, officeExtensionTerms,
  restructurePreview, addVoidYearsPreview, signPlayer, submitOfficeOffer, tagExtensionTerms,
} from "../core/offseason/contracts";
import { faPool, placeUserBid } from "../core/offseason/freeAgency";
import { openFaBidding, runFreeAgencyOpen } from "../core/offseason";
import { capHit, deadMoney } from "../core/select";
import { adoptPlannedState } from "./rosterRepair";
import {
  chargeSchedule, contractTotals, extensionComparison, guaranteeChange, newlyGuaranteedBalance, planContractProposal, planFreeAgentOffer, restructureSummary,
} from "./contractProposal";
import { screenCap, screenContract, screenCapHit } from "./resignStep";

function ok(label: string) { console.log("ok   ", label); }
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

function own(st: GameState): Player[] {
  return st.players.filter((p) => p.teamId === st.userTeamId && !p.retired && !p.prospect && p.contract);
}

/** Adopt a plan into a copy of the live franchise, the way the dialog's Confirm does. */
function confirmed(st: GameState, planned: GameState): GameState {
  const target = structuredClone(st);
  adoptPlannedState(target, planned);
  return target;
}

const st = newGame({ seed: 1344531619 });
// An extension can newly guarantee existing base as well as new money.
{
  const old = { ...own(st)[0].contract!, years: 2, yearsRemaining: 2,
    signingBonus: 0, baseSalary: [8000000,9000000], guaranteedYears: 0 };
  const deal = { ...old, years: 4, yearsRemaining: 4,
    baseSalary: [...old.baseSalary,7000000,8000000], guaranteedYears: 3 };
  assert.equal(newlyGuaranteedBalance(st,old,deal),17000000);
  assert.equal(newlyGuaranteedBalance(st,{...old,guaranteedYears:1},deal),9000000);
  assert.equal(newlyGuaranteedBalance({...st,phase:"offseason-tag"},old,deal),9000000);
  assert.equal(newlyGuaranteedBalance(st,old,{...deal,guaranteedYears:0}),0);
  const risk = extensionComparison(st,old,{...deal,apy:7500000},
    {...deal,apy:8000000,baseSalary:[8000000,9000000,8000000,8000000],guaranteedYears:0});
  assert.equal(risk.firstYear,st.season+2);
  assert.equal(extensionComparison({...st,phase:"offseason-tag"},old,deal,deal).firstYear,st.season+2);
  assert.equal(extensionComparison({...st,phase:"offseason-fa"},old,deal,deal).firstYear,st.season+3);
  assert.equal(risk.savings,1000000);
  assert.equal(risk.extraRisk,24000000);
  assert.equal(risk.atLimit,false);
  assert.equal(extensionComparison(st,old,deal,deal).extraRisk,0);
  assert.deepEqual(guaranteeChange(st,old,deal),{ total:24000000,change:24000000 });
  assert.deepEqual(guaranteeChange(st,{...old,guaranteedYears:1},deal),
    { total:24000000,change:16000000 });
  assert.deepEqual(guaranteeChange({...st,phase:"offseason-tag"},old,deal),
    { total:16000000,change:16000000 });
  assert.deepEqual(guaranteeChange(st,old,{...deal,guaranteedYears:0}),
    { total:0,change:0 });
}

const before = JSON.stringify(st);
const rngBefore = st.rngState;

// (1) Offer and Meet asking: preview contract = post-confirm contract = the
// direct submitOfficeOffer write, at #196 prices.
{
  const p = own(st).find((x) => isOfficeExtensionEligible(st, x) && planContractProposal(st, "meet-asking", x.id).ok);
  assert.ok(p, "need an extendable player");
  const terms = officeExtensionTerms(st, st.userTeamId, p);
  const ask = extensionAskingApy(st, st.userTeamId, p);
  for (const [kind, meet] of [["offer", false], ["meet-asking", true]] as const) {
    const plan = planContractProposal(st, kind, p.id);
    assert.equal(plan.ok, true, plan.message);
    assert.ok(plan.state && plan.after);
    const live = structuredClone(st);
    const direct = submitOfficeOffer(live, live.userTeamId, p.id, meet);
    assert.equal(direct.ok, true);
    assert.equal(plan.message, direct.message, `${kind} toast is the writer's`);
    const after = confirmed(st, plan.state);
    const adopted: Contract | null = after.players.find((x) => x.id === p.id)!.contract;
    assert.deepEqual(plain(plan.after), plain(adopted), `${kind}: preview contract = confirmed contract`);
    assert.deepEqual(plain(after), plain(live), `${kind}: confirm = the live writer, whole franchise`);
    const apy = meet ? Math.max(ask, terms.apy) : terms.apy;
    assert.equal(contractTotals(plan.after)!.totalCash, apy * terms.years, `${kind} pays ${apy}/yr (#196)`);
    assert.equal(plan.roomAfter, screenCap(after).space, `${kind}: cap room shown = cap room after`);
  }
  assert.equal(JSON.stringify(st), before, "previewing an offer leaves the live franchise alone");
  ok("Offer / Meet asking previews equal the confirmed contract at #196 prices");
}

// (2) A refused preview is the writer's refusal, and has nothing to adopt.
{
  const p = own(st).find((x) => isOfficeExtensionEligible(st, x))!;
  const broke = structuredClone(st);
  broke.teams[broke.userTeamId].capCarryover = -10_000_000_000;
  const brokeBefore = JSON.stringify(broke);
  for (const [kind, meet] of [["offer", false], ["meet-asking", true]] as const) {
    const plan = planContractProposal(broke, kind, p.id);
    const direct = submitOfficeOffer(structuredClone(broke), broke.userTeamId, p.id, meet);
    assert.equal(direct.ok, false);
    assert.equal(plan.ok, false);
    assert.equal(plan.message, direct.message, `${kind}: refusal text is the writer's`);
    assert.equal(plan.state, null);
    assert.equal(plan.after, null);
  }
  const tagged = structuredClone(st);
  const t = own(tagged).sort((a, b) => b.ovr - a.ovr)[0];
  t.contract!.yearsRemaining = 1;
  t.contract!.baseSalary = [t.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const rng = new Rng(tagged.rngState);
  assert.equal(applyFranchiseTag(tagged, tagged.userTeamId, t.id, rng).ok, true);
  tagged.rngState = rng.state;
  const refused = planContractProposal(tagged, "offer", t.id);
  assert.equal(refused.ok, false);
  assert.equal(refused.message, submitOfficeOffer(structuredClone(tagged), tagged.userTeamId, t.id, false).message);
  assert.equal(JSON.stringify(broke), brokeBefore);
  ok("a refused preview carries the writer's refusal and no plan");
}

// (3) Restructure and Void years: preview = outcome.
{
  for (const kind of ["restructure", "void"] as const) {
    const p = own(st).find((x) => (kind === "restructure" ? restructurePreview : addVoidYearsPreview)(st, st.userTeamId, x).ok);
    assert.ok(p, `need a ${kind} target`);
    const plan = planContractProposal(st, kind, p.id);
    assert.equal(plan.ok, true, plan.message);
    const live = structuredClone(st);
    const r = kind === "restructure"
      ? applyRestructure(live, live.userTeamId, p.id)
      : applyVoidYears(live, live.userTeamId, p.id);
    assert.equal(r.ok, true);
    const after = confirmed(st, plan.state!);
    assert.deepEqual(plain(plan.after), plain(after.players.find((x) => x.id === p.id)!.contract));
    assert.deepEqual(plain(after), plain(live), `${kind}: confirm = the live writer`);
    assert.ok(plan.roomAfter > plan.roomBefore, `${kind} frees room now`);
  }
  // Visual review 2026-12-09: a restructure moves base into bonus and leaves
  // the value left on the deal alone. The dialog used to add the raw
  // `signingBonus` field, which a mid-contract restructure grosses up over
  // the years already charged, so "Total cash" rose by the converted amount
  // times elapsed/spread. The cap charges themselves were always right.
  const mid = own(st).find((x) => x.contract!.years > x.contract!.yearsRemaining
    && restructurePreview(st, st.userTeamId, x).ok);
  assert.ok(mid, "need a mid-contract restructure target");
  const rp = planContractProposal(st, "restructure", mid.id);
  const moved = restructurePreview(st, st.userTeamId, mid).convert;
  const tb = contractTotals(rp.before)!, ta = contractTotals(rp.after)!;
  assert.ok(Math.abs(ta.totalCash - tb.totalCash) <= 1, `value left unchanged (${tb.totalCash} → ${ta.totalCash})`);
  assert.equal(tb.baseLeft - ta.baseLeft, moved, "base left drops by the converted amount");
  assert.ok(Math.abs(ta.signingBonus - tb.signingBonus - moved) <= 1, "bonus to charge rises by the converted amount");
  const sumCharges = (c: Contract | null) => chargeSchedule(c, st).reduce((n, r) => n + r.cap, 0);
  assert.ok(Math.abs(sumCharges(rp.after) - sumCharges(rp.before)) <= 2, "writer: total cap charges unchanged");
  assert.match(restructureSummary(rp.before, rp.after), /stays/);
  ok("restructure dialog totals: value left unchanged, base → bonus by the converted amount");

  // Void years: the schedule ends on the acceleration the roll books as dead.
  const p = own(st).find((x) => addVoidYearsPreview(st, st.userTeamId, x).ok)!;
  const plan = planContractProposal(st, "void", p.id);
  const rows = chargeSchedule(plan.after, st);
  const last = rows.at(-1)!;
  assert.equal(last.acceleration, true);
  assert.equal(last.base, 0);
  const rolled = structuredClone(plan.state!);
  const team = rolled.teams[rolled.userTeamId];
  const deadBefore = JSON.stringify(team.deadCap ?? null);
  const realYears = rows.filter((r) => !r.acceleration);
  for (const row of realYears) {
    const c = rolled.players.find((x) => x.id === p.id)!.contract;
    assert.equal(capHit(c), row.cap, `void schedule ${row.season} cap`);
    assert.equal(deadMoney(c), row.dead, `void schedule ${row.season} dead`);
    expireContracts(rolled);
    rolled.season++;
  }
  assert.equal(rolled.players.find((x) => x.id === p.id)!.contract, null);
  assert.notEqual(JSON.stringify(team.deadCap ?? null), deadBefore, "acceleration lands as dead cap");
  assert.equal(JSON.stringify(st), before);
  ok("Restructure / Void previews equal their outcomes; the schedule rolls like expireContracts");
}

// (4) July 15 tag extension draws from the parent stream: the preview's
// draw is the confirmed draw, and the live rngState does not move.
{
  const tg = newGame({ seed: 1 });
  const p = tg.players.filter((x) => x.teamId === tg.userTeamId && !x.retired && !x.prospect && x.contract)
    .sort((a, b) => b.ovr - a.ovr)[0];
  p.age = 25;
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const rng = new Rng(tg.rngState);
  assert.equal(applyFranchiseTag(tg, tg.userTeamId, p.id, rng).ok, true);
  tg.rngState = rng.state;
  expireContracts(tg);
  tg.phase = "offseason-final";
  const tgBefore = JSON.stringify(tg);
  const terms = tagExtensionTerms(tg, tg.userTeamId, p);
  const plan = planContractProposal(tg, "tag-extension", p.id);
  assert.equal(plan.ok, true, plan.message);
  assert.equal(JSON.stringify(tg), tgBefore, "previewing the extension leaves live state and rngState alone");
  const live = structuredClone(tg);
  const r = new Rng(live.rngState);
  assert.equal(applyTagExtension(live, live.userTeamId, p.id, r).ok, true);
  live.rngState = r.state;
  const after = confirmed(tg, plan.state!);
  assert.deepEqual(plain(plan.after), plain(after.players.find((x) => x.id === p.id)!.contract));
  assert.deepEqual(plain(after), plain(live), "tag extension: confirm = the live writer, rngState included");
  assert.equal(plan.after!.years, terms.years);
  assert.equal(contractTotals(plan.after)!.totalCash, terms.apy * terms.years);
  ok("tag-extension preview equals its outcome, RNG draw included");
}

// (5) Free agency: a signing out of the market and a bid in it.
{
  const fa = structuredClone(st);
  // Open a roster spot so the signing is legal.
  const spare = own(fa).sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
  spare.teamId = null;
  spare.contract = null;
  const free = fa.players.filter((p) => p.teamId === null && !p.retired && !p.prospect)
    .filter((p) => p.id !== spare.id)
    .sort((a, b) => askingPrice(fa, a) - askingPrice(fa, b) || a.id - b.id)[0];
  assert.ok(free, "need a street free agent");
  const faBefore = JSON.stringify(fa);
  const asking = askingPrice(fa, free);
  const plan = planFreeAgentOffer(fa, free.id, 2, asking);
  assert.equal(JSON.stringify(fa), faBefore);
  assert.equal(plan.ok, true, plan.message);
  assert.equal(plan.bidding, false);
  const live = structuredClone(fa);
  const rng = new Rng(live.rngState);
  assert.equal(signPlayer(live, free.id, live.userTeamId, 2, asking, rng).ok, true);
  live.rngState = rng.state;
  // The writer then slots him at healthy standing (playtest 2 minor 6).
  refreshUserDepthChart(live, live.teams[live.userTeamId]);
  const after = confirmed(fa, plan.state!);
  assert.deepEqual(plain(after), plain(live), "signing: confirm = signPlayer");
  assert.deepEqual(plain(plan.contract), plain(after.players.find((x) => x.id === free.id)!.contract));
  const pricey = fa.players.filter((p) => p.teamId === null && !p.retired && !p.prospect)
    .sort((a, b) => askingPrice(fa, b) - askingPrice(fa, a) || a.id - b.id)[0];
  const lowApy = Math.round(askingPrice(fa, pricey) * 0.5);
  const low = planFreeAgentOffer(fa, pricey.id, 2, lowApy);
  const lowDirect = signPlayer(structuredClone(fa), pricey.id, fa.userTeamId, 2, lowApy, new Rng(fa.rngState));
  assert.equal(lowDirect.ok, false);
  assert.equal(low.ok, false);
  assert.equal(low.message, lowDirect.reason);

  const market = structuredClone(st);
  runFreeAgencyOpen(market);
  market.phase = "offseason-fa";
  openFaBidding(market);
  const pool = faPool(market).filter((p) => !p.retired && !p.prospect && p.teamId === null)
    .sort((a, b) => askingPrice(market, a) - askingPrice(market, b) || a.id - b.id);
  const [first, second] = pool;
  assert.ok(placeUserBid(market, first.id, 2, askingPrice(market, first)).ok);
  const mBefore = JSON.stringify(market);
  const bid = planFreeAgentOffer(market, second.id, 3, askingPrice(market, second));
  assert.equal(JSON.stringify(market), mBefore);
  assert.equal(bid.ok, true, bid.message);
  assert.equal(bid.bidding, true);
  assert.ok(bid.reserved > 0, "the other outstanding bid holds room");
  const liveBid = structuredClone(market);
  assert.ok(placeUserBid(liveBid, second.id, 3, askingPrice(market, second)).ok);
  assert.deepEqual(plain(confirmed(market, bid.state!)), plain(liveBid), "bid: confirm = placeUserBid");
  assert.equal(bid.roomAfter, bid.roomBefore - bid.reserved - capHit(bid.contract));
  const top = pool.at(-1)!;
  const under = Math.round(askingPrice(market, top) * 0.5);
  const refused = planFreeAgentOffer(market, top.id, 3, under);
  const refusedDirect = placeUserBid(structuredClone(market), top.id, 3, under);
  assert.equal(refusedDirect.ok, false);
  assert.equal(refused.ok, false);
  assert.equal(refused.message, refusedDirect.reason);
  assert.equal(JSON.stringify(market), mBefore);
  ok("FA signing and bid previews equal their writers; refusals carry the writer's reason");
}

assert.equal(JSON.stringify(st), before, "no preview wrote to the live franchise");
assert.equal(st.rngState, rngBefore, "no preview moved the live RNG");
console.log("CONTRACT PROPOSALS PASSED: preview = outcome for Offer, Meet asking, Restructure, Void, Tag extension and FA; live state and RNG untouched");

{
  const st = newGame({ seed: 42 });
  const player = own(st).find(p => p.contract!.yearsRemaining > 1)!;
  const c = player.contract!;
  c.weeksBefore = 9;
  st.phase = "regular";
  const [current] = chargeSchedule(c, st);
  assert.equal(current.base, Math.round(c.baseSalary[0] / 2));
  assert.equal(current.cap, capHit(c));
  st.phase = "offseason-tag";
  const projected = screenContract(st, player)!;
  assert.equal(projected.yearsRemaining, c.yearsRemaining - 1);
  assert.equal(projected.baseSalary[0], c.baseSalary[1]);
  assert.equal(projected.guaranteedYears, Math.max(0, c.guaranteedYears - 1));
  assert.equal(capHit(projected), screenCapHit(st, player));
  assert.equal(chargeSchedule(c, st)[0].cap, capHit(projected));
  assert.equal(c.weeksBefore, 9);
}
