/**
 * Player psychology: contract-year flags, holdouts, trade requests.
 * Child stream only. Frequency is measured here so it cannot float.
 *
 * Run: npx tsx lib/core/psychology.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { decodeSave, encodeSave } from "../store/codec";
import { buildBriefing } from "./season/briefing";
import { advance, startRegularSeason } from "./season/engine";
import { advanceOffseason } from "./offseason";
import { playOutPreseason } from "./preseason";
import {
  CHARACTER_HOLDOUT,
  HOLDOUT_AUTO_REPORT_WEEKS,
  HOLDOUT_CAP,
  HOLDOUT_P,
  TRADE_CAP,
  characterHoldoutMultiplier,
  contractApy,
  holdoutChance,
  isContractYear,
  isHoldoutInactive,
  plantDemand,
  psychologyCensus,
  psychologyCensusByCharacter,
  psychologyView,
  resolveDemand,
  runPsychology,
} from "./psychology";
import { rolloverTradeCounter } from "./trades";
import { GameState, Player, ProspectProfile, RiskGrade } from "./types";

function ok(label: string) { console.log("ok   ", label); }

function stripPsych(st: GameState): GameState {
  const raw = JSON.parse(JSON.stringify(st)) as GameState;
  delete raw.psychTick;
  for (const p of raw.players) delete p.psychology;
  return raw;
}

// A later demand must not erase the auto-report guard when IR clears it.
for (const userTeamId of [4, 0]) {
  const st = newGame({ seed: 42, userTeamId: 4 });
  st.userTeamId = userTeamId; // Exercise the same lifecycle for user and CPU clubs.
  const p = st.players.find(p => p.teamId === 4 && p.pos === "QB")!;
  st.players = [p];
  p.ovr = 90; p.yearsPro = 5; p.draftedRound = null;
  delete p.status; p.injuryWeeks = 0;
  p.contract = { years: 3, yearsRemaining: 3, baseSalary: [400_000, 400_000, 400_000],
    signingBonus: 0, bonusProrationYears: 3, signedSeason: st.season, guaranteedYears: 0 };
  const team = st.teams[4]; team.depthChart.QB = [p.id]; team.depthChartManual = true;
  const contract = structuredClone(p.contract), chart = structuredClone(team.depthChart), parent = st.rngState;
  st.phase = "regular"; st.week = 1;
  plantDemand(st, p.id, "holdout", "money");
  for (let week = 1; week <= HOLDOUT_AUTO_REPORT_WEEKS; week++) {
    st.week = week; runPsychology(st);
    assert.equal(isHoldoutInactive(st, p), true);
  }
  st.week = 5; runPsychology(st);
  assert.equal(p.psychology?.holdout, false);
  assert.equal(p.psychology?.autoReportedSeason, st.season);
  for (let week = 6; week <= 19; week++) {
    st.week = week; st.phase = week > 18 ? "playoffs" : "regular"; runPsychology(st);
    assert.equal(!!p.psychology?.holdout, false);
  }
  assert.equal(p.psychology?.tradeRequest, true, "unchanged seeded money request files in week 19");
  assert.equal(p.psychology?.filedWeek, 19, "new demand gets fresh filing metadata");
  assert.equal(p.psychology?.autoReportedSeason, st.season, "trade request retains the auto-report marker");
  // Normal codec round-trip must preserve the guard while a request is live.
  assert.deepEqual(decodeSave(encodeSave(st)).players[0].psychology, p.psychology);
  p.status = "ir"; p.injuryWeeks = 3; st.week = 20; runPsychology(st);
  assert.equal(p.psychology?.tradeRequest, false, "IR clears the starter's money request under existing rules");
  assert.equal(p.psychology?.autoReportedSeason, st.season);
  delete p.status; p.injuryWeeks = 0;
  const nextSeason = structuredClone(st);
  const unguarded = structuredClone(st);
  delete unguarded.players[0].psychology!.autoReportedSeason;
  unguarded.week = 21; runPsychology(unguarded);
  assert.equal(unguarded.players[0].psychology?.holdout, true, "this exact seeded return would re-file without the marker");
  for (let week = 21; week <= 22; week++) {
    st.week = week; runPsychology(st);
    assert.equal(!!p.psychology?.holdout, false, "injury return cannot start another same-season holdout");
    assert.equal(isHoldoutInactive(st, p), false);
  }
  assert.equal(st.seasonCounters?.holdouts, 1);
  assert.equal(st.seasonCounters?.tradeRequests, 2, "same-season trade requests remain eligible");
  assert.equal(st.rngState, parent);
  assert.deepEqual(p.contract, contract);
  assert.deepEqual(team.depthChart, chart);
  assert.equal(team.depthChartManual, true);
  nextSeason.season++;
  let newSeasonHoldout = false;
  for (let week = 1; week <= 18; week++) {
    nextSeason.week = week; nextSeason.phase = "regular"; runPsychology(nextSeason);
    newSeasonHoldout ||= !!nextSeason.players[0].psychology?.holdout;
  }
  assert.equal(newSeasonHoldout, true, "last season's marker does not prevent a new-season holdout");
  ok(`${userTeamId === 4 ? "user" : "CPU"}: auto-report survives trade request, codec and IR; no same-season repeat`);
}

{
  const st = newGame({ seed: 41 });
  const before = st.rngState;
  assert.equal(st.psychTick === undefined, true, "newGame does not evaluate psychology");
  runPsychology(st);
  assert.equal(st.rngState, before, "psychology child stream must not move the parent");
  const tick = st.psychTick;
  assert.ok(tick, "tick is written");
  const again = st.rngState;
  runPsychology(st);
  assert.equal(st.rngState, again);
  assert.equal(tick.week, st.week);
  ok("runPsychology is child-stream; parent still; same week is a no-op");
}

{
  const a = newGame({ seed: 42 });
  const b = newGame({ seed: 42 });
  runPsychology(a);
  runPsychology(b);
  const ids = (st: GameState, kind: "holdout" | "tradeRequest") =>
    st.players.filter((p) => p.psychology?.[kind]).map((p) => p.id).sort((x, y) => x - y);
  assert.deepEqual(ids(a, "holdout"), ids(b, "holdout"));
  assert.deepEqual(ids(a, "tradeRequest"), ids(b, "tradeRequest"));
  const c = newGame({ seed: 43 });
  runPsychology(c);
  assert.ok(c.psychTick, "other seed also ticks");
  ok("same seed same filings; child stream is keyed");
}

{
  const st = stripPsych(newGame({ seed: 17 }));
  assert.equal(st.psychTick === undefined, true);
  const before = st.rngState;
  runPsychology(st);
  assert.equal(st.rngState, before);
  const round = decodeSave(encodeSave(st));
  assert.equal(round.psychTick && round.psychTick.season, st.psychTick && st.psychTick.season);
  const filed = st.players.find((p) => p.psychology?.holdout || p.psychology?.tradeRequest);
  if (filed) {
    const back = round.players.find((p) => p.id === filed.id)!;
    assert.equal(!!back.psychology?.holdout, !!filed.psychology?.holdout);
    assert.equal(!!back.psychology?.tradeRequest, !!filed.psychology?.tradeRequest);
  }
  ok("old save without psychology loads; codec keeps the flags");
}

{
  const st = newGame({ seed: 19 });
  const user = st.players.find((p) => p.teamId === st.userTeamId && !p.prospect && p.ovr >= 70)!;
  assert.ok(user);
  plantDemand(st, user.id, "holdout", "money");
  plantDemand(st, user.id, "holdout", "money"); // last write wins
  const b = buildBriefing(st);
  const hold = b.actionItems.find((a) => /holdout/i.test(a.label));
  assert.ok(hold, "briefing surfaces a planted holdout");
  assert.equal(hold!.href, "/finances");
  assert.equal(hold!.urgent, true);
  assert.ok(hold!.detail.includes(user.lastName) || hold!.label.includes("holdout"));

  const other = st.players.find((p) => p.teamId === st.userTeamId && p.id !== user.id && !p.prospect)!;
  plantDemand(st, other.id, "tradeRequest", "role");
  const b2 = buildBriefing(st);
  const trade = b2.actionItems.find((a) => /trade request/i.test(a.label));
  assert.ok(trade, "briefing surfaces a planted trade request");
  assert.equal(trade!.href, "/trades");
  assert.ok(b2.reviewItems.some((r) => /contract-year/i.test(r)), "contract-year players are on the desk");
  ok("briefing shows planted holdout + trade request; contract-year is review");
}

{
  const st = newGame({ seed: 19 });
  const club = st.players.filter((p) => p.teamId === st.userTeamId && !p.prospect && !p.retired);
  assert.ok(club.length >= 4, "need four rostered players");
  for (const p of club.slice(0, 4)) plantDemand(st, p.id, "holdout", "money");
  const hold = buildBriefing(st).actionItems.find((a) => /holdout/i.test(a.label));
  assert.ok(hold);
  assert.match(hold!.label, /^4 holdouts/);
  assert.match(hold!.detail, /and 1 more/, "the card names the holdouts it did not list");
  ok("holdout card count matches the names it shows");
}

{
  const st = newGame({ seed: 21 });
  const p = st.players.find((x) => x.teamId === st.userTeamId && x.contract && !x.prospect)!;
  plantDemand(st, p.id, "tradeRequest", "role");
  assert.equal(resolveDemand(st, p.id), true);
  assert.equal(!!p.psychology?.tradeRequest, false);
  const view = psychologyView(st, st.userTeamId);
  assert.equal(view.tradeRequests.length, 0);
  ok("resolveDemand clears a request without touching contracts");
}

{
  const seeds = [11, 22, 33, 44, 55, 66, 77, 88];
  const rows: { holdouts: number; tradeRequests: number; contractYear: number }[] = [];
  for (const seed of seeds) {
    const st = newGame({ seed });
    const before = st.rngState;
    runPsychology(st);
    assert.equal(st.rngState, before, `parent moved on seed ${seed}`);
    const c = psychologyCensus(st);
    assert.ok(c.holdouts <= HOLDOUT_CAP, `holdouts ${c.holdouts} over cap`);
    assert.ok(c.tradeRequests <= TRADE_CAP, `trades ${c.tradeRequests} over cap`);
    rows.push(c);
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const holdMean = mean(rows.map((r) => r.holdouts));
  const tradeMean = mean(rows.map((r) => r.tradeRequests));
  const cyMean = mean(rows.map((r) => r.contractYear));
  console.log(`##M psychology.fixture.holdoutsMean ${holdMean.toFixed(2)}`);
  console.log(`##M psychology.fixture.tradeRequestsMean ${tradeMean.toFixed(2)}`);
  console.log(`##M psychology.fixture.contractYearMean ${cyMean.toFixed(2)}`);
  assert.ok(holdMean >= 1 && holdMean <= 14, `holdout mean ${holdMean} outside 1–14`);
  assert.ok(tradeMean >= 0 && tradeMean <= 16, `trade-request mean ${tradeMean} outside 0–16`);
  assert.ok(cyMean >= 200 && cyMean <= 900, `contract-year mean ${cyMean} is not a league`);
  const any = rows.some((r) => r.holdouts + r.tradeRequests > 0);
  assert.ok(any, "at least one seed filed a demand");
  ok(`frequency harness: holdouts ${holdMean.toFixed(1)} / trades ${tradeMean.toFixed(1)} / CY ${cyMean.toFixed(0)}`);
}

{
  const st = newGame({ seed: 42 });
  runPsychology(st);
  const p = st.players.find((x) => x.contract && x.contract.yearsRemaining === 1 && !x.prospect);
  if (p) {
    assert.equal(isContractYear(p), true);
    assert.ok(contractApy(p) >= 0);
  }
  const userCy = st.players.filter((x: Player) => x.teamId === st.userTeamId && isContractYear(x) && x.ovr >= 70);
  const briefing = buildBriefing(st);
  if (userCy.length > 0) {
    assert.ok(briefing.reviewItems.some((r) => /contract-year/i.test(r)));
  }
  ok("contract-year is a flag + briefing note, not a sim hook");
}

{
  const st = newGame({ seed: 42 });
  assert.equal(st.psychTick === undefined, true);
  startRegularSeason(st);
  assert.equal(st.psychTick?.season, st.season);
  assert.equal(st.psychTick?.week, 1, "startRegularSeason evaluates week 1");
  const afterStart = st.rngState;
  runPsychology(st);
  assert.equal(st.rngState, afterStart, "hook does not draw the parent stream");

  const tick = st.psychTick!;
  const weekBefore = st.week;
  advance(st);
  assert.equal(st.week, weekBefore + 1);
  assert.equal(st.psychTick?.week, st.week, "advance reticks after the week increments");
  assert.notEqual(st.psychTick!.week, tick.week);

  const parent = st.rngState;
  delete st.psychTick;
  runPsychology(st);
  assert.equal(st.rngState, parent, "parent rngState unchanged across runPsychology");
  const census = psychologyCensus(st);
  assert.ok(
    census.holdouts + census.tradeRequests + census.contractYear > 0,
    "demands or contract-year notes can appear after a week advance",
  );
  ok("season hooks: startRegularSeason + advance retick; parent still");
}

{
  const st = newGame({ seed: 31 });
  runPsychology(st);
  const first = st.psychTick!;
  st.phase = "offseason-final";
  playOutPreseason(st);
  advanceOffseason(st);
  assert.equal(st.phase, "preseason");
  assert.equal(st.week, 0);
  assert.equal(st.psychTick?.season, st.season);
  assert.equal(st.psychTick?.week, 0);
  assert.ok(st.psychTick!.season !== first.season, "camp finalize reticks the new season");
  const parent = st.rngState;
  runPsychology(st);
  assert.equal(st.rngState, parent, "camp hook does not draw the parent stream");
  ok("offseason-final camp hook evaluates week 0 of the new season");
}

{
  const st = newGame({ seed: 19 });
  assert.equal(st.seasonCounters?.holdouts ?? 0, 0);
  assert.equal(st.seasonCounters?.tradeRequests ?? 0, 0);
  const user = st.players.find((p) => p.teamId === st.userTeamId && !p.prospect && p.ovr >= 70)!;
  const other = st.players.find((p) => p.teamId === st.userTeamId && p.id !== user.id && !p.prospect)!;
  plantDemand(st, user.id, "holdout", "money");
  plantDemand(st, other.id, "tradeRequest", "role");
  assert.equal(st.seasonCounters?.holdouts, 1, "holdout declaration increments the counter");
  assert.equal(st.seasonCounters?.tradeRequests, 1, "trade-request declaration increments the counter");
  rolloverTradeCounter(st);
  assert.equal(st.seasonCounters?.holdouts, 0, "rollover resets holdouts");
  assert.equal(st.seasonCounters?.holdoutsLast, 1, "closed year lives on holdoutsLast");
  assert.equal(st.seasonCounters?.tradeRequests, 0, "rollover resets tradeRequests");
  assert.equal(st.seasonCounters?.tradeRequestsLast, 1, "closed year lives on tradeRequestsLast");
  ok("seasonCounters holdouts / tradeRequests increment at declaration and roll ...Last");
}

{
  const stub = (grade: RiskGrade): Player =>
    ({ profile: { college: "", classYear: "SR", heightIn: 74, weightLb: 220, combine: {}, medicalRisk: "clean", characterRisk: grade, coachability: 60 } }) as Player;
  assert.equal(characterHoldoutMultiplier(stub("clean")), 1);
  assert.equal(characterHoldoutMultiplier(stub("major")), CHARACTER_HOLDOUT.major);
  assert.equal(holdoutChance(stub("major")), Math.min(0.85, HOLDOUT_P * CHARACTER_HOLDOUT.major));
  assert.ok(holdoutChance(stub("major")) > holdoutChance(stub("clean")));
  ok("characterRisk scales holdout chance; major escalates");
}

{
  const grades: RiskGrade[] = ["clean", "minor", "moderate", "major"];
  const stubProfile = (characterRisk: RiskGrade): ProspectProfile => ({
    college: "", classYear: "SR", heightIn: 74, weightLb: 220,
    combine: {}, medicalRisk: "clean", characterRisk, coachability: 60,
  });
  const seeds = [11, 22, 33, 44, 55, 66, 77, 88];
  let cleanH = 0, cleanN = 0, majorH = 0, majorN = 0;
  for (const seed of seeds) {
    const st = newGame({ seed });
    let i = 0;
    for (const p of st.players) {
      if (p.teamId === null || p.retired || p.prospect) continue;
      const g = grades[i++ % 4];
      if (p.profile) p.profile.characterRisk = g;
      else p.profile = stubProfile(g);
    }
    const before = st.rngState;
    runPsychology(st);
    assert.equal(st.rngState, before, `parent moved on planted seed ${seed}`);
    const c = psychologyCensusByCharacter(st);
    cleanH += c.clean.holdouts;
    cleanN += c.clean.players;
    majorH += c.major.holdouts;
    majorN += c.major.players;
  }
  const cleanRate = cleanN ? cleanH / cleanN : 0;
  const majorRate = majorN ? majorH / majorN : 0;
  const ratio = cleanRate > 0 ? majorRate / cleanRate : 0;
  console.log(`##M psychology.holdoutsByCharacter ${ratio.toFixed(4)}`);
  assert.ok(Number.isFinite(ratio) && ratio >= 0, `holdoutsByCharacter ${ratio} is not a rate`);
  ok(`holdoutsByCharacter major/clean ${ratio.toFixed(2)} (${majorH}/${majorN} vs ${cleanH}/${cleanN})`);
}

console.log("ok    psychology people layer");
