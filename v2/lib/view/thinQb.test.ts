/**
 * Thin quarterback room and the injured-starter row (playtest 2026-12-06, M7).
 *
 * - The injured-starter row named a WR6 and missed the injured QB1: the
 *   weekly refresh sorts a hurt player below every healthy teammate, so his
 *   nominal slot was not a starting one. The row now reads healthy standing
 *   (`healthyIndex`) and sorts by positional value, so the QB1 is named first.
 * - Trading the QB2 left a 50-OVR backup with no warning. The trade review
 *   and the inbox now warn when the healthy backup is under `THIN_QB2_OVR`.
 *
 * Run: npx tsx lib/view/thinQb.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { startRegularSeason, isOnBye } from "../core/season/engine";
import { buildActionItems, buildBriefing, injuredStarters } from "../core/season/briefing";
import { positionOrders } from "../core/depthChart";
import { refreshTeamDepthChart } from "../core/generate";
import { isActiveRoster } from "../core/select";
import { THIN_QB2_OVR, qbRoom } from "../core/qbRoom";
import { GameState, Player, REGULAR_SEASON_WEEKS, TradeOffer } from "../core/types";
import { buildOfferReview } from "./tradeReview";

function ok(label: string) { console.log("ok   ", label); }

function regularSeason(seed: number): GameState {
  const st = newGame({ seed });
  startRegularSeason(st);
  for (const p of st.players) delete p.psychology;
  for (let w = 1; w <= REGULAR_SEASON_WEEKS; w++) {
    if (!isOnBye(st, st.userTeamId, w)) { st.week = w; break; }
  }
  return st;
}

function room(st: GameState, pos: "QB" | "WR"): Player[] {
  const team = st.teams[st.userTeamId];
  return positionOrders(st)(team, pos).filter(isActiveRoster);
}

/** Leave the user exactly two QBs, the backup at `backupOvr`. */
function twoQbs(st: GameState, backupOvr: number): { qb1: Player; qb2: Player } {
  const [qb1, qb2, ...rest] = room(st, "QB");
  for (const p of rest) { p.teamId = null; p.contract = null; }
  qb2.ovr = backupOvr;
  refreshTeamDepthChart(st, st.teams[st.userTeamId]);
  return { qb1, qb2 };
}

const thinItem = (st: GameState) =>
  buildActionItems(st).action.find((a) => /quarterback/i.test(a.label));

// ---- Injured QB1 after the weekly refresh demoted him -------------------------
{
  const st = regularSeason(7);
  const team = st.teams[st.userTeamId];
  const qb1 = room(st, "QB")[0];
  const wr6 = room(st, "WR")[5];
  qb1.injuryWeeks = 1;
  wr6.injuryWeeks = 4;
  refreshTeamDepthChart(st, team);
  const order = positionOrders(st)(team, "QB");
  assert.notEqual(order[0].id, qb1.id, "the refresh sorts the hurt QB1 below his healthy backup");
  const hurt = injuredStarters(st, team);
  assert.equal(hurt[0]?.id, qb1.id, "the injured QB1 is named, first");
  assert.ok(!hurt.some((p) => p.id === wr6.id), "a WR6 holds no starting slot even healthy");
  const row = buildActionItems(st).action.find((a) => /starting depth slots/.test(a.label));
  assert.ok(row, "the row is there");
  assert.match(row!.detail, new RegExp(`^${qb1.firstName} ${qb1.lastName}`), "QB1 leads the row");
  assert.ok(!row!.detail.includes(wr6.lastName));
  const note = buildBriefing(st).injuries.find((i) => i.name.endsWith(qb1.lastName));
  assert.equal(note?.starter, true, "the briefing injury list flags him as a starter too");
  ok("injured QB1 demoted by the refresh is named first; WR6 is not");
}
{
  const st = regularSeason(11);
  const team = st.teams[st.userTeamId];
  const wr1 = room(st, "WR")[0];
  const qb1 = room(st, "QB")[0];
  wr1.injuryWeeks = 2;
  qb1.injuryWeeks = 2;
  refreshTeamDepthChart(st, team);
  const hurt = injuredStarters(st, team);
  assert.deepEqual(hurt.slice(0, 2).map((p) => p.id), [qb1.id, wr1.id], "QB before WR (positional value)");
  ok("injured starters sort by importance");
}

// ---- Thin QB room in the inbox ------------------------------------------------
{
  assert.equal(THIN_QB2_OVR, 55);
  const st = regularSeason(7);
  twoQbs(st, 50);
  const item = thinItem(st);
  assert.ok(item, "a 50-OVR backup is a thin room");
  assert.equal(item!.category, "roster");
  assert.equal(item!.urgent, false);
  assert.match(item!.detail, /\(50 OVR\)/);

  const fine = regularSeason(7);
  twoQbs(fine, 60);
  assert.equal(thinItem(fine), undefined, "a 60-OVR backup is not thin");

  const one = regularSeason(7);
  const { qb1 } = twoQbs(one, 60);
  qb1.injuryWeeks = 3;
  const solo = thinItem(one);
  assert.ok(solo, "QB1 hurt, the healthy room is one man");
  assert.match(solo!.label, /No healthy backup/);
  ok("inbox: thin at 50, not at 60, no-backup when QB1 is hurt");
}

// ---- Thin QB room in the trade review -----------------------------------------
{
  const st = regularSeason(7);
  const [qb1, qb2, qb3, ...rest] = room(st, "QB");
  assert.ok(qb3, "seed 7 carries three QBs");
  for (const p of rest) { p.teamId = null; p.contract = null; }
  qb3.ovr = 50;
  refreshTeamDepthChart(st, st.teams[st.userTeamId]);
  const partner = st.teams.find((t) => t.id !== st.userTeamId)!;
  const theirs = st.players.find((p) => p.teamId === partner.id && p.pos === "WR" && isActiveRoster(p))!;
  const offer: TradeOffer = {
    id: 9001, fromTeamId: st.userTeamId, toTeamId: partner.id,
    give: [{ kind: "player", playerId: qb2.id }], get: [{ kind: "player", playerId: theirs.id }],
    season: st.season, week: st.week, rationale: "",
  };
  const before = JSON.stringify(st);
  const review = buildOfferReview(st, offer);
  const warn = review.warnings.find((w) => /After this trade/.test(w));
  assert.ok(warn, "sending the QB2 with a 50 behind him warns");
  assert.match(warn!, new RegExp(`${qb3.lastName} \\(50 OVR\\)`));
  assert.match(warn!, new RegExp(qb1.lastName));
  assert.equal(JSON.stringify(st), before, "the review writes nothing");

  const wrOnly: TradeOffer = { ...offer, give: [{ kind: "player", playerId: room(st, "WR")[4].id }] };
  assert.ok(!buildOfferReview(st, wrOnly).warnings.some((w) => /After this trade/.test(w)),
    "a trade that sends no QB does not repeat the room warning");

  qb3.ovr = 62;
  assert.ok(!buildOfferReview(st, offer).warnings.some((w) => /After this trade/.test(w)),
    "a 62 backup after the trade is not thin");
  ok("trade review: QB2 out with a 50 behind warns; no QB sent or a 62 behind does not");
}

// ---- qbRoom unit --------------------------------------------------------------
{
  const st = regularSeason(7);
  const [a, b] = room(st, "QB");
  assert.equal(qbRoom([]).thin, false, "no QB at all is the depth chart's problem");
  assert.equal(qbRoom([a]).thin, true);
  assert.equal(qbRoom([a, { ...b, ovr: 54 }]).thin, true);
  assert.equal(qbRoom([a, { ...b, ovr: 55 }]).thin, false);
  ok("qbRoom: floor is strict under 55");
}

console.log("thinQb: all ok");
