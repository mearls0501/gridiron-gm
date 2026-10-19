/**
 * Regression: the trade desk printed true overall for every club.
 *
 * The player page already fogs a rival through `visibleOvr`. The board
 * has to print that same string, and keep the user's own number exact.
 * `describeAsset` stays on truth — the trade log still records it.
 *
 * Run: npx tsx lib/view/tradeBoard.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { rosterCount, teamCap, teamRoster } from "../core/select";
import { presentedOvr } from "../core/ratings";
import { knowsTrueRatings, userVeteranView, visibleOvr } from "../core/scouting";
import { acceptOffer, describeAsset } from "../core/trades";
import { Player, TradeAsset, TradeOffer } from "../core/types";
import { draftYearLabel, presentNewsText } from "./draftYear";
import { OVERPAYING_LINE, readOfMargin } from "./tradeRead";
import {
  incomingTradeReview,
  draftPickDeskLabel,
  tradeBoardAssetLabel,
  tradeBoardOvr,
  tradeBoardOvrSort,
} from "./tradeBoard";

function roster(st: ReturnType<typeof newGame>, teamId: number): Player[] {
  return teamRoster(st, teamId);
}

const st = newGame({ seed: 42, userTeamId: 0 });
const rngBefore = st.rngState;
const own = roster(st, st.userTeamId);
const rivalId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
const rivals = roster(st, rivalId);
assert.ok(own.length > 10 && rivals.length > 10, "need both rosters");

{
  let collapsed = 0;
  for (const p of rivals) {
    const shown = tradeBoardOvr(st, p);
    const page = knowsTrueRatings(st, p) ? presentedOvr(p.pos, p.ovr) : visibleOvr(st, p);
    assert.equal(shown, page, `${p.lastName} badge must match the player page`);
    assert.equal(typeof shown, "string");
    assert.equal(tradeBoardOvrSort(st, p), presentedOvr(p.pos, userVeteranView(st, p).ovr));
    if (shown === String(p.ovr)) collapsed++;
    const asset: TradeAsset = { kind: "player", playerId: p.id };
    const label = tradeBoardAssetLabel(st, asset);
    assert.equal(label, `${p.firstName} ${p.lastName} (${p.pos}, ${shown})`);
    assert.equal(describeAsset(st, asset), `${p.firstName} ${p.lastName} (${p.pos}, ${p.ovr})`);
    if (shown !== String(p.ovr)) {
      assert.notEqual(label, describeAsset(st, asset));
    }
  }
  assert.ok(
    collapsed < rivals.length * 0.25,
    `rival column collapsed to truth ${collapsed}/${rivals.length}`,
  );
}

{
  for (const p of own) {
    const shown = presentedOvr(p.pos, p.ovr);
    assert.equal(tradeBoardOvr(st, p), shown);
    assert.equal(typeof tradeBoardOvr(st, p), "number");
    assert.equal(tradeBoardOvrSort(st, p), shown);
    const asset: TradeAsset = { kind: "player", playerId: p.id };
    const label = `${p.firstName} ${p.lastName} (${p.pos}, ${shown})`;
    assert.equal(tradeBoardAssetLabel(st, asset), label);
    assert.equal(describeAsset(st, asset), `${p.firstName} ${p.lastName} (${p.pos}, ${p.ovr})`);
    if (p.pos === "K" || p.pos === "P") assert.notEqual(label, describeAsset(st, asset));
    else assert.equal(label, describeAsset(st, asset));
  }
}

{
  const byTruth = rivals.slice().sort((a, b) => b.ovr - a.ovr || a.id - b.id);
  const byScout = rivals
    .slice()
    .sort((a, b) => tradeBoardOvrSort(st, b) - tradeBoardOvrSort(st, a) || a.id - b.id);
  assert.ok(
    byTruth.some((p, i) => p.id !== byScout[i].id),
    "scouted column order must not be the true-overall ranking",
  );
}

{
  const pick = (st.pickOwners ?? []).find((p) => p.teamId === rivalId);
  assert.ok(pick, "rival owns a pick");
  const asset: TradeAsset = {
    kind: "pick",
    season: pick.season,
    round: pick.round,
    originalTeamId: pick.originalTeamId,
  };
  const truth = describeAsset(st, asset);
  const desk = tradeBoardAssetLabel(st, asset);
  assert.ok(truth.startsWith(String(pick.season)), `log stays on the stored year, got ${truth}`);
  assert.ok(desk.startsWith(draftYearLabel(pick.season)), `desk shows the draft after that season, got ${desk}`);
  assert.equal(desk, draftPickDeskLabel(st, asset));
  assert.equal(desk.replace(draftYearLabel(pick.season), String(pick.season)), truth);
  assert.notEqual(desk, truth);
  assert.equal(presentNewsText(truth), desk, "news uses the same draft-year label as the offer");
}

assert.equal(st.rngState, rngBefore, "display fog must not draw on the save RNG");

const missing: TradeAsset = { kind: "player", playerId: -1 };
assert.equal(tradeBoardAssetLabel(st, missing), "a player");

{
  const jump = readOfMargin(20, 100);
  assert.equal(jump.text, "They would jump at this.");
  assert.equal(jump.tone, "good");
  assert.equal(jump.overpaying, true);
  assert.equal(readOfMargin(15, 100).overpaying, true, "15% of the deal is the line");
  assert.equal(readOfMargin(14.9, 100).overpaying, false);
  assert.equal(readOfMargin(10, 100).text, "They like this. It gets done.");
  assert.equal(readOfMargin(10, 100).overpaying, false);
  assert.equal(readOfMargin(10, 0).overpaying, false, "an empty scale is not a lopsided win");
  assert.equal(readOfMargin(-20, 100).overpaying, false);
  assert.equal(OVERPAYING_LINE, "You're overpaying — try a smaller sweetener.");
}

console.log("ok    tradeBoard — rival OVR matches the scouted player page");

// The preview must use the unchanged action's accounting, including bonus
// acceleration, guarantees that stay with the sending club, and roster status.
{
  const s = newGame({ seed: 42, userTeamId: 0 });
  s.phase = "preseason";
  const incoming = teamRoster(s, 1).find((p) => p.contract)!;
  const outgoing = teamRoster(s, 0).find((p) => p.pos === incoming.pos && p.contract)!;
  incoming.injuryWeeks = 3;
  incoming.status = "ir";
  incoming.contract = { ...incoming.contract!, years: 4, yearsRemaining: 4, baseSalary: [6520000, 6800000, 7080000, 7350000], signingBonus: 6050000, bonusProrationYears: 4, guaranteedYears: 1 };
  outgoing.contract = { ...outgoing.contract!, years: 3, yearsRemaining: 1, baseSalary: [1520000], signingBonus: 750000, bonusProrationYears: 3, guaranteedYears: 1 };
  const offer: TradeOffer = { id: 999, fromTeamId: 1, toTeamId: 0, season: s.season, week: s.week, give: [{ kind: "player", playerId: incoming.id }], get: [{ kind: "player", playerId: outgoing.id }], rationale: "test" };
  s.tradeOffers = [offer];
  const before = JSON.stringify(s);
  const preview = incomingTradeReview(s, offer.id);
  assert.equal(preview.ok, true);
  assert.equal(JSON.stringify(s), before, "review cannot change offers, contracts, injuries, depth charts, log or RNG");
  const committed = structuredClone(s);
  assert.equal(acceptOffer(committed, offer.id).ok, true);
  assert.deepEqual(preview.before, teamCap(s, 0));
  assert.deepEqual(preview.after, teamCap(committed, 0));
  assert.equal(preview.after.dead - preview.before.dead, 250000);
  assert.equal(preview.rosterAfter, rosterCount(committed, 0));
  assert.equal(preview.rosterAfter, preview.rosterBefore - 1, "IR arrival stays off the active roster");
  assert.equal(committed.players.find((p) => p.id === incoming.id)!.injuryWeeks, 3);
  assert.equal(incomingTradeReview(s, -1).ok, false);
  s.tradeOffers[0].season--;
  assert.equal(incomingTradeReview(s, offer.id).ok, false, "expired offers cannot be accepted in review");
  s.tradeOffers[0].season++;
  s.phase = "playoffs";
  assert.equal(incomingTradeReview(s, offer.id).ok, false, "closed market stays closed");
  s.phase = "preseason";
  incoming.teamId = 2;
  assert.equal(incomingTradeReview(s, offer.id).ok, false, "ownership must still be legal");
}
{
  const s = newGame({ seed: 12345, userTeamId: 0 });
  s.phase = "preseason";
  const pick = s.pickOwners!.find((p) => p.teamId === 1)!;
  s.tradeOffers = [{ id: 1000, fromTeamId: 1, toTeamId: 0, season: s.season, week: s.week, give: [{ kind: "pick", season: pick.season, round: pick.round, originalTeamId: pick.originalTeamId }], get: [], rationale: "test" }];
  const before = JSON.stringify(s);
  const review = incomingTradeReview(s, 1000);
  assert.equal(review.ok, true);
  assert.deepEqual(review.before, review.after, "pick-only trades do not change current cap");
  assert.equal(review.rosterBefore, review.rosterAfter);
  assert.equal(JSON.stringify(s), before);
  s.tradeOffers[0].toTeamId = 2;
  assert.equal(incomingTradeReview(s, 1000).ok, false, "only the user's incoming offers belong in review");
}
console.log("ok    incoming trade review — exact action accounting, health/status retained, pure preview and legality");
