/**
 * Playtest 2 (2026-12-08) roster-behaviour minors, and playtest 1 minor 14.
 *
 *  2. A tag extension that lowers the cap hit is not blocked over the cap;
 *     the block, when there is one, shows the net change.
 *  4. A free-agency departure is not recorded as a trade, and a request
 *     closes when the contract expires.
 *  5. The thin-QB row reads current health, not last week's chart.
 *  6. A signing does not bury an injured starter below his healthy standing.
 * 14. A healthy player on IR is in the inbox outside the live season too.
 *
 * Run: npx tsx lib/core/rosterBehaviour.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { Rng } from "./rng";
import { isActiveRoster, teamCap } from "./select";
import { LEAGUE_MINIMUM, REGULAR_SEASON_WEEKS, type GameState, type Player } from "./types";
import { applyFranchiseTag, applyTagExtension, expireContracts, tagExtensionTerms } from "./offseason/contracts";
import { runFreeAgencyOpen } from "./offseason";
import { plantDemand, runPsychology } from "./psychology";
import { recordLedger, setLedgerRecording } from "./ledger";
import { startRegularSeason, isOnBye } from "./season/engine";
import { briefingQbs, buildActionItems, injuredStarters } from "./season/briefing";
import { refreshTeamDepthChart, refreshUserDepthChart } from "./generate";
import { describeLedgerEntry } from "../view/ledger";
import { runFreeAgentWriter } from "../view/contractProposal";

function ok(label: string) { console.log("ok   ", label); }

function mine(st: GameState): Player[] {
  return st.players.filter((p) => p.teamId === st.userTeamId && !p.retired && !p.prospect && isActiveRoster(p));
}

function regularSeason(seed: number): GameState {
  const st = newGame({ seed });
  startRegularSeason(st);
  for (const p of st.players) delete p.psychology;
  for (let w = 1; w <= REGULAR_SEASON_WEEKS; w++) {
    if (!isOnBye(st, st.userTeamId, w)) { st.week = w; break; }
  }
  return st;
}

setLedgerRecording(true);

// --- Minor 2: tag extension affordability is the net change.
{
  const st = newGame({ seed: 51 });
  const uid = st.userTeamId;
  const p = mine(st).slice().sort((a, b) => b.ovr - a.ovr)[0];
  p.age = 25;
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const rng = new Rng(st.rngState);
  assert.equal(applyFranchiseTag(st, uid, p.id, rng).ok, true);
  st.rngState = rng.state;
  expireContracts(st);

  // A tender well above the extension's year-1 hit, and a club over the cap.
  const { apy } = tagExtensionTerms(st, uid, p);
  p.contract!.baseSalary = [apy * 3];
  // Over by more than the tender minus the new hit, as in the playtest
  // ($34.9M tender, $31.5M hit, $10.6M over): gross, it does not fit.
  st.teams[uid].deadCap = (st.teams[uid].deadCap ?? 0) + teamCap(st, uid).space + Math.round(apy * 2.5);
  const before = teamCap(st, uid).space;
  assert.ok(before < 0, "over the cap");
  const cheaper = structuredClone(st);
  const r = applyTagExtension(cheaper, uid, p.id, new Rng(cheaper.rngState));
  assert.equal(r.ok, true, `a cheaper extension is allowed over the cap: ${r.reason}`);
  assert.ok(teamCap(cheaper, uid).space > before, "and it frees room");

  // A tender at the minimum: the extension adds, and the block names the net.
  p.contract!.baseSalary = [LEAGUE_MINIMUM];
  st.teams[uid].deadCap = (st.teams[uid].deadCap ?? 0) + teamCap(st, uid).space + 1_000;
  assert.ok(teamCap(st, uid).space < 0);
  const dearer = applyTagExtension(st, uid, p.id, new Rng(st.rngState));
  assert.equal(dearer.ok, false);
  assert.match(dearer.reason ?? "", /Replacing the \$0\.8M tender, that deal adds \$[\d.]+M against \$0\.00M of room/);
  ok("tag extension: net change decides; a cheaper deal passes over the cap; block shows the net");
}

// --- Minor 4: FA departure and expiry are recorded as what they were.
{
  const st = newGame({ seed: 52 });
  const uid = st.userTeamId;
  st.phase = "offseason-tag";
  const longDeals = mine(st).filter((p) => (p.contract?.yearsRemaining ?? 0) >= 3);
  const [expiring, walker, traded] = longDeals.slice(5, 8);
  for (const p of [expiring, walker, traded]) {
    assert.equal(plantDemand(st, p.id, "tradeRequest", "role"), true);
  }
  // Expiry: his deal ends at the league-year roll.
  expiring.contract!.yearsRemaining = 1;
  expiring.contract!.baseSalary = expiring.contract!.baseSalary.slice(0, 1);
  runFreeAgencyOpen(st);
  assert.equal(expiring.teamId, null);
  assert.equal(expiring.psychology?.tradeRequest, false, "request closes when the contract expires");
  const end = (st.ledger ?? []).find((e) => e.k === "requestEnd" && e.p?.[0] === expiring.id);
  assert.equal(end?.c, "expired");
  assert.match(describeLedgerEntry(st, end!), /contract expired/);

  // Released, then signed by WAS before the next evaluation: not a trade.
  const was = st.teams.find((t) => t.id !== uid)!.id;
  walker.teamId = was;
  // Traded: a trade row on record sends him away.
  recordLedger(st, { k: "trade", p: [traded.id], q: [], t: was });
  traded.teamId = was;
  st.week = 1;
  st.phase = "offseason-fa";
  runPsychology(st);
  const left = (st.ledger ?? []).find((e) => e.k === "requestEnd" && e.p?.[0] === walker.id);
  assert.equal(left?.c, "left", "a free-agency departure is not a trade");
  assert.match(describeLedgerEntry(st, left!), /left and signed with/);
  const gone = (st.ledger ?? []).find((e) => e.k === "requestEnd" && e.p?.[0] === traded.id);
  assert.equal(gone?.c, "traded");
  ok("demand endings: expiry closes the request; FA departure is 'left', a trade is 'traded'");
}

// --- Minor 5: the thin-QB row reads the healed QB1 as the starter.
// --- Minor 6: a signing keeps the hurt QB1 at his healthy standing.
{
  const st = regularSeason(53);
  const team = st.teams[st.userTeamId];
  refreshTeamDepthChart(st, team, true);
  const qb1 = st.players.find((p) => p.id === team.depthChart.QB[0])!;
  qb1.injuryWeeks = 1;
  refreshTeamDepthChart(st, team);
  assert.notEqual(team.depthChart.QB[0], qb1.id, "the weekly refresh sorts the hurt QB1 down");

  // Healed, chart not refreshed yet: the row must still see him as QB1.
  qb1.injuryWeeks = 0;
  assert.equal(briefingQbs(st, team.id)[0].id, qb1.id, "healed QB1 reads as the starter");
  const thin = buildActionItems(st).action.find((a) => /quarterback/i.test(a.label));
  if (thin) assert.ok(!thin.detail.includes(`backup behind ${st.players.find((p) => p.id === team.depthChart.QB[0])!.firstName}`));
  ok("thin-QB row reads current health, not the stale chart");

  // Hurt again: a user move re-sorts at healthy standing.
  qb1.injuryWeeks = 1;
  refreshUserDepthChart(st, team);
  assert.equal(team.depthChart.QB[0], qb1.id, "a user move does not bury the hurt QB1");
  const fa = st.players.find((p) => p.teamId === null && !p.retired && !p.prospect && p.pos === "QB" && p.ovr < qb1.ovr)!;
  // The playtest move: cut a WR, sign a QB.
  const wr = mine(st).filter((p) => p.pos === "WR").sort((a, b) => a.ovr - b.ovr)[0];
  wr.teamId = null;
  wr.contract = null;
  const signed = runFreeAgentWriter(st, fa, 1, 2_000_000);
  assert.equal(signed.ok, true, signed.message);
  assert.equal(team.depthChart.QB[0], qb1.id, "signing a QB does not drop the hurt QB1");
  assert.ok(team.depthChart.QB.indexOf(fa.id) > 0);
  assert.ok(injuredStarters(st, team).some((p) => p.id === qb1.id), "and the inbox still lists him");
  ok("signing keeps an injured starter at his healthy standing");
}

// --- Playtest 1 minor 14: a healthy player on IR is surfaced in the offseason.
{
  const st = newGame({ seed: 54 });
  const p = mine(st)[10];
  p.status = "ir";
  p.irSeason = st.season;
  p.irGames = 14;
  p.injuryWeeks = 0;
  for (const phase of ["offseason-fa", "offseason-final", "preseason"] as const) {
    st.phase = phase;
    const row = buildActionItems(st).action.find((a) => a.label.includes("healthy on IR"));
    assert.ok(row, `healthy-on-IR row in ${phase}`);
    assert.equal(row.href, "/roster");
  }
  ok("healthy player on IR is in the inbox in the offseason and preseason");
}

console.log("rosterBehaviour: ok");
