/**
 * Display leftovers: depth-chart copy, week-preview fog, draft-clock
 * offer strings, and the free-agency "Sug. Yrs" column.
 *
 * Sim paths stay on truth. `describeAsset`, `suggestedYears`, and
 * `negotiatedApy` are not the desk.
 *
 * Run: npx tsx lib/view/inviteDisplay.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newGame } from "../core/newGame";
import { deskSuggestedYears, negotiatedApy, suggestedYears } from "../core/offseason/contracts";
import { playerName, presentedOvr } from "../core/ratings";
import { teamRoster } from "../core/select";
import { userVeteranView, visibleOvr } from "../core/scouting";
import { briefingGroupOvr, briefingStarters, buildBriefing } from "../core/season/briefing";
import { describeAsset } from "../core/trades";
import { Player, Position, STARTERS, TradeAsset } from "../core/types";
import { depthRoles, DEPTH_CHART_HELP, starterCountLabel } from "./depthChartCopy";
import { draftYearLabel } from "./draftYear";
import { UNCOMMITTED_BUDGET_WARNING } from "./budgetLeave";
import { formatMoney } from "../core/select";
import { askingPrice, formatFloor, minimumAcceptableApy } from "../core/offseason/contracts";
import { ensureFaState, placeUserBid } from "../core/offseason/freeAgency";
import { tradeBoardAssetLabel, tradeBoardOvr } from "./tradeBoard";

function ladder(age: number, ovr: number): number {
  if (age >= 33) return 1;
  if (age >= 30) return 2;
  if (ovr >= 80) return 5;
  if (ovr >= 72) return 4;
  return 3;
}

function startersAt(st: ReturnType<typeof newGame>, teamId: number, positions: readonly Position[]): Player[] {
  const byId = new Map(st.players.map((p) => [p.id, p]));
  const out: Player[] = [];
  const chart = st.teams[teamId].depthChart;
  for (const pos of positions) {
    for (const id of (chart[pos] ?? []).slice(0, STARTERS[pos])) {
      const p = byId.get(id);
      if (p) out.push(p);
    }
  }
  return out;
}

function mean(xs: number[]): number {
  return xs.reduce((s, n) => s + n, 0) / xs.length;
}

const GROUPS: { name: string; positions: Position[] }[] = [
  { name: "quarterback play", positions: ["QB"] },
  { name: "skill positions", positions: ["RB", "WR", "TE"] },
  { name: "offensive line", positions: ["OT", "OG", "C"] },
  { name: "defensive front", positions: ["EDGE", "DT", "LB"] },
  { name: "secondary", positions: ["CB", "S"] },
];

{
  assert.equal(starterCountLabel(1), "1 starter");
  assert.equal(starterCountLabel(2), "2 starters");
  assert.equal(starterCountLabel(3), "3 starters");
  assert.equal(DEPTH_CHART_HELP.includes("STARTERS"), false);
  assert.ok(DEPTH_CHART_HELP.includes("one at quarterback"));
  assert.ok(DEPTH_CHART_HELP.includes("three at wide receiver and corner"));
  const depth = readFileSync(new URL("../../app/depth-chart/page.tsx", import.meta.url), "utf8");
  assert.equal(depth.includes('"STARTERS[pos]"'), false);
  assert.equal(depth.includes("start${starters === 1 ? \"s\""), false);
  assert.ok(depth.includes("starterCountLabel"));
}

{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const rngBefore = st.rngState;
  const rivalId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  st.phase = "regular";
  st.week = 1;
  st.games = [{
    id: 1,
    season: st.season,
    week: 1,
    homeId: st.userTeamId,
    awayId: rivalId,
    played: false,
    homeScore: 0,
    awayScore: 0,
    playoffRound: null,
    boxScore: null,
  }];

  for (const grp of GROUPS) {
    const own = startersAt(st, st.userTeamId, grp.positions);
    const opp = startersAt(st, rivalId, grp.positions);
    assert.ok(own.length > 0 && opp.length > 0, grp.name);
    assert.equal(briefingGroupOvr(st, st.userTeamId, grp.positions), mean(own.map((p) => p.ovr)));
    assert.equal(
      briefingGroupOvr(st, rivalId, grp.positions),
      mean(opp.map((p) => userVeteranView(st, p).ovr)),
    );
  }
  const qbTruth = mean(startersAt(st, rivalId, ["QB"]).map((p) => p.ovr));
  const qbBelief = briefingGroupOvr(st, rivalId, ["QB"]);
  assert.notEqual(qbBelief.toFixed(1), qbTruth.toFixed(1), "rival quarterback gap must not be the true tenth");

  const roster = st.players.filter((p) => p.teamId === rivalId && !p.prospect);
  const hurt = roster.slice().sort((a, b) => b.ovr - a.ovr);
  hurt[0].injuryWeeks = 4;
  hurt[1].injuryWeeks = 2;
  hurt[0].injuryDesc = "ankle";
  const ranked = briefingStarters(st, rivalId, Object.keys(STARTERS) as Position[])
    .sort((a, b) => presentedOvr(b.pos, userVeteranView(st, b).ovr) - presentedOvr(a.pos, userVeteranView(st, a).ovr) || a.id - b.id)
    .slice(0, 3);
  const diffs = GROUPS.map((grp) => ({
    grp,
    diff: briefingGroupOvr(st, st.userTeamId, grp.positions) - briefingGroupOvr(st, rivalId, grp.positions),
    truth: mean(startersAt(st, st.userTeamId, grp.positions).map((p) => p.ovr))
      - mean(startersAt(st, rivalId, grp.positions).map((p) => p.ovr)),
  })).sort((a, b) => b.diff - a.diff);
  const best = diffs[0];
  const worst = diffs[diffs.length - 1];
  const expected: string[] = [];
  if (best.diff >= 2) expected.push(`You hold the edge in ${best.grp.name} (+${best.diff.toFixed(1)} OVR across available starters).`);
  if (worst.diff <= -2) expected.push(`They are stronger in ${worst.grp.name} (${worst.diff.toFixed(1)} OVR) — game-plan around it.`);
  if (expected.length === 0) expected.push("Evenly matched across every position group — this one comes down to execution.");
  assert.ok(
    diffs.some((d) => Math.abs(d.diff - d.truth) > 0.05),
    "at least one matchup line must move off the true starter-group gap",
  );


  const b = buildBriefing(st);
  assert.ok(b.opponent);
  assert.deepEqual(
    b.opponent.stars,
    ranked.map((p) => ({ name: playerName(p), pos: p.pos, ovr: visibleOvr(st, p) })),
  );
  assert.ok(
    b.opponent.stars.some((s) => {
      const p = ranked.find((x) => playerName(x) === s.name && x.pos === s.pos);
      return p && s.ovr !== String(p.ovr);
    }),
    "Their best must print a scouted band, not true overall",
  );
  assert.deepEqual(b.opponent.edges, expected);
  assert.deepEqual(
    b.opponent.out.map((row) => row.name),
    [playerName(hurt[0]), playerName(hurt[1])],
  );
  for (const row of b.opponent.out) {
    assert.equal("ovr" in row, false);
    assert.equal(JSON.stringify(row).includes("OVR"), false);
  }
  assert.equal(st.rngState, rngBefore, "week fog must not draw on the save RNG");
}

{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const rngBefore = st.rngState;
  const rivals = teamRoster(st, st.teams.find((t) => t.id !== st.userTeamId)!.id);
  const own = teamRoster(st, st.userTeamId);
  const young = rivals.filter((p) => p.age < 30);
  assert.ok(young.length > 20);
  let moved = 0;
  for (const p of young) {
    assert.equal(suggestedYears(p), ladder(p.age, p.ovr));
    assert.equal(deskSuggestedYears(st, p), ladder(p.age, userVeteranView(st, p).ovr));
    if (suggestedYears(p) !== deskSuggestedYears(st, p)) moved++;
  }
  assert.ok(moved > 0, "belief must change suggested years for at least one young veteran");
  const mine = own.find((p) => p.age < 30);
  assert.ok(mine);
  assert.equal(deskSuggestedYears(st, mine), suggestedYears(mine));
  const priced = negotiatedApy(st, st.userTeamId, young[0], 1);
  assert.equal(typeof priced, "number");
  assert.ok(priced > 0);
  assert.equal(st.rngState, rngBefore);

  const fa = readFileSync(new URL("../../app/free-agency/page.tsx", import.meta.url), "utf8");
  assert.equal(fa.includes("suggestedYears("), false);
  assert.ok(fa.includes("deskSuggestedYears("));
}

{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const rival = teamRoster(st, st.teams.find((t) => t.id !== st.userTeamId)!.id)[0];
  const asset: TradeAsset = { kind: "player", playerId: rival.id };
  assert.equal(describeAsset(st, asset), `${rival.firstName} ${rival.lastName} (${rival.pos}, ${rival.ovr})`);
  const fogged = tradeBoardAssetLabel(st, asset);
  assert.equal(fogged, `${rival.firstName} ${rival.lastName} (${rival.pos}, ${tradeBoardOvr(st, rival)})`);
  assert.notEqual(fogged, describeAsset(st, asset));
  const pick = (st.pickOwners ?? []).find((p) => p.teamId !== st.userTeamId);
  assert.ok(pick);
  const pickAsset: TradeAsset = {
    kind: "pick",
    season: pick.season,
    round: pick.round,
    originalTeamId: pick.originalTeamId,
  };
  const truth = describeAsset(st, pickAsset);
  const desk = tradeBoardAssetLabel(st, pickAsset);
  assert.ok(truth.startsWith(String(pick.season)), `stored year stays on the log, got ${truth}`);
  assert.ok(desk.startsWith(draftYearLabel(pick.season)));
  assert.equal(desk.replace(draftYearLabel(pick.season), String(pick.season)), truth);
  const draft = readFileSync(new URL("../../app/draft/page.tsx", import.meta.url), "utf8");
  assert.equal(draft.includes("describeAsset"), false);
  assert.ok(draft.includes("tradeBoardAssetLabel"));
}

{
  // The offseason lowball reply quotes the floor the bid check uses (92% of
  // asking, whole dollars up), rounded up as the in-season refusal does, not
  // the asking price: offering the quoted figure is heard.
  const st = newGame({ seed: 20261214 });
  st.phase = "offseason-fa";
  ensureFaState(st);
  const uid = st.userTeamId;
  st.teams[uid].capCarryover = 80_000_000;
  const spare = st.players.filter((x) => x.teamId === uid && !x.prospect).sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
  spare.teamId = null;
  spare.contract = null;
  const priced = st.players
    .filter((x) => x.teamId === null && !x.retired && !x.prospect && askingPrice(st, x) > 2_000_000)
    .sort((a, b) => askingPrice(st, b) - askingPrice(st, a) || a.id - b.id)
    .slice(0, 12);
  assert.ok(priced.length >= 5, "priced free agents exist");
  for (const p of priced) {
    const asking = askingPrice(st, p);
    const floor = minimumAcceptableApy(st, p);
    const low = placeUserBid(st, p.id, 2, floor - 1);
    assert.equal(low.ok, false, "a dollar under the floor is refused");
    assert.equal(low.reason, `${p.lastName} will not listen below ${formatFloor(floor)} per year.`);
    assert.notEqual(low.reason, `${p.lastName} will not listen below ${formatMoney(asking)} per year.`,
      "not his asking price");
    const [, num, unit] = /\$([\d.]+)([MK])/.exec(low.reason!)!;
    const quoted = Math.round(Number(num) * (unit === "M" ? 1_000_000 : 1_000));
    for (const offer of [floor, quoted]) {
      const r = placeUserBid(st, p.id, 2, offer);
      // The bid at the quoted floor may only fail on room, never on price.
      assert.doesNotMatch(r.reason ?? "", /will not listen/, `${offer} is heard: ${r.reason}`);
    }
    st.fa!.bids = st.fa!.bids.filter((b) => b.teamId !== uid);
  }
  assert.equal(formatMoney(9_400_000), "$9.40M");
  assert.equal(formatMoney(12_000_000), "$12.0M");
  assert.equal(formatMoney(750_000), "$750K");
  const desk = readFileSync(new URL("../../app/front-office/page.tsx", import.meta.url), "utf8");
  assert.ok(desk.includes("UNCOMMITTED_BUDGET_WARNING"));
  assert.ok(desk.includes("beforeunload"));
  assert.equal(
    UNCOMMITTED_BUDGET_WARNING,
    "The staff budget is not committed. Leave this page anyway?",
  );
}

console.log("ok    invite display — depth copy, week fog, clock offers, FA years");

{
  for (const teamId of [0, 1]) for (const kind of ["injured", "ir", "ps", "holdout", "inactive", "departed", "retired", "prospect"] as const) {
    const st = newGame({ seed: 42, userTeamId: 0 });
    st.phase = "regular"; st.week = 1;
    st.games = [{ id: 1, season: st.season, week: 1, homeId: 0, awayId: 1, played: false, homeScore: 0, awayScore: 0, playoffRound: null, boxScore: null }];
    const team = st.teams[teamId]; team.depthChartManual = true;
    const [first, second, third] = team.depthChart.QB.map((id) => st.players.find((p) => p.id === id)!);
    first.ovr = 99; second.ovr = 40; third.ovr = 95;
    if (kind === "injured") first.injuryWeeks = 3;
    if (kind === "ir" || kind === "ps") first.status = kind;
    if (kind === "holdout") first.psychology = { holdout: true, filedSeason: st.season, filedWeek: 1, teamId };
    if (kind === "inactive") team.inactives = [first.id];
    if (kind === "departed") first.teamId = 2;
    if (kind === "retired") first.retired = true;
    if (kind === "prospect") first.prospect = true;
    const before = JSON.stringify(st);
    assert.deepEqual(briefingStarters(st, teamId, ["QB"]).map((p) => p.id), [second.id], `${teamId}/${kind}: next manually ordered eligible player, not highest OVR`);
    assert.equal(briefingGroupOvr(st, teamId, ["QB"]), teamId === 0 ? second.ovr : userVeteranView(st, second).ovr);
    const preview = buildBriefing(st).opponent!;
    if (teamId === 1) {
      assert.ok(preview.stars.every((p) => p.name !== playerName(first) && p.name !== playerName(third)), "unavailable starter and higher-rated manual backup cannot become advertised starters");
      const reasons = { injured: "out 3 wks", ir: "on IR", ps: "practice squad", holdout: "holding out", inactive: "gameday inactive" };
      if (kind in reasons) assert.equal(preview.out.find((p) => p.name === playerName(first))?.reason, reasons[kind as keyof typeof reasons]);
    }
    assert.equal(JSON.stringify(st), before, "advice must preserve state, RNG and manual order");
  }
}
{
  const st = newGame({ seed: 42, userTeamId: 0 }); st.phase = "regular"; st.week = 1;
  st.games = [{ id: 1, season: st.season, week: 1, homeId: 0, awayId: 1, played: false, homeScore: 0, awayScore: 0, playoffRound: null, boxScore: null }];
  const team = st.teams[0]; team.depthChartManual = true;
  const wrs = team.depthChart.WR.map((id) => st.players.find((p) => p.id === id)!);
  wrs[0].injuryWeeks = 3;
  team.depthChart.WR = [-1, wrs[0].id, wrs[1].id, wrs[1].id, ...wrs.slice(2).map((p) => p.id)];
  assert.deepEqual(briefingStarters(st, 0, ["WR"]).map((p) => p.id), wrs.slice(1, 4).map((p) => p.id), "filter before filling three slots; no duplicates or missing IDs");
  const qbs = st.players.filter((p) => p.teamId === 0 && p.pos === "QB");
  team.depthChart.QB = [qbs[0].id]; qbs[0].injuryWeeks = 2;
  // Unlisted players fill the vacancy in the order the next refresh would slot them (#197).
  const bestUnlisted = qbs.slice(1).sort((a, b) => b.ovr - a.ovr || a.id - b.id)[0];
  assert.equal(briefingStarters(st, 0, ["QB"])[0].id, bestUnlisted.id, "unlisted roster member fills a vacancy without changing chart");
  assert.deepEqual(team.depthChart.QB, [qbs[0].id]);
  for (const p of qbs) p.injuryWeeks = 2;
  const before = JSON.stringify(st);
  const preview = buildBriefing(st).opponent!;
  assert.ok(preview.edges.some((e) => e.includes("Your quarterback play is short of available starters")));
  assert.ok(preview.edges.every((e) => !e.includes("stronger in quarterback play")), "an empty unit cannot manufacture an OVR edge");
  assert.equal(JSON.stringify(st), before);
}
{
  const st = newGame({ seed: 42, userTeamId: 0 }); st.phase = "regular"; st.week = 1;
  st.games = [{ id: 1, season: st.season, week: 1, homeId: 0, awayId: 1, played: false, homeScore: 0, awayScore: 0, playoffRound: null, boxScore: null }];
  const rival = 1;
  const p = st.players.find((p) => p.id === st.teams[rival].depthChart.QB[0])!;
  p.ovr = 99; p.psychology = { holdout: true, filedSeason: st.season, filedWeek: 1, teamId: rival };
  const before = JSON.stringify(st);
  const preview = buildBriefing(st).opponent!;
  assert.ok(preview.stars.every((s) => s.name !== playerName(p)));
  assert.equal(preview.out.find((s) => s.name === playerName(p))?.reason, "holding out");
  assert.equal(JSON.stringify(st), before);
  st.week = 5;
  assert.equal(briefingStarters(st, rival, ["QB"])[0].id, p.id, "auto-returned holdout is available under the existing clock");
  st.phase = "preseason";
  assert.equal(briefingStarters(st, rival, ["QB"])[0].id, p.id, "preseason demand is not an inactive holdout");
}
console.log("ok    matchup advice — availability, manual order, replacements, empty groups and read purity");

{
  const state = newGame({ seed: 42, userTeamId: 0 });
  const team = state.teams[0];
  const wr = team.depthChart.WR.map(id => state.players.find(p => p.id === id)!);
  const order = wr.map(p => p.id);
  for (const p of wr) { p.injuryWeeks = 0; delete p.status; }
  wr[0].injuryWeeks = 4;
  team.inactives = [wr[1].id];
  assert.deepEqual(depthRoles(state, team, wr, 3).slice(0,5),
    ["Out", "Inactive", "Starter", "Starter", "Starter"]);
  wr[0].injuryWeeks = 0;
  wr[2].status = "ir";
  wr[3].status = "ps";
  assert.deepEqual(depthRoles(state, team, wr, 3).slice(0,5),
    ["Starter", "Inactive", "Injured reserve", "Practice squad", "Starter"]);
  assert.deepEqual(team.depthChart.WR, order);
}
