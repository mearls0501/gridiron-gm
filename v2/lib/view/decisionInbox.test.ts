/**
 * The shared decision inbox (hub + This Week) reads `buildActionItems`.
 *
 * Asserts: no game-prep items after elimination or on a bye; a preseason
 * holdout demand is separate from an inactive holdout ("week N of 4"); a
 * healthy IR player gets a return item with the real activation block; a
 * trade request links to /finances once the window shuts; injured-starter
 * prompts read the nominal order and skip IR/PS; urgent items sort first;
 * and every read leaves the save (and rngState) untouched.
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { startRegularSeason, isOnBye } from "../core/season/engine";
import { buildActionItems, buildBriefing, type ActionItem } from "../core/season/briefing";
import { hasUpcomingUserGame, userGameOutlook } from "../core/franchiseContext";
import { buildRoundGames } from "../core/season/playoffs";
import { plantDemand } from "../core/psychology";
import { positionOrders } from "../core/depthChart";
import { irActivationBlock } from "../core/rosterStatus";
import { isActiveRoster } from "../core/select";
import { playerName } from "../core/ratings";
import { GameState, IR_MIN_GAMES, Player, REGULAR_SEASON_WEEKS, TRADE_DEADLINE_WEEK } from "../core/types";

const ok = (msg: string) => console.log(`ok    ${msg}`);
const items = (st: GameState) => buildActionItems(st).action;
const gamePrep = (a: ActionItem[]) => a.filter((x) => x.category === "gameday");
const clone = (st: GameState): GameState => JSON.parse(JSON.stringify(st));

function quietDemands(st: GameState): void {
  for (const p of st.players) delete p.psychology;
}

function userStarter(st: GameState, pos: "QB" | "WR" = "QB"): Player {
  const team = st.teams[st.userTeamId];
  return positionOrders(st)(team, pos).filter(isActiveRoster)[0];
}

function regularSeason(seed: number): GameState {
  const st = newGame({ seed });
  startRegularSeason(st);
  quietDemands(st);
  return st;
}

function firstWeek(st: GameState, bye: boolean): number {
  for (let w = 1; w <= REGULAR_SEASON_WEEKS; w++) if (isOnBye(st, st.userTeamId, w) === bye) return w;
  throw new Error(`no ${bye ? "bye" : "game"} week`);
}

// ---- Injured starter: nominal order, active roster only --------------------
{
  const st = regularSeason(7);
  st.week = firstWeek(st, false);
  const qb = userStarter(st);
  qb.injuryWeeks = 2;
  const hurt = items(st).find((a) => /starting depth slots/.test(a.label));
  assert.ok(hurt, "an injured QB1 is a game-prep prompt");
  assert.match(hurt!.detail, new RegExp(qb.lastName));
  assert.equal(hurt!.category, "gameday");
  assert.equal(hurt!.urgent, false, "the sim skips injured players automatically");

  qb.status = "ir";
  qb.injuryWeeks = IR_MIN_GAMES + 2;
  const after = items(st).find((a) => /starting depth slots/.test(a.label));
  assert.ok(!after || !after.detail.includes(qb.lastName), "an IR player holds no starting slot");

  qb.status = "ps";
  qb.injuryWeeks = 2;
  const ps = items(st).find((a) => /starting depth slots/.test(a.label));
  assert.ok(!ps || !ps.detail.includes(qb.lastName), "a practice-squad player holds no starting slot");
  ok("injured-starter prompt reads the nominal order and skips IR/PS");
}

// ---- Bye week: no game prep ------------------------------------------------
{
  const st = regularSeason(7);
  st.week = firstWeek(st, true);
  userStarter(st).injuryWeeks = 2;
  assert.equal(userGameOutlook(st).alive, true);
  assert.equal(userGameOutlook(st).playsThisWeek, false);
  assert.deepEqual(gamePrep(items(st)), [], "no injured-starter or inactive prompts on a bye");
  ok("bye week has no game-prep items");
}

// ---- Elimination: no game prep, no IR returns, no inactive holdouts -------
{
  const st = regularSeason(5);
  st.phase = "playoffs";
  st.week = REGULAR_SEASON_WEEKS + 1;
  const conf = st.teams[st.userTeamId].conference;
  const others = st.teams.filter((t) => t.conference === conf && t.id !== st.userTeamId).slice(0, 6);
  const order = [others[0].id, st.userTeamId, ...others.slice(1).map((t) => t.id)];
  const otherConf = st.teams.filter((t) => t.conference !== conf).slice(0, 7);
  st.playoffs = {
    round: "WC", complete: false, championId: null,
    seeds: [
      ...order.map((teamId, i) => ({ teamId, seed: i + 1, conference: conf })),
      ...otherConf.map((t, i) => ({ teamId: t.id, seed: i + 1, conference: t.conference })),
    ],
  };
  userStarter(st).injuryWeeks = 2;
  const healed = st.players.find((p) => p.teamId === st.userTeamId && !p.prospect && isActiveRoster(p) && p.id !== userStarter(st).id)!;
  healed.status = "ir";
  healed.injuryWeeks = 0;
  healed.irGames = IR_MIN_GAMES;
  plantDemand(st, userStarter(st, "WR").id, "holdout", "money");

  assert.deepEqual(userGameOutlook(st), { alive: true, playsThisWeek: true }, "the 2 seed plays on Wild Card weekend");
  assert.equal(hasUpcomingUserGame(st), true, "the postseason card and the inbox agree on a game to come");
  const alive = items(st);
  assert.ok(alive.some((a) => /starting depth slots/.test(a.label)), "alive: injured-starter prompt");
  assert.ok(alive.some((a) => /healthy on IR/.test(a.label)), "alive: IR return");
  assert.ok(alive.some((a) => /holdout.*inactive/.test(a.label)), "alive: inactive holdout");

  const games = buildRoundGames(st);
  for (const g of games) {
    g.played = true;
    const userHome = g.homeId === st.userTeamId;
    g.homeScore = userHome ? 10 : 24;
    g.awayScore = userHome ? 24 : 10;
  }
  st.games.push(...games);
  assert.ok(games.some((g) => g.homeId === st.userTeamId || g.awayId === st.userTeamId));
  assert.deepEqual(userGameOutlook(st), { alive: false, playsThisWeek: false });
  const out = items(st);
  assert.deepEqual(gamePrep(out), [], "no game prep after elimination");
  assert.ok(!out.some((a) => /healthy on IR/.test(a.label)), "no IR return prompt after elimination");
  assert.ok(!out.some((a) => /holdout.*inactive/.test(a.label)), "no inactive-holdout prompt after elimination");
  ok("eliminated club gets no game-prep items");

  // The 1 seed rests on Wild Card weekend: alive, but no kickoff this week.
  const bye = clone(st);
  bye.games = bye.games.filter((g) => !g.playoffRound);
  bye.userTeamId = order[0];
  assert.deepEqual(userGameOutlook(bye), { alive: true, playsThisWeek: false });
  ok("1 seed on the Wild Card bye is alive without a kickoff");
}

// ---- Preseason demand vs inactive holdout --------------------------------
{
  const pre = newGame({ seed: 19 });
  quietDemands(pre);
  assert.equal(pre.phase, "preseason");
  const p = userStarter(pre, "WR");
  plantDemand(pre, p.id, "holdout", "money");
  const demand = items(pre).find((a) => /holdout/.test(a.label))!;
  assert.match(demand.label, /^1 holdout demand to review$/);
  assert.equal(demand.urgent, false);
  assert.equal(demand.category, "demand");
  assert.equal(demand.href, "/finances");
  assert.match(demand.detail, new RegExp(p.lastName));
  assert.doesNotMatch(demand.label, /inactive/);

  const live = regularSeason(19);
  live.week = firstWeek(live, false);
  const q = userStarter(live, "WR");
  plantDemand(live, q.id, "holdout", "money");
  const hold = items(live).find((a) => /holdout/.test(a.label))!;
  assert.match(hold.label, /^1 holdout — inactive$/);
  assert.equal(hold.urgent, true);
  assert.match(hold.detail, new RegExp(`${playerName(q)} \\(week 1 of 4\\)`));
  ok("preseason holdout demand is separate from an inactive holdout (week N of 4)");
}

// ---- IR return ------------------------------------------------------------
{
  const st = regularSeason(11);
  st.week = firstWeek(st, false);
  const p = st.players.find((x) => x.teamId === st.userTeamId && !x.prospect && isActiveRoster(x))!;
  p.status = "ir";
  p.injuryWeeks = 0;
  p.irGames = 1;
  const early = items(st).find((a) => a.label.startsWith(playerName(p)))!;
  assert.match(early.label, /healthy on IR/);
  assert.equal(early.href, "/roster");
  assert.equal(early.category, "roster");
  assert.equal(early.detail, irActivationBlock(st, p), "the activation block is the detail");
  assert.match(early.detail, new RegExp(`${IR_MIN_GAMES} games`));
  p.irGames = IR_MIN_GAMES;
  const ready = items(st).find((a) => a.label.startsWith(playerName(p)))!;
  const block = irActivationBlock(st, p);
  assert.equal(ready.detail, block ?? "Eligible to activate. Review the roster slot and return designation before your next game.");
  p.injuryWeeks = 3;
  assert.ok(!items(st).some((a) => a.label.startsWith(playerName(p))), "still injured: no return prompt");
  ok("healthy-on-IR return item uses irActivationBlock");
}

// ---- Trade request href by window ----------------------------------------
{
  const st = regularSeason(23);
  st.week = TRADE_DEADLINE_WEEK;
  const p = userStarter(st, "WR");
  plantDemand(st, p.id, "tradeRequest", "role");
  const open = items(st).find((a) => /trade request/.test(a.label))!;
  assert.equal(open.href, "/trades");
  st.week = TRADE_DEADLINE_WEEK + 1;
  const shut = items(st).find((a) => /trade request/.test(a.label))!;
  assert.equal(shut.href, "/finances", "window closed: pay and role are the levers left");
  assert.equal(shut.urgent, false);
  ok("trade request links to /finances when the window is closed");
}

// ---- Staff chairs come from staffChairFlags --------------------------------
{
  const st = regularSeason(29);
  delete st.teams[st.userTeamId].coaches!.oc;
  delete st.teams[st.userTeamId].coaches!.hc;
  const staff = items(st).filter((a) => a.category === "staff");
  // Visual review 2026-12-09: four quiet per-chair notes read as routine.
  // Empty chairs are now one urgent item, head coach named first.
  assert.deepEqual(staff.map((a) => a.href), ["/staff"]);
  assert.match(staff[0].label, /^2 coaching chairs are empty \(HC, OC\)$/, "head coach first, as staffChairFlags orders it");
  assert.equal(staff[0].urgent, true, "an empty chair is urgent");
  delete st.teams[st.userTeamId].coaches!.dc;
  delete st.teams[st.userTeamId].coaches!.stc;
  assert.match(items(st).find((a) => a.category === "staff")!.label, /^4 coaching chairs are empty/);
  ok("vacant chairs come from staffChairFlags, as one urgent item");
}

// ---- Urgent first, briefing agrees, reads are pure -------------------------
{
  const st = regularSeason(31);
  st.week = firstWeek(st, false);
  plantDemand(st, userStarter(st, "WR").id, "holdout", "money");
  const p = st.players.find((x) => x.teamId === st.userTeamId && !x.prospect && isActiveRoster(x) && !x.psychology)!;
  p.status = "ir";
  p.injuryWeeks = 0;
  const before = JSON.stringify(st);
  const rng = st.rngState;
  const list = items(st);
  const briefing = buildBriefing(st);
  userGameOutlook(st);
  assert.equal(JSON.stringify(st), before, "reads never write the save");
  assert.equal(st.rngState, rng);
  assert.ok(list.some((a) => a.urgent) && list.some((a) => !a.urgent), "fixture mixes urgency");
  const lastUrgent = list.map((a) => a.urgent).lastIndexOf(true);
  const firstCalm = list.findIndex((a) => !a.urgent);
  assert.ok(lastUrgent < firstCalm, "urgent items sort first");
  assert.deepEqual(briefing.actionItems, list, "This Week and the hub read the same list");
  for (const a of list) assert.ok(a.category, `${a.label} has a category`);
  ok("urgent first; briefing matches; state and rngState unchanged");
}

console.log("DECISION INBOX PASSED");
