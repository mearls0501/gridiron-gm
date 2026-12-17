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
import { advanceOffseason, signPlayer } from "./offseason";
import { Rng } from "./rng";
import { depthList, refreshDepthCharts } from "./generate";
import { nominalOrder, positionOrders } from "./depthChart";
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
  isStarter,
  moneyDiscontent,
  plantDemand,
  psychReason,
  roleDiscontent,
  tradeRequestDetail,
  psychologyCensus,
  psychologyCensusByCharacter,
  psychologyView,
  resolveDemand,
  runPsychology,
  unavailableDemandStarters,
} from "./psychology";
import { rolloverTradeCounter } from "./trades";
import { GameState, Player, Position, ProspectProfile, RiskGrade, STARTERS } from "./types";

function ok(label: string) { console.log("ok   ", label); }

function stripPsych(st: GameState): GameState {
  const raw = JSON.parse(JSON.stringify(st)) as GameState;
  delete raw.psychTick;
  for (const p of raw.players) delete p.psychology;
  return raw;
}

// Stale manual entries must not create a bench role, nor erase a new signing.
// Roles read the stored chart the way the weekly refresh reconciles it (#197).
for (const newlySigned of [false, true]) {
  const st = newGame({ seed: 1344531619, userTeamId: 4 });
  const team = st.teams[4]; team.depthChartManual = true;
  const [departed, incumbent, player, released] = st.players.filter(p => p.teamId === 4 && p.pos === "OG" && !p.retired && !p.prospect);
  departed.teamId = 5; released.teamId = null;
  incumbent.ovr = 75; player.ovr = 80; player.yearsPro = 2;
  // Paid adequately: any filing in this case would be a false role complaint.
  player.contract!.baseSalary = player.contract!.baseSalary.map(() => 100_000_000);
  player.contract!.apy = 100_000_000; // pay is read from the signing APY (playtest 3, m8)
  player.injuryWeeks = 0; delete player.status;
  const wrongPosition = st.players.find(p => p.teamId === 4 && p.pos === "QB")!;
  const retired = st.players.find(p => p.teamId === 5 && p.pos === "OG" && p.id !== departed.id)!;
  retired.retired = true;
  const prospect = st.players.find(p => p.prospect)!;
  prospect.teamId = 4; prospect.pos = "OG";
  team.depthChart.OG = [departed.id, released.id, retired.id, -123, wrongPosition.id, prospect.id, incumbent.id, incumbent.id,
    ...(newlySigned ? [] : [player.id, player.id])];
  if (newlySigned) {
    player.teamId = null; player.contract = null;
    const signing = signPlayer(st, player.id, 4, 3, 20_000_000, new Rng(123));
    assert.equal(signing.ok, true, signing.reason ?? "normal signing succeeds");
    assert.ok(!team.depthChart.OG.includes(player.id), "real signing leaves the manual chart untouched");
  }
  player.psychology = { tradeRequest: true, reason: "role", teamId: 4, filedSeason: st.season, filedWeek: st.week };
  const before = JSON.stringify(st);
  // Listed: stored order. Unlisted signing: slotted by rating, as the next refresh writes it.
  const expected = newlySigned ? [player.id, incumbent.id] : [incumbent.id, player.id];
  assert.deepEqual(nominalOrder(st, team, "OG").map(p => p.id), expected);
  assert.deepEqual(nominalOrder(st, team, "OG").map(p => p.id), depthList(st, team, "OG").filter(p => !p.prospect).map(p => p.id),
    "roles agree with the depth desk for an edited position");
  assert.equal(isStarter(st, player), true);
  assert.equal(roleDiscontent(st, player), false);
  assert.equal(moneyDiscontent(st, player), false);
  assert.equal(psychReason(st, player), null);
  assert.match(tradeRequestDetail(st, player), newlySigned ? /is OG1 / : /is OG2 /);
  assert.equal(JSON.stringify(st), before, "reading roles preserves the entire manual save and parent RNG");
  const parent = st.rngState, savedChart = structuredClone(team.depthChart);
  runPsychology(st);
  assert.equal(player.psychology!.tradeRequest, false, "adequately paid actual starter's existing role request clears at evaluation");
  assert.deepEqual(team.depthChart, savedChart);
  assert.equal(team.depthChartManual, true);
  assert.equal(st.rngState, parent);
  // Later ticks must not file a new role complaint for this two-year player.
  for (let week = 1; week <= 18; week++) {
    st.week = week; runPsychology(st);
    assert.ok(!player.psychology?.tradeRequest && !player.psychology?.holdout);
  }
  assert.deepEqual(team.depthChart, savedChart);
  // A holdout or a fresh injury does not erase the nominal role.
  startRegularSeason(st);
  player.psychology = { holdout: true, reason: "money", teamId: 4, filedSeason: st.season, filedWeek: 1 };
  assert.equal(isStarter(st, player), true);
  player.injuryWeeks = 3;
  assert.equal(isStarter(st, player), true, "injury does not erase the nominal role");
  ok(`${newlySigned ? "unlisted signing" : "retained starter"}: stale/duplicate/foreign-position members ignored; role and lifecycle agree; manual order intact`);
}
{
  const st = newGame({ seed: 41, userTeamId: 4 });
  const team = st.teams[4]; team.depthChartManual = true;
  const [first, second, signing, last] = st.players.filter(p => p.teamId === 4 && p.pos === "OG" && !p.retired && !p.prospect);
  for (const p of [first, second, signing, last]) { p.injuryWeeks = 0; delete p.status; }
  first.ovr = 75; second.ovr = 76; signing.ovr = 74; signing.yearsPro = 2; last.ovr = 60;
  team.depthChart.OG = [second.id, first.id]; // Deliberate order; new signing is absent.
  const before = JSON.stringify(st), orders = positionOrders(st);
  assert.deepEqual(orders(team, "OG").map(p => p.id), [second.id, first.id, signing.id, last.id]);
  assert.equal(isStarter(st, signing), false, "a lower-rated signing slots behind the GM's incumbents");
  assert.equal(roleDiscontent(st, signing), true, "a genuinely buried player can still complain");
  assert.equal(JSON.stringify(st), before, "role reads do not write the save");
  // A stronger signing slots by rating, the same way the refresh and desk place him.
  signing.ovr = 90;
  assert.deepEqual(positionOrders(st)(team, "OG").map(p => p.id), [signing.id, second.id, first.id, last.id]);
  assert.equal(isStarter(st, signing), true);
  assert.equal(roleDiscontent(st, signing), false);
  // The last-starter comparison must also ignore a departed low-rated player.
  const departed = st.players.find(p => p.teamId === 5 && p.pos === "OG")!;
  departed.ovr = 50; first.ovr = 92; second.ovr = 91; signing.ovr = 75;
  team.depthChart.OG = [departed.id, second.id, first.id];
  assert.equal(roleDiscontent(st, signing), false, "a foreign low rating cannot make a legitimate bench role look unfair");
  team.depthChart.OG = [second.id, first.id];
  signing.ovr = 74;
  // No persistent cache: a new read sees roster changes, not the previous view.
  second.teamId = null;
  assert.equal(isStarter(st, signing), true);
  assert.deepEqual(nominalOrder(st, team, "OG").map(p => p.id), [first.id, signing.id, last.id]);
  ok("manual order kept; unlisted members slot by rating (#197); reads refresh after roster changes");
}
// A valid, complete chart reads exactly as stored: no behaviour change on refreshed charts.
for (const seed of [1, 7, 42]) {
  const st = newGame({ seed });
  const orders = positionOrders(st);
  let lists = 0;
  for (const team of st.teams) for (const pos of Object.keys(team.depthChart) as Position[]) {
    assert.deepEqual(orders(team, pos).map(p => p.id), team.depthChart[pos], `seed ${seed} team ${team.id} ${pos}`);
    lists++;
  }
  assert.ok(lists > 400);
}
{
  // Mid-season: every chart that is a valid, complete list of the club's
  // current players at that position still reads exactly as stored, including
  // players hurt since the last refresh.
  const st = newGame({ seed: 42 });
  startRegularSeason(st);
  for (let i = 0; i < 6; i++) advance(st);
  const orders = positionOrders(st);
  let valid = 0, hurt = 0;
  for (const team of st.teams) for (const pos of Object.keys(team.depthChart) as Position[]) {
    const ids = team.depthChart[pos];
    const roster = st.players.filter(p => p.teamId === team.id && p.pos === pos && !p.retired && !p.prospect).map(p => p.id);
    if (ids.length !== roster.length || new Set(ids).size !== ids.length || !ids.every(id => roster.includes(id))) continue;
    assert.deepEqual(orders(team, pos).map(p => p.id), ids);
    valid++;
    hurt += orders(team, pos).filter(p => p.injuryWeeks > 0).length;
  }
  assert.ok(valid > 300 && hurt > 0, `valid ${valid}, hurt ${hurt}`);
}
ok("refreshed charts: nominal order equals the stored chart (three fresh seeds, one mid-season league)");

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
  // Preseason: a demand to review, not yet an inactive player.
  assert.equal(st.phase, "preseason");
  assert.equal(hold!.urgent, false, "a preseason holdout is a demand, not an inactive player");
  assert.match(hold!.label, /holdout demand/);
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
  assert.match(hold!.label, /^4 holdout demands/);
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

// unavailableDemandStarters: the user's nominal starters out on a live
// holdout. A backup holding out, a preseason demand and an injured holdout
// are not listed. Reading it writes nothing and draws nothing.
{
  const st = newGame({ seed: 23 });
  const team = st.teams[st.userTeamId];
  const qbs = nominalOrder(st, team, "QB");
  assert.ok(qbs.length > STARTERS.QB, "need a QB starter and a backup");
  const starter = qbs[0];
  const backup = qbs[STARTERS.QB];
  starter.injuryWeeks = 0;
  backup.injuryWeeks = 0;
  plantDemand(st, starter.id, "holdout", "money");
  plantDemand(st, backup.id, "holdout", "money");
  assert.equal(st.phase, "preseason");
  assert.equal(unavailableDemandStarters(st).size, 0, "a preseason demand keeps no one out yet");

  startRegularSeason(st);
  plantDemand(st, starter.id, "holdout", "money");
  plantDemand(st, backup.id, "holdout", "money");
  assert.equal(isHoldoutInactive(st, starter), true);
  assert.equal(isHoldoutInactive(st, backup), true);
  const before = JSON.stringify(st);
  const rng = st.rngState;
  const out = unavailableDemandStarters(st);
  assert.equal(out.has(starter.id), true, "QB1 holding out is listed");
  assert.equal(out.has(backup.id), false, "QB2 holding out is not a starter");
  for (const id of out) {
    const p = st.players.find((x) => x.id === id)!;
    assert.equal(p.teamId, st.userTeamId);
    assert.equal(isStarter(st, p), true);
  }
  assert.equal(JSON.stringify(st), before, "the read writes nothing");
  assert.equal(st.rngState, rng, "the read draws nothing");
  assert.deepEqual([...unavailableDemandStarters(st)], [...out], "same answer twice");

  starter.injuryWeeks = 3;
  assert.equal(unavailableDemandStarters(st).has(starter.id), false, "an injured holdout is out for the injury");
  starter.injuryWeeks = 0;
  resolveDemand(st, starter.id);
  assert.equal(unavailableDemandStarters(st).has(starter.id), false, "a resolved holdout plays");

  const cpu = st.players.find((p) => p.teamId !== null && p.teamId !== st.userTeamId && !p.prospect && !p.retired)!;
  plantDemand(st, cpu.id, "holdout", "money");
  assert.equal(unavailableDemandStarters(st).has(cpu.id), false, "another club's holdout is not the user's");
  ok("unavailableDemandStarters: starter vs backup, injured holdout, pure read");
}

// ---- M5: an injury-driven demotion is not a loss of role ------------------
// The automatic sort drops a hurt starter to the bottom of his room. Neither
// the injury nor the stale chart after he heals may file a role request, and
// a role request already open on those grounds clears once he holds the role.
function injuryFixture(seed: number) {
  const st = newGame({ seed, userTeamId: 4 });
  startRegularSeason(st);
  const team = st.teams[4];
  team.depthChartManual = false; delete team.depthChartManualAt;
  const room = st.players.filter(p => p.teamId === 4 && p.pos === "CB" && !p.retired && !p.prospect);
  assert.ok(room.length >= STARTERS.CB + 2, "fixture needs a full CB room");
  st.players = room; // Isolate the evaluation from league-wide caps.
  const [p, ...rest] = room;
  for (const q of room) { delete q.psychology; delete q.status; q.injuryWeeks = 0; q.yearsPro = 5; }
  rest.forEach((q, i) => { q.ovr = 79 - i; });
  p.ovr = 82; p.draftedRound = null;
  // Paid well above his market: only role can make him unhappy.
  p.contract = { years: 3, yearsRemaining: 3, baseSalary: [60_000_000, 60_000_000, 60_000_000],
    signingBonus: 0, bonusProrationYears: 3, signedSeason: st.season, guaranteedYears: 0 };
  refreshDepthCharts(st);
  assert.equal(isStarter(st, p), true, "healthy, he is CB1");
  return { st, team, p };
}
{
  const { st, team, p } = injuryFixture(42);
  p.injuryWeeks = 8; p.injuryDesc = "Foot fracture";
  refreshDepthCharts(st);
  assert.equal(team.depthChart.CB[team.depthChart.CB.length - 1], p.id, "the auto sort drops him to the bottom");
  assert.equal(isStarter(st, p), false, "nominally demoted");
  assert.equal(roleDiscontent(st, p), false, "a hurt starter has no role complaint");
  assert.equal(psychReason(st, p), null);
  const parent = st.rngState;
  for (let week = 1; week <= 18; week++) {
    st.week = week; delete st.psychTick; runPsychology(st);
    assert.ok(!p.psychology?.tradeRequest, `no role request while hurt (week ${week})`);
  }
  // Healed but the chart has not refreshed yet: still not a loss of role.
  p.injuryWeeks = 0; p.injuryDesc = null;
  assert.equal(isStarter(st, p), false, "stale chart still lists him at the bottom");
  assert.equal(roleDiscontent(st, p), false, "healed, awaiting the refresh: no role complaint");
  assert.match(tradeRequestDetail(st, p), /is CB\d+ \(CB1 at the next depth refresh\)/);
  for (let week = 1; week <= 18; week++) {
    st.season++; st.week = week; delete st.psychTick; runPsychology(st);
    assert.ok(!p.psychology?.tradeRequest, `no role request on the stale chart (eval ${week})`);
  }
  assert.equal(st.rngState, parent, "psychology never touches the parent stream");
  ok("injury-driven demotion: no role request while hurt or before the refresh");
}
{
  // A role request filed during an injury (older saves, e.g. the playtest's
  // Tanner Robinson Jr.) clears once he holds the role at healthy standing.
  const { st, p } = injuryFixture(7);
  p.injuryWeeks = 5;
  refreshDepthCharts(st);
  plantDemand(st, p.id, "tradeRequest", "role");
  assert.match(tradeRequestDetail(st, p), /\(CB1 when healthy\)/);
  st.week = 2; delete st.psychTick; runPsychology(st);
  assert.equal(p.psychology?.tradeRequest, false, "role restored at healthy standing: the request clears");
  ok("a role request filed on an injury demotion clears once the role is restored");
}
{
  // A playoff injury can put TE2 first on the live chart after elimination.
  const { st, team, p: incumbent } = injuryFixture(42);
  const backup = st.players[1];
  st.players = [incumbent, backup];
  incumbent.pos = backup.pos = "TE";
  backup.contract = structuredClone(incumbent.contract);
  backup.draftedRound = null;
  refreshDepthCharts(st);
  plantDemand(st, backup.id, "tradeRequest", "role");
  st.phase = "playoffs";
  st.week = 20;
  incumbent.injuryWeeks = 2;
  delete st.psychTick;
  runPsychology(st);
  assert.equal(backup.psychology?.tradeRequest, true, "injury before the next refresh");
  refreshDepthCharts(st);
  assert.equal(isStarter(st, backup), true);
  assert.match(tradeRequestDetail(st, backup), /temporary cover.*wants a starting role/);
  st.week++;
  runPsychology(st);
  assert.equal(backup.psychology?.tradeRequest, true, "cover is not a permanent promotion");
  incumbent.status = "ir";
  st.week++;
  runPsychology(st);
  assert.equal(backup.psychology?.tradeRequest, true, "IR does not vacate the assignment");
  assert.ok(!st.ledger?.some(e => e.k === "requestEnd" && e.p?.includes(backup.id)));
  team.depthChartManual = true;
  team.depthChartManualAt = ["TE"];
  st.week++;
  runPsychology(st);
  assert.equal(backup.psychology?.tradeRequest, false, "the GM explicitly promoted the backup");
  ok("temporary playoff cover keeps a role request open until an actual promotion");
}
{
  // A genuinely buried player still complains, and his request clears when the
  // GM restores the role (hand-ordered chart: injury plays no part).
  const { st, team, p } = injuryFixture(11);
  team.depthChart.CB = [...team.depthChart.CB.filter(id => id !== p.id), p.id];
  team.depthChartManual = true; team.depthChartManualAt = ["CB"];
  assert.equal(roleDiscontent(st, p), true, "healthy and benched by the GM: a real role complaint");
  plantDemand(st, p.id, "tradeRequest", "role");
  st.week = 2; delete st.psychTick; runPsychology(st);
  assert.equal(p.psychology?.tradeRequest, true, "still benched: still open");
  assert.match(tradeRequestDetail(st, p), /wants a starting role/);
  team.depthChart.CB = [p.id, ...team.depthChart.CB.filter(id => id !== p.id)];
  st.week = 3; delete st.psychTick; runPsychology(st);
  assert.equal(p.psychology?.tradeRequest, false, "role restored: the request clears");
  ok("a real benching still files and clears when the role is restored");
}

// ---- M4: the shown reason is the one keeping the request open --------------
{
  const { st, p } = injuryFixture(42);
  // Filed for role, now CB1 but paid well under his market: pay keeps it open.
  p.contract = { years: 3, yearsRemaining: 3, baseSalary: [900_000, 900_000, 900_000],
    signingBonus: 0, bonusProrationYears: 3, signedSeason: st.season, guaranteedYears: 0 };
  assert.equal(isStarter(st, p), true);
  assert.equal(moneyDiscontent(st, p), true, "fixture is underpaid");
  plantDemand(st, p.id, "tradeRequest", "role");
  st.week = 2; delete st.psychTick; runPsychology(st);
  assert.equal(p.psychology?.tradeRequest, true, "pay keeps the request open");
  assert.match(tradeRequestDetail(st, p), /is CB1 and wants to be paid with the market\./);
  assert.doesNotMatch(tradeRequestDetail(st, p), /starting role/);
  // Benched as well: both reasons, and the text follows.
  const team = st.teams[4];
  team.depthChart.CB = [...team.depthChart.CB.filter(id => id !== p.id), p.id];
  team.depthChartManual = true; team.depthChartManualAt = ["CB"];
  assert.match(tradeRequestDetail(st, p), /wants snaps and a new deal/);
  // Paid but still benched: back to role.
  p.contract.baseSalary = [60_000_000, 60_000_000, 60_000_000];
  assert.match(tradeRequestDetail(st, p), /wants a starting role/);
  ok("tradeRequestDetail names the reason keeping the request open, and follows it");
}

console.log("ok    psychology people layer");
