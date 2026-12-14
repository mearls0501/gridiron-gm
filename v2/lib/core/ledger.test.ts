/**
 * Decision ledger (Port D6): recording, bounds, save round trip, purity.
 *
 * Run: npx tsx lib/core/ledger.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { Rng } from "./rng";
import { advance } from "./season/engine";
import { advanceOffseason } from "./offseason";
import { cutPlayer, expireContracts, signPlayer } from "./offseason/contracts";
import { fillGamedayInactives } from "./inactives";
import { designateIr, placeOnPs } from "./rosterStatus";
import { fireCoach } from "./coaches";
import { isStarter, moneyDiscontent, plantDemand, resolveDemand, runPsychology } from "./psychology";
import { submitWaiverClaim } from "./waivers";
import {
  beginUserAction, campaignOf, endUserAction, LEDGER_PER_SEASON, LEDGER_PHASES, LEDGER_SEASONS,
  recordLedger, setLedgerRecording, watchUserClub,
} from "./ledger";
import { GameState, LedgerEntry, Player } from "./types";
import { isActiveRoster } from "./select";
import { encodeSave, decodeSave } from "../store/codec";
import { migrate } from "../store/save";
import { presentLedger, describeLedgerEntry, presentDecisionOutcomes } from "../view/ledger";

const SEED = 20261207;

/** The store's `apply`, without React or IndexedDB. */
function act(st: GameState, fn: (s: GameState) => unknown, cause?: string): LedgerEntry[] {
  const n = st.ledger?.length ?? 0;
  const before = beginUserAction(st);
  let ok = true;
  try {
    // A refused action still runs the diff, which must find nothing.
    fn(st);
  } catch {
    ok = false;
  }
  endUserAction(st, before, ok, cause);
  return (st.ledger ?? []).slice(n);
}

const fresh = () => newGame({ seed: SEED });
const userRoster = (st: GameState) =>
  st.players.filter((p) => p.teamId === st.userTeamId && !p.retired && !p.prospect && isActiveRoster(p));
const freeAgent = (st: GameState) =>
  st.players.find((p) => p.teamId === null && !p.retired && !p.prospect && !st.waivers?.some((w) => w.playerId === p.id))!;
const otherClub = (st: GameState) => (st.userTeamId + 1) % st.teams.length;
const worst = (ps: Player[]) => ps.slice().sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];

// ---------------------------------------------------------------------------
// 1. Each user kind is recorded once, with the right fields.
// ---------------------------------------------------------------------------
{
  const st = fresh();
  const victim = worst(userRoster(st));
  const cut = act(st, (s) => cutPlayer(s, victim.id));
  assert.equal(cut.length, 1);
  assert.equal(cut[0].k, "cut");
  assert.deepEqual(cut[0].p, [victim.id]);

  // Waiver claim submitted on a player another club cut.
  const theirs = worst(st.players.filter((p) => p.teamId === otherClub(st) && !p.retired && isActiveRoster(p)));
  cutPlayer(st, theirs.id);
  const claim = act(st, (s) => submitWaiverClaim(s, theirs.id));
  assert.equal(claim.length, 1);
  assert.equal(claim[0].k, "claim");
  assert.equal(claim[0].c, "submit");

  const fa = freeAgent(st);
  const rows = act(st, (s) => signPlayer(s, fa.id, s.userTeamId, 2, 1_500_000, new Rng(s.rngState)));
  assert.equal(rows.length, 1, "one row for a signing");
  assert.equal(rows[0].k, "sign");
  assert.deepEqual(rows[0].p, [fa.id]);
  assert.equal(rows[0].n?.[0], 2);
  assert.equal(rows[0].a, undefined, "the user acted");
  assert.equal(rows[0].s, st.season);
  assert.equal(LEDGER_PHASES[rows[0].ph], st.phase);



  // Practice squad.
  const young = worst(userRoster(st));
  const ps = act(st, (s) => placeOnPs(s, young.id));
  assert.equal(ps.length, 1);
  assert.equal(ps[0].k, "ps");

  // Budget, scheme, focus, coach.
  const budget = act(st, (s) => { s.teams[s.userTeamId].staff = { development: 40, scouting: 20, training: 20, scheme: 20 }; });
  assert.deepEqual(budget.map((r) => [r.k, r.n]), [["budget", [40, 20, 20, 20]]]);
  const focusId = userRoster(st)[0].id;
  const focus = act(st, (s) => { s.teams[s.userTeamId].devFocus = [focusId]; });
  assert.deepEqual(focus.map((r) => [r.k, r.p]), [["focus", [focusId]]]);
  const oc = st.teams[st.userTeamId].coaches?.oc;
  assert.ok(oc, "new game has an OC");
  const fired = act(st, (s) => fireCoach(s, s.userTeamId, "oc"));
  assert.equal(fired.length, 1);
  assert.equal(fired[0].k, "coach");
  assert.equal(fired[0].c, "oc");
  assert.deepEqual(fired[0].nm, ["", oc!.name]);

  // Depth: a starter swap is one row; swapping back is a no-op that removes it.
  const team = st.teams[st.userTeamId];
  const qbs = team.depthChart.QB.slice();
  assert.ok(qbs.length >= 2);
  const swap = act(st, (s) => { const c = s.teams[s.userTeamId].depthChart.QB; [c[0], c[1]] = [c[1], c[0]]; });
  assert.equal(swap.length, 1);
  assert.equal(swap[0].k, "depth");
  assert.deepEqual(swap[0].p, [qbs[1]]);
  assert.deepEqual(swap[0].q, [qbs[0]]);
  const n = st.ledger!.length;
  act(st, (s) => { const c = s.teams[s.userTeamId].depthChart.QB; [c[0], c[1]] = [c[1], c[0]]; });
  assert.equal(st.ledger!.length, n - 1, "a swap undone in the same week leaves no row");
  // A backup reshuffle is not a decision that matters.
  const deep = team.depthChart.WR;
  assert.ok(deep.length >= 5);
  const backups = act(st, (s) => { const c = s.teams[s.userTeamId].depthChart.WR; [c[3], c[4]] = [c[4], c[3]]; });
  assert.equal(backups.length, 0, "reordering backups records nothing");

  // Contracts: re-sign (expiring), extend, restructure, void, tag, option.
  const [a, b, c, d] = userRoster(st).filter((p) => p.contract && p.contract.yearsRemaining >= 2);
  const resign = act(st, (s) => {
    const p = s.players.find((x) => x.id === a.id)!;
    p.contract!.yearsRemaining = 1;
  });
  assert.equal(resign.length, 0, "a shorter deal is the annual roll, not a decision");
  const re = act(st, (s) => {
    const p = s.players.find((x) => x.id === a.id)!;
    p.contract!.yearsRemaining = 4;
    p.contract!.baseSalary = [2e6, 3e6, 4e6, 5e6];
  });
  assert.deepEqual(re.map((r) => [r.k, r.p, r.n?.[0]]), [["resign", [a.id], 4]]);
  const ext = act(st, (s) => {
    const p = s.players.find((x) => x.id === b.id)!;
    p.contract!.yearsRemaining += 2;
    p.contract!.baseSalary = [...p.contract!.baseSalary, 9e6, 9e6];
  });
  assert.deepEqual(ext.map((r) => r.k), ["extend"]);
  const restr = act(st, (s) => {
    const p = s.players.find((x) => x.id === c.id)!;
    p.contract!.baseSalary = [p.contract!.baseSalary[0] / 2, ...p.contract!.baseSalary.slice(1)];
  });
  assert.deepEqual(restr.map((r) => r.k), ["restructure"]);
  assert.ok(restr[0].n![1] < restr[0].n![0], "cap hit before → after");
  const voids = act(st, (s) => {
    const p = s.players.find((x) => x.id === d.id)!;
    p.contract!.voidYears = (p.contract!.voidYears ?? 0) + 2;
    p.contract!.signingBonus += 1e6;
  });
  assert.deepEqual(voids.map((r) => r.k), ["void"]);
  const tagged = act(st, (s) => {
    s.franchiseTags = [...(s.franchiseTags ?? []), { season: s.season, teamId: s.userTeamId, playerId: a.id, consecutiveTags: 1 }];
    const p = s.players.find((x) => x.id === a.id)!;
    p.contract!.yearsRemaining = 1;
    p.contract!.baseSalary = [30e6];
  });
  assert.deepEqual(tagged.map((r) => r.k), ["tag"], "a tag is a tag, not a restructure");
  const option = act(st, (s) => {
    s.fifthYearOptions = [...(s.fifthYearOptions ?? []), { season: s.season, teamId: s.userTeamId, playerId: b.id, pickedUp: true }];
    const p = s.players.find((x) => x.id === b.id)!;
    p.contract!.yearsRemaining += 1;
    p.contract!.baseSalary = [...p.contract!.baseSalary, 12e6];
  });
  assert.deepEqual(option.map((r) => [r.k, r.n]), [["option", [1]]], "an option is an option, not an extension");

  // Trade: players both ways plus a pick out, one row with the partner.
  const other = otherClub(st);
  const mine = worst(userRoster(st));
  const theirsP = worst(st.players.filter((p) => p.teamId === other && !p.retired && isActiveRoster(p)));
  const pick = st.pickOwners!.find((r) => r.teamId === st.userTeamId)!;
  const trade = act(st, (s) => {
    s.players.find((x) => x.id === mine.id)!.teamId = other;
    s.players.find((x) => x.id === theirsP.id)!.teamId = s.userTeamId;
    s.pickOwners!.find((r) => r === pick)!.teamId = other;
  });
  assert.equal(trade.length, 1, "one row for the whole trade");
  assert.equal(trade[0].k, "trade");
  assert.equal(trade[0].t, other);
  assert.deepEqual(trade[0].p, [mine.id]);
  assert.deepEqual(trade[0].q, [theirsP.id]);
  assert.deepEqual(trade[0].n, [-(pick.season * 10000 + pick.round * 100 + pick.originalTeamId)]);
  assert.match(describeLedgerEntry(st, trade[0]), /^Traded with /);

  // Bids: placing then raising is one row; withdrawing in the same window erases it.
  st.phase = "offseason-fa";
  st.fa = { round: 1, maxRounds: 4, bids: [], complete: false } as unknown as GameState["fa"];
  const target = freeAgent(st);
  const bid1 = act(st, (s) => { s.fa!.bids.push({ teamId: s.userTeamId, playerId: target.id, years: 2, totalValue: 4e6, apy: 2e6, signingBonus: 0 }); });
  assert.deepEqual(bid1.map((r) => [r.k, r.n]), [["bid", [2, 2000]]]);
  const len = st.ledger!.length;
  act(st, (s) => { s.fa!.bids[0].apy = 3e6; });
  assert.equal(st.ledger!.length, len, "a raised bid amends its row");
  assert.deepEqual(st.ledger!.at(-1)!.n, [2, 3000]);
  act(st, (s) => { s.fa!.bids = []; });
  assert.equal(st.ledger!.length, len - 1, "a bid withdrawn in the same window leaves no row");

  // The chair.
  const hired = act(st, (s) => { s.userTeamId = other; });
  assert.deepEqual(hired.map((r) => [r.k, r.t]), [["hired", other]]);
}

// ---------------------------------------------------------------------------
// 2. No-ops and rejected actions record nothing.
// ---------------------------------------------------------------------------
{
  const st = fresh();
  assert.equal(act(st, () => undefined).length, 0, "no-op");
  const p = userRoster(st)[0];
  assert.equal(act(st, (s) => signPlayer(s, p.id, s.userTeamId, 2, 1e6, new Rng(s.rngState))).length, 0, "refused signing");
  assert.equal(act(st, (s) => cutPlayer(s, 999_999_999)).length, 0, "refused cut");
  assert.equal(act(st, (s) => designateIr(s, p.id)).length, 0, "refused IR (healthy)");
  assert.equal(act(st, (s) => { s.settings = { ...s.settings!, firingEnabled: !s.settings?.firingEnabled }; }).length, 0, "settings are not decisions");
  // A thrown action records nothing even when it mutated first.
  assert.equal(act(st, (s) => { s.teams[s.userTeamId].staff = { development: 70, scouting: 10, training: 10, scheme: 10 }; throw new Error("x"); }).length, 0);
  // A calendar step through apply records nothing as the user's.
  const fa = freeAgent(st);
  assert.equal(act(st, (s) => { cutPlayer(s, worst(userRoster(s)).id); signPlayer(s, fa.id, s.userTeamId, 1, 1e6, new Rng(s.rngState)); s.week += 1; }).length, 0);
  assert.equal((st.ledger ?? []).filter((e) => !e.a).length, 0);
}

// ---------------------------------------------------------------------------
// 3. On-behalf moves are the game's, and recorded once.
// ---------------------------------------------------------------------------
{
  const st = fresh();
  // Auto-fix: the user asked, the game chose.
  const victim = worst(userRoster(st));
  const fix = act(st, (s) => cutPlayer(s, victim.id), "autofix");
  assert.deepEqual(fix.map((r) => [r.k, r.a, r.c]), [["cut", 1, "autofix"]]);

  // Contract expiry.
  const exp = userRoster(st).find((p) => p.contract)!;
  exp.contract!.yearsRemaining = 1;
  exp.contract!.baseSalary = [exp.contract!.baseSalary[0]];
  const n0 = st.ledger!.length;
  watchUserClub(st, "expiry", () => expireContracts(st));
  const expiry = st.ledger!.slice(n0).find((r) => r.k === "expire")!;
  assert.ok(expiry, "expiry row");
  assert.equal(expiry.a, 1);
  assert.ok(expiry.p!.includes(exp.id));
  assert.equal(st.ledger!.slice(n0).filter((r) => r.k === "restructure").length, 0, "the roll of everyone else's deal is not recorded");

  // Gameday inactives the game filled.
  const gd = fresh();
  gd.phase = "regular";
  gd.week = 2;
  fillGamedayInactives(gd, gd.userTeamId);
  const ina = gd.ledger ?? [];
  assert.equal(ina.length, 1);
  assert.equal(ina[0].k, "inactives");
  assert.deepEqual(ina[0].p!.slice().sort(), (gd.teams[gd.userTeamId].inactives ?? []).slice().sort());
  // Nothing more to fill: no second row.
  fillGamedayInactives(gd, gd.userTeamId);
  assert.equal(gd.ledger!.filter((r) => r.k === "inactives").length, 1);
  st.phase = "regular";
  st.week = 2;

  // A game move inside a user action is recorded once, as the game's.
  const fa = freeAgent(st);
  const inner = act(st, (s) => watchUserClub(s, "waivers", () => { s.players.find((x) => x.id === fa.id)!.teamId = s.userTeamId; }));
  assert.deepEqual(inner.map((r) => [r.k, r.a, r.c]), [["sign", 1, "waivers"]]);
}

// ---------------------------------------------------------------------------
// 4. Demand lifecycle: filed, ended, and why.
// ---------------------------------------------------------------------------
{
  const st = fresh();
  st.phase = "regular";
  st.week = 3;
  const roster = userRoster(st).filter((p) => p.pos !== "K" && p.pos !== "P");
  const [h, r1, r2, r3] = roster;

  plantDemand(st, h.id, "holdout");
  const filed = st.ledger!.filter((e) => e.p?.[0] === h.id);
  assert.deepEqual(filed.map((e) => [e.k, e.a, e.c]), [["holdout", 1, "money"]]);
  resolveDemand(st, h.id);
  const ended = st.ledger!.filter((e) => e.p?.[0] === h.id).at(-1)!;
  assert.deepEqual([ended.k, ended.c], ["holdoutEnd", "extended"]);

  // Auto-report after the clock.
  plantDemand(st, r1.id, "holdout");
  st.players.find((p) => p.id === r1.id)!.psychology!.filedSeason = st.season - 1;
  st.psychTick = undefined;
  runPsychology(st);
  const report = st.ledger!.filter((e) => e.p?.[0] === r1.id && e.k === "holdoutEnd");
  assert.deepEqual(report.map((e) => e.c), ["report"]);

  // Traded away: the trade row is on record (the store's diff writes it
  // when the deal executes). A move with no trade on record is "left".
  plantDemand(st, r2.id, "tradeRequest", "role");
  recordLedger(st, { k: "trade", p: [r2.id], q: [], t: otherClub(st) });
  st.players.find((p) => p.id === r2.id)!.teamId = otherClub(st);
  st.psychTick = undefined;
  runPsychology(st);
  const traded = st.ledger!.filter((e) => e.p?.[0] === r2.id && e.k === "requestEnd");
  assert.deepEqual(traded.map((e) => [e.c, e.t]), [["traded", otherClub(st)]]);

  // Role restored: a starter whose role request is settled at evaluation.
  const starter = userRoster(st).find((p) => isStarter(st, p) && p.pos !== "K" && p.pos !== "P" && p.id !== r3.id
    && !p.psychology?.holdout && !moneyDiscontent(st, p))!;
  plantDemand(st, starter.id, "tradeRequest", "role");
  st.psychTick = undefined;
  runPsychology(st);
  const role = st.ledger!.filter((e) => e.p?.[0] === starter.id && e.k === "requestEnd");
  assert.deepEqual(role.map((e) => e.c), ["role"], "a starter's role request ends: role");
  // A demand at another club is not the user's ledger.
  const theirs = st.players.find((p) => p.teamId === otherClub(st) && !p.retired && isActiveRoster(p))!;
  const before = st.ledger!.length;
  plantDemand(st, theirs.id, "holdout");
  resolveDemand(st, theirs.id);
  assert.equal(st.ledger!.length, before);
}

// ---------------------------------------------------------------------------
// 5. Caps and trim.
// ---------------------------------------------------------------------------
{
  const st = fresh();
  st.phase = "regular";
  st.week = 1;
  const id = userRoster(st)[0].id;
  for (let i = 0; i < LEDGER_PER_SEASON; i++) recordLedger(st, { k: "inactives", a: 1, c: "gameday", p: [id] });
  for (let i = 0; i < 20; i++) recordLedger(st, { k: "sign", a: 1, c: "waivers", p: [id + i] });
  const season = st.ledger!.filter((e) => campaignOf(e) === st.season);
  assert.equal(season.length, LEDGER_PER_SEASON, "capped per season");
  assert.equal(season.filter((e) => e.k === "sign").length, 20, "low-value rows go first");

  for (let k = 1; k <= LEDGER_SEASONS + 2; k++) {
    st.season += 1;
    recordLedger(st, { k: "sign", a: 1, c: "waivers", p: [id] });
  }
  const kept = [...new Set(st.ledger!.map(campaignOf))];
  assert.equal(kept.length, LEDGER_SEASONS, "only the last seasons are kept");
  assert.equal(Math.min(...kept), st.season - LEDGER_SEASONS + 1);
}

// ---------------------------------------------------------------------------
// 6. Codec round trip and old saves.
// ---------------------------------------------------------------------------
{
  const st = fresh();
  act(st, (s) => { s.teams[s.userTeamId].staff = { development: 40, scouting: 20, training: 20, scheme: 20 }; });
  recordLedger(st, { k: "inactives", a: 1, c: "gameday", p: [1, 2] });
  const disk = JSON.parse(JSON.stringify(encodeSave(st)));
  const back = decodeSave(disk);
  assert.deepEqual(back.ledger, st.ledger, "ledger round-trips through the codec");

  const old = JSON.parse(JSON.stringify(encodeSave(fresh())));
  delete old.ledger;
  const loaded = migrate(decodeSave(old));
  assert.equal((loaded.ledger ?? []).filter((e) => !e.a).length, 0, "an old save has no reconstructed user rows");
  const view = presentLedger(loaded, { season: "all", group: "all", by: "all" });
  assert.ok(view.rows.length === 0 ? view.empty : true);
  assert.deepEqual(presentDecisionOutcomes(loaded, loaded.season), presentDecisionOutcomes(loaded, loaded.season));
}

// ---------------------------------------------------------------------------
// 6b. The view: filters, "why did this end?", decisions beside outcomes.
// ---------------------------------------------------------------------------
{
  const st = fresh();
  st.phase = "regular";
  st.week = 4;
  const p = userRoster(st).find((x) => x.contract && x.pos !== "K" && x.pos !== "P")!;
  plantDemand(st, p.id, "holdout");
  act(st, (s) => {
    const live = s.players.find((x) => x.id === p.id)!;
    live.contract!.yearsRemaining += 2;
    live.contract!.baseSalary = [...live.contract!.baseSalary, 20e6, 20e6];
  });
  resolveDemand(st, p.id);
  fillGamedayInactives(st, st.userTeamId);
  const all = presentLedger(st, { season: "all", group: "all", by: "all" });
  assert.equal(all.rows.length, st.ledger!.length);
  assert.equal(all.seasons[0], st.season);
  const end = all.rows.find((r) => r.text.includes("holdout ended"))!;
  assert.ok(end, "the ending is listed");
  assert.match(end.note ?? "", /^Your move on record: (Extended|Re-signed) /, "the ending names the user's extension");
  assert.equal(presentLedger(st, { season: "all", group: "demand", by: "all" }).rows.length, 2);
  assert.equal(presentLedger(st, { season: "all", group: "all", by: "You" }).rows.length, 1);
  assert.equal(presentLedger(st, { season: "all", group: "all", by: "all", player: p.id }).rows.length, 3);
  assert.ok(presentLedger(st, { season: st.season + 5, group: "all", by: "all" }).empty);
  const outcomes = presentDecisionOutcomes(st, st.season);
  assert.ok(outcomes.some((o) => o.by === "You" && /^(Extended|Re-signed)/.test(o.decision)), "the extension is a key decision");
  assert.ok(!outcomes.some((o) => o.decision.startsWith("Gameday")), "gameday fills are not season decisions");
  const filed = outcomes.find((o) => o.decision.includes("began a holdout"))!;
  assert.match(filed.outcome, /your extension paid him/);
}

// ---------------------------------------------------------------------------
// 7. Purity: the same seeded run with and without the ledger.
// ---------------------------------------------------------------------------
function scriptedRun(record: boolean): GameState {
  setLedgerRecording(record);
  try {
    const st = newGame({ seed: SEED + 1 });
    const start = st.season;
    const user = () => st.userTeamId;
    const moves: Record<string, (s: GameState) => unknown> = {
      "preseason": (s) => cutPlayer(s, worst(userRoster(s)).id),
      "regular:3": (s) => { const c = s.teams[user()].depthChart.RB; if (c.length > 1) [c[0], c[1]] = [c[1], c[0]]; },
      "regular:6": (s) => { s.teams[user()].staff = { development: 40, scouting: 20, training: 20, scheme: 20 }; },
      "offseason-fa": (s) => {
        const fa = freeAgent(s);
        return signPlayer(s, fa.id, user(), 1, 1_000_000, new Rng(s.rngState));
      },
    };
    const seen = new Set<string>();
    let guard = 0;
    while (guard++ < 80) {
      const key = st.phase === "regular" ? `regular:${st.week}` : st.phase;
      if (moves[key] && !seen.has(key)) {
        seen.add(key);
        act(st, moves[key]);
      }
      if (st.phase.startsWith("offseason")) advanceOffseason(st); else advance(st);
      if (st.season > start && st.phase === "regular" && st.week === 3) break;
    }
    return st;
  } finally {
    setLedgerRecording(true);
  }
}
{
  const on = scriptedRun(true);
  const off = scriptedRun(false);
  assert.ok(on.history.length >= 1, "the run crosses a season boundary");
  const ledger = on.ledger ?? [];
  assert.ok(ledger.some((e) => !e.a), "user rows recorded");
  assert.ok(ledger.some((e) => e.a && e.k === "inactives"), "gameday fills recorded");
  assert.ok(ledger.some((e) => e.a && e.c === "expiry"), "expiries recorded");
  assert.ok(ledger.some((e) => e.a && e.c === "cutdown"), "cutdown moves recorded");
  assert.ok(ledger.some((e) => e.a && e.k === "draft"), "simmed draft picks recorded");
  assert.equal(off.ledger, undefined, "recording off writes nothing");
  assert.equal(on.rngState, off.rngState, "rngState identical");
  // Wall-clock save metadata (`createdAt` / `updatedAt`) is not league state.
  const strip = (s: GameState) => {
    const c: Partial<GameState> = { ...s };
    delete c.ledger;
    delete c.createdAt;
    delete c.updatedAt;
    return JSON.stringify(c);
  };
  if (strip(on) !== strip(off)) {
    const a = JSON.parse(strip(on)), b = JSON.parse(strip(off));
    const diffs: string[] = [];
    const walk = (x: unknown, y: unknown, path: string) => {
      if (diffs.length > 10) return;
      if (JSON.stringify(x) === JSON.stringify(y)) return;
      if (x && y && typeof x === "object" && typeof y === "object") {
        for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk((x as never)[k], (y as never)[k], `${path}.${k}`);
      } else diffs.push(`${path}: ${JSON.stringify(x)?.slice(0, 80)} vs ${JSON.stringify(y)?.slice(0, 80)}`);
    };
    walk(a, b, "");
    console.error(diffs.join("\n"));
  }
  assert.ok(strip(on) === strip(off), "the league is identical apart from the ledger");
  for (const e of ledger) assert.ok(describeLedgerEntry(on, e).length > 0);
  console.log(`  purity: ${ledger.length} rows, ${JSON.stringify(ledger).length} bytes, state identical`);
}

console.log("LEDGER PASSED: kinds, no-ops, on-behalf, demands, caps, codec, purity");
