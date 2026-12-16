import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { makeContract } from "../core/generate";
import { Rng } from "../core/rng";
import { LEAGUE_MINIMUM, PRESEASON_WEEKS, TradeOffer } from "../core/types";
import { settleWaivers, waiveToPracticeSquad } from "../core/waivers";
import { buildActionItems } from "../core/season/briefing";
import { openFaBidding, runAllFaWaves, runFaWave, runFreeAgencyOpen } from "../core/offseason";
import {
  addVoidYearsPreview, applyRestructure, applyVoidYears, restructurePreview, tagWindowCap,
} from "../core/offseason/contracts";
import { executeTrade } from "../core/trades";
import { buildOfferReview } from "./tradeReview";

const base = newGame({ seed: 2078743881 });
base.phase = "offseason-tag";
const id = base.userTeamId = base.teams.find(t => t.abbr === "CLE")!.id;
const playerId = base.players.find(p => p.teamId === id && p.lastName === "Lopez")!.id;
for (const restructure of [true, false]) {
  const s = structuredClone(base);
  const p = s.players.find(p => p.id === playerId)!;
  const years = p.contract!.yearsRemaining;
  const before = tagWindowCap(s, id).space;
  const preview = (restructure ? restructurePreview : addVoidYearsPreview)(s, id, p);
  assert.ok(preview.ok && preview.savings > 0);
  assert.ok((restructure ? applyRestructure : applyVoidYears)(s, id, p.id).ok);
  assert.equal(tagWindowCap(s, id).space, before + preview.savings);
  runFreeAgencyOpen(s);
  assert.equal(p.contract!.yearsRemaining, years - 1);
}

{
  const s = structuredClone(base);
  const offer: TradeOffer = {
    fromTeamId: id, toTeamId: s.teams.find(t => t.id !== id)!.id,
    give: [{ kind: "player", playerId }], get: [], id: 1, season: s.season, week: s.week, rationale: "",
  };
  const review = buildOfferReview(s, offer);
  assert.equal(review.cap.deadAdded, 18_900_000);
  assert.ok(executeTrade(s, offer).ok);
  assert.equal(tagWindowCap(s, id).dead, review.cap.deadAdded);
  assert.equal(tagWindowCap(s, id).space, review.cap.spaceAfter);
  runFreeAgencyOpen(s);
  assert.equal(s.teams[id].deadCap, review.cap.deadAdded);
  assert.equal(s.players.find(p => p.id === playerId)!.contract!.signingBonus, 0);

  openFaBidding(s);
  const wave = runFaWave(s, 1);
  assert.ok(wave.signings.length > 0);
  const restored: typeof s = JSON.parse(JSON.stringify(s));
  assert.equal(restored.fa!.results![0].signings.length, wave.signings.length);
  assert.ok(buildActionItems(restored).action.some(item => item.href === "/free-agency#results"));
  runAllFaWaves(restored);
  assert.deepEqual(restored.fa!.results!.map(r => r.round),
    Array.from({ length: restored.fa!.maxRounds }, (_, i) => i + 1));
}

{
  const s = structuredClone(base);
  s.phase = "offseason-final";
  s.preseason = { season: s.season + 1, week: PRESEASON_WEEKS, games: [], camp: {}, userPlan: "sit" };
  const rng = new Rng(42);
  const players = s.players.filter(p => p.teamId === null && !p.retired && !p.prospect && p.pos === "WR").slice(0, 2);
  for (const p of s.players) {
    if (p.teamId !== null && p.pos === "WR") p.ovr = 78;
  }
  for (const [i, p] of players.entries()) {
    p.teamId = id;
    p.age = 23;
    p.ovr = i ? 95 : 54;
    p.pot = 95;
    p.contract = makeContract(rng, LEAGUE_MINIMUM, 1, s.season, 0);
    assert.ok(waiveToPracticeSquad(s, p.id).ok);
  }
  settleWaivers(s);
  assert.equal(players[0].status, "ps");
  assert.ok(players[1].teamId !== null && players[1].teamId !== id);
}
console.log("Tag cap, wave history and camp claims passed.");
