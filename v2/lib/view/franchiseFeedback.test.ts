import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { Rng } from "../core/rng";
import { actionableOffer, generateUserOffers } from "../core/trades";
import { advance, startRegularSeason } from "../core/season/engine";
import { buildActionItems } from "../core/season/briefing";
import { buildRoundGames } from "../core/season/playoffs";
import { projectedPlayoffGames, postseasonView } from "./postseason";
import { runRecap } from "../core/offseason";
import { encodeSave, decodeSave } from "../store/codec";
import { TRADE_DEADLINE_WEEK, PlayoffRound } from "../core/types";

const st = newGame({ seed: 161026 });
startRegularSeason(st);
st.phase = "regular"; st.week = TRADE_DEADLINE_WEEK - 1;
const parent = st.rngState;
generateUserOffers(st, new Rng(2), 2, st.week + 1);
assert.ok(st.tradeOffers!.length > 0);
assert.ok(st.tradeOffers!.every((o) => o.week === TRADE_DEADLINE_WEEK));
assert.equal(st.rngState, parent);
const renewal = JSON.parse(JSON.stringify(st)) as typeof st;
const expiredIds = renewal.tradeOffers!.map((o) => o.id);
for (const offer of renewal.tradeOffers!) offer.week = TRADE_DEADLINE_WEEK - 3;
generateUserOffers(renewal, new Rng(2), 2, renewal.week + 1);
assert.ok(renewal.tradeOffers!.length > 0, "fresh calls replace offers expiring on arrival");
assert.ok(renewal.tradeOffers!.every((o) => !expiredIds.includes(o.id) && o.week === TRADE_DEADLINE_WEEK));
assert.equal(renewal.rngState, parent);

st.week++;
assert.ok(st.tradeOffers!.every((o) => actionableOffer(st, o)));
const atDeadline = JSON.stringify(st);
generateUserOffers(st, new Rng(3), 2, st.week + 1);
assert.equal(JSON.stringify(st), atDeadline, "do not generate offers that arrive after cutoff");
assert.ok(buildActionItems(st).action.some((a) => /trade offer/.test(a.label)));
advance(st);
assert.equal(st.week, TRADE_DEADLINE_WEEK + 1);
assert.equal(st.tradeOffers!.length, 0, "transition expires closed-window offers");
assert.ok(!buildActionItems(st).action.some((a) => /trade offer/.test(a.label)));
st.week = 13;
assert.ok(!buildActionItems(st).review.some((s) => /deadline.*week/.test(s)));
const holdout = st.players.find((p) => p.teamId === st.userTeamId)!;
holdout.psychology = { holdout: true, teamId: st.userTeamId, filedSeason: st.season, filedWeek: st.week };
assert.match(buildActionItems(st).action.find((a) => /holdout.*inactive/.test(a.label))!.detail, new RegExp(holdout.firstName));
delete st.teams[st.userTeamId].coaches!.oc;
assert.ok(buildActionItems(st).action.some((a) => a.href === "/staff"));

// Projection agrees with the actual writer at every round, including reseeding,
// and every read preserves IDs, RNG, scores, and the full save.
const ps = newGame({ seed: 5 });
ps.phase = "playoffs";
ps.playoffs = { round: "WC", complete: false, championId: null,
  seeds: ["AFC", "NFC"].flatMap((conf) => ps.teams.filter((t) => t.conference === conf).slice(0, 7).map((t, i) => ({ teamId: t.id, seed: i + 1, conference: t.conference }))) };
ps.userTeamId = ps.playoffs.seeds[0].teamId;
assert.equal(postseasonView(ps)!.status, "bye");
for (const round of ["WC", "DIV", "CONF", "SB"] as PlayoffRound[]) {
  ps.playoffs.round = round;
  const before = JSON.stringify(ps);
  const preview = projectedPlayoffGames(ps);
  postseasonView(ps);
  assert.equal(JSON.stringify(ps), before);
  const actual = buildRoundGames(ps);
  assert.deepEqual(preview.map((g) => [g.homeId, g.awayId]), actual.map((g) => [g.homeId, g.awayId]));
  for (const g of actual) { g.played = true; g.homeScore = 20; g.awayScore = 10; }
  ps.games.push(...actual);
}
ps.playoffs.complete = true;
ps.playoffs.championId = ps.userTeamId;
assert.equal(postseasonView(ps)!.status, "champion");
ps.userTeamId = ps.games.find((g) => g.playoffRound === "WC")!.awayId;
assert.equal(postseasonView(ps)!.status, "eliminated");
assert.ok(postseasonView(ps)!.loss);

const annual = newGame({ seed: 42 });
annual.phase = "offseason-recap";
const p = annual.players.find((p) => p.teamId === annual.userTeamId)!;
annual.teams[annual.userTeamId].devFocus = [p.id];
const beforeOvr = p.ovr;
runRecap(annual);
const row = annual.developmentReview!.players.find((r) => r.playerId === p.id)!;
assert.equal(row.before, beforeOvr);
assert.equal(row.after, p.ovr);
assert.equal(row.focus, true);
assert.ok(annual.developmentReview!.players.length <= 90);
assert.deepEqual(decodeSave(encodeSave(annual)).developmentReview, annual.developmentReview);
console.log("FRANCHISE FEEDBACK PASSED: deadlines, holdout, coaching, pure reseeding, outcomes, persistence");

// Payoff reads: sorted round memory, final score/period evidence, no inferred causes.
import { playoffGameFacts, playoffContributions, playoffRunContext } from "./playoffPayoff";
import { blankPlayerGameStat, blankTeamGameStats } from "../core/season/stats";
const payoff = newGame({ seed: 1344531619 });
payoff.userTeamId = 4; payoff.phase = "playoffs";
payoff.playoffs = { round: "DIV", complete: false, championId: null, seeds: [{ teamId: 4, seed: 6, conference: "AFC" }, { teamId: 0, seed: 1, conference: "AFC" }] };
const contributor = payoff.players.find((p) => p.teamId === 4 && p.pos === "QB")!;
const final = { id: 9999, season: payoff.season, week: 22, homeId: 4, awayId: 0, homeScore: 31, awayScore: 26, played: true, playoffRound: "SB" as const,
 boxScore: { home: blankTeamGameStats(), away: blankTeamGameStats(), quarters: { home: [0, 3, 14, 14, 0], away: [10, 13, 0, 3, 0] }, scoringPlays: [], players: [{ ...blankPlayerGameStat(contributor.id, 4, true), passCmp: 20, passAtt: 30, passYds: 280, passTd: 3 }] } };
assert.deepEqual(playoffGameFacts(final, 4), ["Trailed 23–3 at halftime.", "Outscored the opponent 28–3 after halftime to win."]);
assert.deepEqual(playoffGameFacts({ ...final, boxScore: null }, 4), []);
const inconsistent = structuredClone(final); inconsistent.boxScore.quarters.home[0] = 99;
assert.deepEqual(playoffGameFacts(inconsistent, 4), [], "inconsistent periods cannot manufacture a comeback");
assert.equal(playoffContributions(payoff, final)[0].text, "20/30 · 280 passing yards · 3 TD · 0 INT");
const road = { ...final, id: 9998, week: 19, playoffRound: "WC" as const, homeId: 0, awayId: 4, homeScore: 17, awayScore: 30, boxScore: null };
payoff.games = [final, road]; payoff.playoffs.complete = true; payoff.playoffs.championId = 4;
payoff.phase = "offseason-tag";
const payoffBefore = JSON.stringify(payoff);
assert.deepEqual(postseasonView(payoff)!.games.map((g) => g.id), [9998, 9999]);
assert.equal(postseasonView(payoff)!.status, "champion");
assert.equal(playoffRunContext(payoff, [road, final]).roadWins, 1, "neutral championship is not a road win");
assert.equal(postseasonView(payoff)!.games.at(-1)!.homeScore, 31);
assert.equal(JSON.stringify(payoff), payoffBefore, "offseason payoff reads preserve entire state");
payoff.phase = "preseason";
assert.equal(postseasonView(payoff), null, "old postseason does not leak into a new season");
console.log("PLAYOFF PAYOFF PASSED: score, comeback evidence, contributions, road path, offseason retention, immutable reads");
