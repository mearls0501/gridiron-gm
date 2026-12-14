/**
 * Weekly demand rows (`weeklyDemands`, `reportedThisWeek`) and the This Week
 * "Delegate remaining scratches" action.
 *
 * Ported from the franchise-management branch (15f1ee9, decisionContext
 * block). Asserts: independent auto-report clocks per holdout, fresh vs
 * ongoing filings, nominal role, IR and bye notes, the real auto-report
 * lifecycle, undated legacy filings, the closed trade window, a former
 * club's stale flag, preseason and offseason clocks, and that every read
 * leaves the save and rngState untouched. Delegation sits the same players
 * Play Week would, draws no parent RNG and is idempotent.
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { simulateWeek, startRegularSeason } from "../core/season/engine";
import { buildActionItems } from "../core/season/briefing";
import {
  runPsychology, resolveDemand, HOLDOUT_AUTO_REPORT_WEEKS, openReasonLabel, plantDemand, tradeRequestDetail,
} from "../core/psychology";
import { fillGamedayInactives, stillNeedToSit } from "../core/inactives";
import { positionOrders } from "../core/depthChart";
import { refreshDepthCharts } from "../core/generate";
import { isActiveRoster } from "../core/select";
import { GameState, STARTERS } from "../core/types";
import { demandLevers, reportedThisWeek, weeklyDemands } from "./weeklyAttention";

const ok = (msg: string) => console.log(`ok    ${msg}`);
const clone = (st: GameState): GameState => JSON.parse(JSON.stringify(st));

// ---- Clocks, fresh vs ongoing, IR, bye, lifecycle, stale club, phases -----
{
  const desk = newGame({ seed: 54321, userTeamId: 4 });
  startRegularSeason(desk);
  for (const p of desk.players) delete p.psychology;
  const own = desk.players.filter((p) => p.teamId === 4 && !p.retired && !p.prospect && isActiveRoster(p));
  const [a, b, c] = own;
  desk.week = 3;
  a.injuryWeeks = 0; delete a.status;
  desk.teams[4].depthChart[a.pos] = [a.id, ...(desk.teams[4].depthChart[a.pos] ?? []).filter((id) => id !== a.id)];
  a.psychology = { holdout: true, filedSeason: desk.season, filedWeek: 1, teamId: 4, reason: "money" };
  b.psychology = { holdout: true, filedSeason: desk.season, filedWeek: 3, teamId: 4, reason: "money" };
  c.psychology = { tradeRequest: true, filedSeason: desk.season - 1, filedWeek: 2, teamId: 4, reason: "role" };

  const before = JSON.stringify(desk), rng = desk.rngState;
  const rows = weeklyDemands(desk);
  const row = (id: number) => rows.find((d) => d.player.id === id)!;
  assert.match(row(a.id).clock, /Holdout week 3 of 4 .*Week 5.*2 weekly advances/);
  assert.match(row(b.id).clock, /Holdout week 1 of 4 .*Week 7.*4 weekly advances/);
  ok("each holdout keeps its own auto-report clock");

  assert.equal(row(a.id).fresh, false);
  assert.equal(row(b.id).fresh, true);
  assert.equal(row(c.id).fresh, false);
  assert.equal(row(a.id).filed, `${desk.season} · Week 1`);
  assert.equal(row(c.id).filed, `${desk.season - 1} · Week 2`);
  ok("fresh (filed this week) vs ongoing");

  assert.match(row(a.id).role, new RegExp(`^${a.pos}1${STARTERS[a.pos] > 0 ? " · starting slot" : ""}$`));
  const cIndex = positionOrders(desk)(desk.teams[4], c.pos).findIndex((p) => p.id === c.id);
  assert.ok(row(c.id).role.startsWith(cIndex >= 0 ? `${c.pos}${cIndex + 1}` : "Off depth chart"));
  ok("role reads the nominal depth order");

  assert.match(row(c.id).cost, /alone does not sideline/);
  assert.equal(row(a.id).urgent, true, "an inactive holdout with a game ahead is urgent");
  assert.equal(row(a.id).recordedGames, null, "no decision ledger: no recorded-games claim");
  assert.equal(rows[0].urgent, true, "urgent rows sort first");

  reportedThisWeek(desk);
  assert.equal(JSON.stringify(desk), before, "reads do not write the save");
  assert.equal(desk.rngState, rng, "reads do not move rngState");
  ok("pure: save and rngState unchanged");

  a.status = "ir";
  assert.match(weeklyDemands(desk).find((d) => d.player.id === a.id)!.cost, /outside the active roster.*On IR/);
  assert.equal(weeklyDemands(desk).find((d) => d.player.id === a.id)!.urgent, false);
  delete a.status;
  ok("IR holdout: outside the active roster, not urgent");

  desk.week = 4;
  desk.games = desk.games.filter((g) => !(g.week === 4 && (g.homeId === 4 || g.awayId === 4)));
  assert.match(weeklyDemands(desk).find((d) => d.player.id === a.id)!.cost, /No game this week/);
  assert.match(weeklyDemands(desk).find((d) => d.player.id === a.id)!.clock, /1 weekly advance remaining/);
  ok("bye: no game this week, clock still advances");

  desk.week = 1 + HOLDOUT_AUTO_REPORT_WEEKS; delete desk.psychTick; runPsychology(desk);
  assert.equal(a.psychology!.holdout, false, "auto-report at the Week 5 evaluation");
  assert.ok(!weeklyDemands(desk).some((d) => d.player.id === a.id && d.kind === "holdout"));
  assert.ok(reportedThisWeek(desk).some((p) => p.id === a.id), "reported this week");
  assert.ok(weeklyDemands(desk).some((d) => d.player.id === b.id && d.kind === "holdout"));
  desk.week++;
  assert.ok(!reportedThisWeek(desk).some((p) => p.id === a.id), "only the week it happened");
  desk.week--;
  resolveDemand(desk, b.id);
  assert.ok(!weeklyDemands(desk).some((d) => d.player.id === b.id));
  ok("real auto-report lifecycle; resolved demands drop out");

  c.psychology = { tradeRequest: true, teamId: 4 };
  assert.equal(weeklyDemands(desk).find((d) => d.player.id === c.id)!.filed, "Filing date unrecorded");
  desk.week = 10;
  assert.match(weeklyDemands(desk).find((d) => d.player.id === c.id)!.clock, /Trade window closed/);
  ok("undated legacy filing; closed trade window");

  c.psychology.teamId = 3;
  assert.ok(!weeklyDemands(desk).some((d) => d.player.id === c.id), "a former club's stale flag is not a current demand");
  ok("former-club flag excluded");

  desk.phase = "playoffs";
  desk.playoffs = { complete: true, round: "SB", championId: 0, seeds: [] };
  b.psychology = { holdout: true, filedSeason: desk.season, filedWeek: 9, teamId: 4, reason: "money" };
  assert.match(weeklyDemands(desk).find((d) => d.player.id === b.id)!.cost, /No remaining club game/);
  assert.equal(weeklyDemands(desk).find((d) => d.player.id === b.id)!.urgent, false);
  ok("eliminated: no remaining game to miss, not urgent");

  desk.phase = "preseason"; desk.week = 0;
  b.psychology = { holdout: true, filedSeason: desk.season, filedWeek: 0, teamId: 4 };
  const pre = weeklyDemands(desk).find((d) => d.player.id === b.id)!;
  assert.match(pre.cost, /no holdout game absence/);
  assert.match(pre.clock, /starts in the regular season/);
  assert.equal(pre.filed, `${desk.season} · preseason`);
  assert.equal(pre.reason, openReasonLabel(desk, b), "an unrecorded filing reason still shows what keeps it open");
  assert.ok(pre.reasonKind === "money" || pre.reasonKind === null, "a holdout is only ever open on pay");
  assert.equal(reportedThisWeek(desk).length, 0);
  ok("preseason: demand only, clock starts at the regular season");

  desk.phase = "offseason-recap"; desk.week = 22;
  b.psychology.filedWeek = 21;
  assert.match(weeklyDemands(desk).find((d) => d.player.id === b.id)!.clock, /calendar advances/);
  assert.ok(!weeklyDemands(desk).find((d) => d.player.id === b.id)!.clock.includes("starts in the regular season"),
    "a late-season demand is not presented as a new four-week absence next season");
  ok("offseason: no fresh four-week absence promised");
}

// ---- One reason everywhere: the one keeping the request open (M4) ---------
// tradeRequestDetail (hub / week action item), the weekly row and its levers
// in the DecisionInbox must name the same live reason, and follow it.
{
  const st = newGame({ seed: 54321, userTeamId: 4 });
  startRegularSeason(st);
  st.week = 3;
  for (const p of st.players) if (p.teamId === 4) delete p.psychology;
  const team = st.teams[4];
  team.depthChartManual = false; delete team.depthChartManualAt;
  const room = st.players.filter((p) => p.teamId === 4 && p.pos === "CB" && !p.retired && !p.prospect);
  const [p, ...rest] = room;
  for (const q of room) { delete q.status; q.injuryWeeks = 0; q.yearsPro = 5; }
  rest.forEach((q, i) => { q.ovr = 79 - i; });
  p.ovr = 82; p.draftedRound = null;
  p.contract = { years: 3, yearsRemaining: 3, baseSalary: [900_000, 900_000, 900_000],
    signingBonus: 0, bonusProrationYears: 3, signedSeason: st.season, guaranteedYears: 0 };
  refreshDepthCharts(st);
  plantDemand(st, p.id, "tradeRequest", "role"); // Filed for role; now CB1 and underpaid.

  const check = (label: RegExp, pay: boolean, role: boolean, why: string) => {
    const row = weeklyDemands(st).find((d) => d.player.id === p.id)!;
    assert.match(row.reason, label, `row: ${why}`);
    assert.ok(tradeRequestDetail(st, p).endsWith(` and ${row.reason}.`), `detail matches the row: ${why}`);
    const item = buildActionItems(st).action.find((a) => a.category === "demand" && /trade request/.test(a.label))!;
    assert.ok(item.detail.includes(row.reason), `hub/week item matches the row: ${why}`);
    assert.deepEqual(demandLevers(row), { pay, role }, `levers: ${why}`);
  };
  check(/^wants to be paid with the market$/, true, false, "CB1, underpaid: pay, Review pay/extension only");
  team.depthChart.CB = [...team.depthChart.CB.filter((id) => id !== p.id), p.id];
  team.depthChartManual = true; team.depthChartManualAt = ["CB"];
  check(/^wants snaps and a new deal$/, true, true, "benched and underpaid: both");
  p.contract.baseSalary = [60_000_000, 60_000_000, 60_000_000];
  check(/^wants a starting role$/, false, true, "benched, paid: role, Review role only");
  team.depthChart.CB = [p.id, ...team.depthChart.CB.filter((id) => id !== p.id)];
  check(/clears at the next evaluation/, false, false, "role and pay met: settles at the next evaluation");
  delete st.psychTick; runPsychology(st);
  assert.ok(!weeklyDemands(st).some((d) => d.player.id === p.id), "and it does clear");
  ok("one live reason across tradeRequestDetail, weekly rows, the inbox item and its levers");
}

// ---- Delegate remaining scratches == Play Week's own fill, no parent RNG --
{
  const desk = newGame({ seed: 42, userTeamId: 4 });
  startRegularSeason(desk);
  for (const p of desk.players) if (p.teamId === 4) { delete p.psychology; p.injuryWeeks = 0; }
  const auto = buildActionItems(desk).action.filter((a) => a.automatic);
  assert.equal(auto.length, 1, "remaining scratches are folded as automatic game prep");
  assert.equal(auto[0].category, "gameday");
  assert.ok(stillNeedToSit(desk, 4) > 0, "fixture needs scratches");

  // Play Week, untouched: what it declares at kickoff.
  const played = clone(desk);
  let kickoff: number[] | null = null;
  simulateWeek(played, (st) => { kickoff = [...(st.teams[4].inactives ?? [])]; });
  assert.ok(kickoff, "kickoff observed");

  // Delegate first, through the same writer the button applies.
  const delegated = clone(desk);
  const rng = delegated.rngState, chart = structuredClone(delegated.teams[4].depthChart);
  fillGamedayInactives(delegated, 4);
  const declared = [...delegated.teams[4].inactives!];
  assert.equal(stillNeedToSit(delegated, 4), 0);
  assert.equal(delegated.rngState, rng, "delegation draws no parent RNG");
  assert.deepEqual(delegated.teams[4].depthChart, chart, "delegation leaves the depth chart alone");
  assert.deepEqual([...declared].sort((x, y) => x - y), [...kickoff!].sort((x, y) => x - y),
    "delegation sits exactly the players Play Week would");
  fillGamedayInactives(delegated, 4);
  assert.deepEqual(delegated.teams[4].inactives, declared, "idempotent");
  assert.ok(!buildActionItems(delegated).action.some((a) => a.automatic), "the folded item clears");

  // And playing the week after delegating is the same week.
  simulateWeek(delegated);
  assert.equal(JSON.stringify(delegated), JSON.stringify(played), "delegating then playing equals playing");
  ok("delegate remaining scratches equals Play Week's fill, no parent RNG, idempotent");
}

console.log("WEEKLY ATTENTION PASSED: independent clocks, fresh vs ongoing, role, IR, bye, auto-report, legacy dates, closed window, stale club, elimination, preseason, pure views and delegation");
