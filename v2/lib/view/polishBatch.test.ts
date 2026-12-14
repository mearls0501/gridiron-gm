/**
 * Playtest polish batch (playtests 2026-12-06 and 2026-12-08). View and
 * copy only: every helper here reads the save and writes nothing.
 *
 * Covers: review dialogs in the future tense before Confirm; one league-year
 * helper for every contract schedule; the outstanding-bid guarantee equals
 * the review dialog's; full playoff round names; deterministic CPU offer
 * reasons; the scouting item is never urgent and sits apart from decisions;
 * the overpaying line only mentions a sweetener when there is one; the news
 * feed prints the user's scouted read, not the stored grade; the FA rookie
 * bill names compensatory picks; ledger loss reasons and causes; camp and
 * season roster limits named apart; the Waivers card ignores the user's own
 * cuts; restructure release copy follows the numbers; derived phase copy;
 * the holdout pause and demand endings on the hub; the coach term.
 *
 * Run: npx tsx lib/view/polishBatch.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { Rng } from "../core/rng";
import { buildActionItems } from "../core/season/briefing";
import { ensureFaState } from "../core/offseason/freeAgency";
import { applyFranchiseTag, askingPrice, expireContracts, restructurePreview } from "../core/offseason/contracts";
import { makeContract, defaultGuaranteedYears } from "../core/generate";
void makeContract;
import { playerName, presentedOvr } from "../core/ratings";
import { knowsTrueRatings, visibleOvr } from "../core/scouting";
import { rosterIssues } from "../core/select";
import { GameState, TradeOffer } from "../core/types";
import {
  bidGuaranteed, capLeagueYear, chargeSchedule, contractTotals, pendingMessage, planContractProposal,
  planFreeAgentOffer, restructureReleaseNote,
} from "./contractProposal";
import { simRoundLabel } from "./simMenu";
import { offerReason } from "./offerReason";
import { splitInbox, holdoutPauseNote, demandEndingsNow } from "./weeklyAttention";
import { overpayingLine, OVERPAYING_LINE } from "./tradeRead";
import { presentNewsRatings } from "./newsRatings";
import { rookieBillCompNote, rookieBillSigningWarning } from "./rookieBill";
import { describeLedgerEntry, ledgerCountFor, presentDecisionOutcomes } from "./ledger";
import { claimableWaivers } from "./waiverDesk";
import { offseasonPhaseCopy } from "./phaseCopy";
import { fmtDec, fmtInt, fmtPct, fmtSigned, fmtSignedMoney, formatMoney, trueMinus } from "./format";
import { capSpaceTone, rosterRoomTone, signTone } from "./tone";

function ok(label: string) { console.log("ok   ", label); }
const snap = (s: GameState) => JSON.stringify(s);
const own = (s: GameState) => s.players.filter((p) => p.teamId === s.userTeamId && !p.retired && !p.prospect && p.contract);

// ---- Review dialogs: future tense before Confirm ---------------------------
{
  assert.equal(pendingMessage("Extended Al Bo — 4yr / $10.0M per year"), "Extends Al Bo — 4yr / $10.0M per year");
  assert.equal(pendingMessage("Al Bo extended — 4yr"), "Extends Al Bo — 4yr");
  assert.equal(pendingMessage("Restructured Al Bo — saved $3.00M this season"), "Restructures Al Bo — saves $3.00M this season");
  assert.equal(pendingMessage("Added 2 void years to Al Bo — saved $1.00M this season"), "Adds 2 void years to Al Bo — saves $1.00M this season");
  assert.equal(pendingMessage("Signed Al Bo — 2 years at $1.00M per year"), "Signs Al Bo — 2 years at $1.00M per year");
  assert.equal(
    pendingMessage("Bid submitted for Al Bo — 2yr at $1.00M. Advance the market to see if it holds."),
    "Places a bid for Al Bo — 2yr at $1.00M. Advance the market after confirming to see if it holds.",
  );
  assert.equal(pendingMessage("Something else"), "Something else");
  const st = newGame({ seed: 7 });
  const p = own(st)[0];
  const plan = planContractProposal(st, "offer", p.id);
  if (plan.ok) assert.doesNotMatch(pendingMessage(plan.message), /^(Extended|Signed|Restructured)/);
  ok("review dialogs say what will happen, not what happened");
}

// ---- One league-year helper ------------------------------------------------
{
  const c = makeContract(new Rng(1), 5_000_000, 3, 2026, 1);
  const at = (phase: GameState["phase"]) => chargeSchedule(c, { season: 2026, phase })[0].season;
  assert.equal(capLeagueYear({ season: 2026, phase: "regular" }), 2026);
  assert.equal(capLeagueYear({ season: 2026, phase: "preseason" }), 2026);
  for (const ph of ["offseason-tag", "offseason-fa", "offseason-draft", "offseason-final"] as const) {
    assert.equal(capLeagueYear({ season: 2026, phase: ph }), 2027, ph);
  }
  assert.equal(at("regular"), 2026);
  assert.equal(at("offseason-fa"), 2027, "a free-agent bid's first year is the coming league year");
  assert.equal(at("offseason-final"), 2027, "the July 15 extension's first year is the coming league year");
  const next = { ...c, startsNextLeagueYear: true };
  assert.equal(chargeSchedule(next, { season: 2026, phase: "offseason-tag" })[0].season, 2027, "tag-window re-sign");
  ok("re-sign, FA bid and tag extension schedules start on the same league year");
}

// ---- Outstanding bid guarantee = review dialog's ------------------------------
{
  const st = newGame({ seed: 11 });
  st.phase = "offseason-fa";
  ensureFaState(st);
  st.teams[st.userTeamId].capCarryover = 80_000_000;
  const spare = own(st).sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
  spare.teamId = null;
  const pool = st.players.filter((p) => p.teamId === null && !p.retired && !p.prospect && p.id !== spare.id)
    .map((p) => ({ p, ask: askingPrice(st, p) }))
    .sort((a, b) => a.ask - b.ask || a.p.id - b.p.id);
  const picks = [pool[0], pool.find((x) => x.ask > 4_500_000), pool.find((x) => x.ask > 13_000_000)].filter(Boolean);
  let checked = 0;
  for (const [i, x] of picks.entries()) {
    const years = [1, 3, 5][i];
    const apy = Math.ceil(x!.ask / 50_000) * 50_000;
    const plan = planFreeAgentOffer(st, x!.p.id, years, apy);
    if (!plan.ok || !plan.bidding) continue;
    const bid = plan.state!.fa!.bids.find((b) => b.playerId === x!.p.id && b.teamId === st.userTeamId)!;
    assert.equal(bidGuaranteed(bid, st.season), contractTotals(plan.contract)!.guaranteed, `${years}yr $${apy}`);
    if (defaultGuaranteedYears(apy, years) > 0) assert.ok(bidGuaranteed(bid, st.season) > bid.signingBonus, "guarantee is more than the bonus");
    checked++;
  }
  assert.ok(checked >= 2, `checked ${checked} bids`);
  ok("the outstanding-bids Guarantee column is the review dialog's guarantee");
}

// ---- Full round names ----------------------------------------------------------
{
  assert.equal(simRoundLabel("WC"), "Sim Wild Card Round");
  assert.equal(simRoundLabel("DIV"), "Sim Divisional Round");
  assert.equal(simRoundLabel("CONF"), "Sim Conference Championship");
  assert.equal(simRoundLabel("SB"), "Sim Championship");
  const re = /^(Sim .* Round|Sim (Conference )?Championship|Sim Wild Card \(your bye\)|Continue league: )/;
  for (const r of ["WC", "DIV", "CONF", "SB"] as const) assert.match(simRoundLabel(r), re, "e2e playoff selector still matches");
  ok("playoff sim buttons use full round names");
}

// ---- CPU offer reasons: deterministic, by the deal ------------------------------
{
  const st = newGame({ seed: 3 });
  const uid = st.userTeamId;
  const before = snap(st);
  const rng = st.rngState;
  const mine = own(st);
  const young = mine.filter((p) => p.age <= 24).sort((a, b) => b.ovr - a.ovr)[0];
  const old = mine.filter((p) => p.age >= 29).sort((a, b) => b.ovr - a.ovr)[0];
  assert.ok(young && old, "need a young and a veteran player");
  const reasons = new Set<string>();
  let id = 1;
  for (const t of st.teams) {
    if (t.id === uid) continue;
    for (const p of [young, old]) {
      const offer: TradeOffer = {
        id: id++, fromTeamId: t.id, toTeamId: uid, season: st.season, week: st.week,
        give: [{ kind: "pick", season: st.season, round: 3, originalTeamId: t.id }],
        get: [{ kind: "player", playerId: p.id }],
        rationale: "We like the age profile and we have the room to be patient with him.",
      };
      const r = offerReason(st, offer);
      assert.equal(offerReason(st, offer), r, "same deal, same reason");
      if (p.age > 25) assert.doesNotMatch(r, /age profile/, `no age-profile line for a ${p.age}-year-old`);
      reasons.add(r);
    }
  }
  assert.ok(reasons.size >= 3, `reasons vary by the deal (${reasons.size} distinct)`);
  const picksOnly: TradeOffer = {
    id: 999, fromTeamId: (uid + 1) % 32, toTeamId: uid, season: st.season, week: st.week,
    give: [], get: [{ kind: "pick", season: st.season, round: 2, originalTeamId: uid }], rationale: "stored line",
  };
  assert.equal(offerReason(st, picksOnly), "stored line", "pick offers keep the stored line");
  assert.equal(snap(st), before, "reading reasons writes nothing");
  assert.equal(st.rngState, rng, "and draws nothing");
  ok(`CPU offer reasons follow the deal (${reasons.size} distinct), deterministically`);
}

// ---- Scouting item: never urgent, apart from decisions -------------------------
{
  const st = newGame({ seed: 5 });
  st.phase = "regular";
  st.week = 2;
  const { action } = buildActionItems(st);
  const scouting = action.filter((a) => a.category === "scouting");
  assert.ok(scouting.length >= 1, "the scouting window is listed");
  assert.ok(scouting.every((a) => !a.urgent), "never urgent");
  const split = splitInbox(action, true);
  assert.deepEqual(split.calendar, scouting);
  assert.ok(!split.choices.some((a) => a.category === "scouting"), "not among the decisions");
  assert.ok(!split.choices.some((a) => a.category === "demand"), "demand summaries give way to per-player rows");
  ok("the scouting window is a non-urgent calendar note");
}

// ---- Sweetener line ---------------------------------------------------------------
{
  assert.equal(overpayingLine(2), OVERPAYING_LINE);
  assert.doesNotMatch(overpayingLine(1), /sweetener/);
  assert.doesNotMatch(overpayingLine(0), /sweetener/);
  ok("the overpaying line names a sweetener only when one is in the deal");
}

// ---- News feed prints the scouted read -------------------------------------------
{
  const st = newGame({ seed: 9 });
  const cpu = st.players.find((p) => p.teamId !== null && p.teamId !== st.userTeamId && !p.prospect && p.pos !== "K" && p.pos !== "P"
    && st.players.filter((q) => playerName(q) === playerName(p) && q.pos === p.pos).length === 1)!;
  const line = `Trade: AAA receive ${playerName(cpu)} (${cpu.pos}, ${cpu.ovr}) from BBB for 2026 R3 (BBB)`;
  const shown = presentNewsRatings(st, line);
  assert.ok(!knowsTrueRatings(st, cpu));
  assert.ok(shown.includes(`${playerName(cpu)} (${cpu.pos}, ${visibleOvr(st, cpu)})`), shown);
  const signed = `AAA signed ${playerName(cpu)} (${cpu.pos}, ${cpu.ovr} OVR) — 2yr / $1.0M per year`;
  assert.ok(presentNewsRatings(st, signed).includes(`(${cpu.pos}, ${visibleOvr(st, cpu)} OVR)`));
  const k = own(st).find((p) => p.pos === "K")!;
  assert.ok(presentNewsRatings(st, `${playerName(k)} (K, ${k.ovr}) retires at 38.`).includes(`(K, ${presentedOvr("K", k.ovr)})`),
    "own specialist: stored grade, presented");
  assert.equal(presentNewsRatings(st, "Nobody Here (QB, 77) retires."), "Nobody Here (QB) retires.", "unknown name: no number");
  assert.equal(presentNewsRatings(st, "CLE 24, PIT 17"), "CLE 24, PIT 17");
  ok("the news feed shows the user's scouted rating, never the stored grade of a fogged player");
}

// ---- Rookie bill: FA wording names compensatory picks ---------------------------
{
  const st = newGame({ seed: 2 });
  st.phase = "offseason-fa";
  assert.equal(rookieBillCompNote(st), " (before any compensatory picks)");
  const w = rookieBillSigningWarning(st, 5_000_000, 0);
  if (w) assert.match(w, /\(before any compensatory picks\)\. You'd be/);
  st.phase = "offseason-draft";
  assert.equal(rookieBillCompNote(st), "");
  st.phase = "offseason-tag";
  assert.equal(rookieBillCompNote(st), "", "tag-window copy unchanged");
  ok("the FA rookie-bill estimate says it is before compensatory picks");
}

// ---- Ledger: loss reasons, causes, player link -----------------------------------
{
  const st = newGame({ seed: 4 });
  const p = st.players.find((x) => x.teamId === null && !x.prospect && !x.retired) ?? own(st)[0];
  const rival = (st.userTeamId + 1) % 32;
  const abbr = st.teams[rival].abbr;
  const base = { s: st.season, w: 0, ph: 5 };
  st.ledger = [
    { ...base, k: "bid", p: [p.id], n: [3, 5000] },
    { ...base, k: "bidLost", a: 1, c: "fa", p: [p.id], t: rival, n: [3, 6000] },
  ];
  assert.match(describeLedgerEntry(st, st.ledger[1]), new RegExp(`outbid: ${abbr} offered \\$6\\.00M/yr to your \\$5\\.00M/yr`));
  st.ledger[1].n = [3, 4000];
  assert.match(describeLedgerEntry(st, st.ledger[1]), new RegExp(`he chose ${abbr} over your \\$1\\.00M/yr more`));
  delete st.ledger[1].n;
  assert.match(describeLedgerEntry(st, st.ledger[1]), new RegExp(`${abbr} signed him before your bid was answered`));
  assert.equal(ledgerCountFor(st, p.id), 2);

  const q = own(st)[0];
  st.ledger = [{ s: st.season, w: 0, ph: 0, k: "sign", a: 1, c: "autofix", p: [q.id] }];
  const out = presentDecisionOutcomes(st, st.season);
  assert.equal(out.length, 1);
  assert.equal(out[0].by, "Game");
  assert.equal(out[0].cause, "Auto-fix you applied", "the Season Review panel uses the ledger's label");
  ok("ledger rows carry the FA loss reason and the Auto-fix label; player pages can count their rows");
}

// ---- Camp vs season roster limits -------------------------------------------------
{
  const st = newGame({ seed: 6 });
  st.phase = "offseason-final";
  const cut = own(st).slice(0, 8);
  for (const p of cut) p.teamId = null;
  const under = rosterIssues(st, st.userTeamId).find((i) => i.kind === "underLimit")!;
  assert.match(under.message, /\/90/);
  assert.match(under.message, /8 short of the 53-man season roster/);
  assert.doesNotMatch(under.message, /\/53/);
  assert.match(under.detail!, /Sign 8 more players to reach 53 for the season/);
  st.phase = "regular";
  const season = rosterIssues(st, st.userTeamId).find((i) => i.kind === "underLimit")!;
  assert.match(season.message, /\/53/);
  ok("camp under-limit copy names the 90-man camp and the 53-man season apart");
}

// ---- Waivers card ---------------------------------------------------------------------
{
  const st = newGame({ seed: 8 });
  const mine = own(st)[0];
  const theirs = st.players.find((p) => p.teamId !== null && p.teamId !== st.userTeamId)!;
  st.waivers = [{ playerId: mine.id, originalTeamId: st.userTeamId }];
  assert.equal(claimableWaivers(st), 0, "only your own cut: no card");
  st.waivers.push({ playerId: theirs.id, originalTeamId: theirs.teamId! });
  assert.equal(claimableWaivers(st), 1);
  ok("the Waivers card counts only players you could claim");
}

// ---- Restructure release copy follows the numbers ------------------------------------
{
  const st = newGame({ seed: 1 });
  const p = own(st).find((x) => restructurePreview(st, st.userTeamId, x).ok)!;
  const plan = planContractProposal(st, "restructure", p.id);
  assert.ok(plan.ok, plan.message);
  const note = restructureReleaseNote(plan.before, plan.after, st);
  const a = contractTotals(plan.before)!, b = contractTotals(plan.after)!;
  if (b.deadNow === a.deadNow) assert.match(note, /unchanged/);
  else assert.match(note, /more dead money/);
  assert.doesNotMatch(note, /more expensive/);
  const same = restructureReleaseNote(plan.before, plan.before, st);
  assert.match(same, /unchanged/, "no change in dead money is said as such");
  ok(`restructure release copy matches the dead-money figures (${note})`);
}

// ---- Phase copy derived from the save -----------------------------------------------
{
  const tg = newGame({ seed: 1 });
  tg.phase = "offseason-tag";
  assert.equal(offseasonPhaseCopy(tg, "FALLBACK").description, "FALLBACK");
  const p = own(tg).sort((a, b) => b.ovr - a.ovr)[0];
  p.age = 25;
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0]];
  const rng = new Rng(tg.rngState);
  assert.equal(applyFranchiseTag(tg, tg.userTeamId, p.id, rng).ok, true);
  const tagged = offseasonPhaseCopy(tg, "FALLBACK");
  assert.match(tagged.description, new RegExp(`You tagged ${playerName(p)}`));
  assert.doesNotMatch(tagged.hint ?? "", /Tag one name/);
  expireContracts(tg);
  tg.phase = "offseason-final";
  const camp = offseasonPhaseCopy(tg, "FALLBACK");
  assert.match(camp.description, /1 tag extension to decide/);
  ok("phase card text follows what the GM has already done");
}

// ---- Holdout pause and demand endings on the hub -------------------------------------
{
  const st = newGame({ seed: 12 });
  st.phase = "regular";
  st.week = 3;
  const qb = own(st).filter((p) => p.pos === "QB").sort((a, b) => b.ovr - a.ovr || a.id - b.id)[0];
  qb.psychology = { holdout: true, reason: "money", filedSeason: st.season, filedWeek: 3, teamId: st.userTeamId };
  st.settings = { ...(st.settings!), pauseOnStarterHoldout: false };
  assert.equal(holdoutPauseNote(st), null, "setting off: no note");
  st.settings = { ...(st.settings!), pauseOnStarterHoldout: true };
  const note = holdoutPauseNote(st);
  assert.ok(note, "setting on and a starter newly out: the hub says why the sim stopped");
  assert.match(note!, new RegExp(`${playerName(qb)} began a holdout`));
  qb.psychology.filedWeek = 1;
  assert.equal(holdoutPauseNote(st), null, "an older holdout did not stop this sim");

  const before = snap(st);
  st.ledger = [
    { s: st.season, w: 3, ph: 1, k: "holdoutEnd", a: 1, c: "paid", p: [qb.id] },
    { s: st.season, w: 2, ph: 1, k: "requestEnd", a: 1, c: "role", p: [qb.id] },
    { s: st.season, w: 3, ph: 1, k: "holdoutEnd", a: 1, c: "report", p: [qb.id] },
  ];
  const ends = demandEndingsNow(st);
  assert.equal(ends.length, 1, "this week's endings only; auto-reports have their own line");
  assert.match(ends[0].text, /holdout ended · his pay now meets the market/);
  void before;
  ok("the hub names a holdout pause and confirms demands that ended this week");
}

// Design-system pass (2026-12-10): one number format and one tone rule set.
{
  const M = "\u2212";
  assert.equal(fmtInt(33486), "33,486");
  assert.equal(fmtInt(-1200), `${M}1,200`);
  assert.equal(fmtInt(-0), "0");
  assert.equal(fmtDec(-0.004, 2), "0.00", "no negative zero");
  assert.equal(fmtDec(-0.5, 1), `${M}0.5`);
  assert.equal(fmtSigned(0), "0");
  assert.equal(fmtSigned(12), "+12");
  assert.equal(fmtSigned(-158), `${M}158`);
  assert.equal(fmtSigned(-0.001, 2), "0.00");
  assert.equal(formatMoney(-6_150_000), `${M}$6.15M`);
  assert.equal(formatMoney(795_000), "$795K");
  assert.equal(formatMoney(-200), `${M}$200`);
  assert.equal(fmtSignedMoney(4_900_000), "+$4.90M");
  assert.equal(fmtSignedMoney(-850_000), `${M}$850K`);
  assert.equal(fmtSignedMoney(0), "$0");
  assert.equal(fmtPct(0.415), "41.5%");
  assert.equal(trueMinus("Save -$52.3M (-3)"), `Save ${M}$52.3M (${M}3)`);
  assert.equal(capSpaceTone(-1), "danger");
  assert.equal(capSpaceTone(43_000), "warning", "a sliver of room is not green");
  assert.equal(capSpaceTone(20_000_000), "success");
  assert.equal(signTone(0), "neutral", "a zero differential is neutral");
  assert.equal(rosterRoomTone(32, 53), "neutral", "a short roster in FA is not green");
  assert.equal(rosterRoomTone(53, 53), "warning");
  assert.equal(rosterRoomTone(54, 53), "danger");
  ok("number formats use a true minus and separators; tones mean one thing");
}

console.log("ok    polish batch");
