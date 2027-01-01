/**
 * Regression: rookie slot scale and compensatory picks (Lane C).
 *
 * Rookie deals were flat per round (pick 1 = pick 32). The draft was 224
 * (7×32) with no compensatory awards. Both are published CBA-shaped rules,
 * ungated — see docs/nfl-reference.md §4.
 *
 * Run: npx tsx lib/core/draftRules.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { makeContract } from "./generate";
import { Rng } from "./rng";
import { applyGameStats, blankPlayerGameStat, blankSeasonLine, blankTeamGameStats } from "./season/stats";
import { Game, salaryCap, LEAGUE_MINIMUM, PickOwnership, Player } from "./types";
import {
  awardCompensatoryPicks,
  acceptMoveUp, availableProspects, moveUpReview, signUdfa, stepFullDraft,
  buildDraftPicks,
  COMP_PICK_ORIGIN,
  computeCompensatoryAwards,
  cpuPick,
  draftContinuity,
  initDraft,
  makePick,
  qualifyingUfaMoves,
  rookieContract,
  rookieSlotApy,
  rookieSlotShare,
  udfaContract,
} from "./offseason/draft";
import { enterDraft, fundDraftClasses, rookieBillsByTeam } from "./offseason";
import { teamCap } from "./select";

function plantUfa(
  st: ReturnType<typeof newGame>,
  fromId: number,
  toId: number,
  apy: number,
  games = 16,
  skip: Set<number> = new Set(),
): Player {
  const p = st.players.find(
    (x) =>
      x.teamId === fromId &&
      !x.retired &&
      !x.prospect &&
      x.contract &&
      !skip.has(x.id)
  );
  assert.ok(p, "need a rostered player to plant");
  const line = blankSeasonLine(st.season, fromId);
  line.games = games;
  p.stats = p.stats.filter((s) => s.season !== st.season);
  p.stats.push(line);
  p.teamId = toId;
  p.prospect = false;
  p.retired = false;
  p.draftClassSeason = st.season - 4;
  p.yearsPro = 4;
  p.contract = makeContract(new Rng(1), apy, 4, st.season, 2);
  return p;
}

// (1) Pick 1 rookie APY is above pick 32 in the same round.
{
  const st = newGame({ seed: 1 });
  const pick1 = rookieSlotApy(st, 1);
  const pick32 = rookieSlotApy(st, 32);
  const pick33 = rookieSlotApy(st, 33);
  assert.ok(pick1 > pick32, `pick 1 ${pick1} must beat pick 32 ${pick32}`);
  assert.ok(pick32 > pick33, `R1 last ${pick32} sits above R2 first ${pick33}`);
  assert.ok(rookieSlotShare(1) > rookieSlotShare(32));
  assert.ok(pick1 >= LEAGUE_MINIMUM);
  assert.ok(pick32 >= LEAGUE_MINIMUM);

  const c1 = rookieContract(st, 1, new Rng(1), 1);
  const c32 = rookieContract(st, 1, new Rng(1), 32);
  const apy = (c: typeof c1) =>
    Math.round((c.baseSalary.reduce((a, b) => a + b, 0) + c.signingBonus) / c.years);
  assert.ok(apy(c1) > apy(c32), "signed pick-1 deal is richer than pick 32");
  assert.equal(c1.years, 4);
  assert.equal(c32.years, 4);
}

// (2) No UFA history → 224 regular slots. A net UFA loss grows the board.
{
  const fresh = newGame({ seed: 2 });
  const baseline = buildDraftPicks(fresh, fresh.season);
  assert.equal(baseline.length, 224, "year-0 / no-FA draft stays 7×32");
  assert.equal(baseline.filter((p) => p.compensatory).length, 0);

  const st = newGame({ seed: 3 });
  const from = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const to = st.teams.find((t) => t.id !== st.userTeamId && t.id !== from)!.id;
  plantUfa(st, from, to, 15_000_000, 16);
  const awards = computeCompensatoryAwards(st);
  assert.ok(awards.length >= 1, "a qualifying UFA loss produces an award");
  assert.equal(awards[0].teamId, from);
  assert.ok(awards[0].round >= 3 && awards[0].round <= 7);

  const picks = buildDraftPicks(st, st.season);
  assert.ok(picks.length > 224, `board grew to ${picks.length}`);
  assert.ok(picks.some((p) => p.compensatory), "live board carries comp slots");
  const comps = (st.pickOwners ?? []).filter((p) => p.season === st.season && p.compensatory);
  assert.ok(comps.length >= 1);
  assert.ok(comps[0].originalTeamId >= COMP_PICK_ORIGIN);
  assert.equal(comps[0].teamId, from);
}

// (3) Incoming UFA of equal-or-better tier cancels a loss. Cuts do not count.
{
  const st = newGame({ seed: 4 });
  const a = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const b = st.teams.find((t) => t.id !== st.userTeamId && t.id !== a)!.id;
  const lost = plantUfa(st, a, b, 15_000_000, 16);
  plantUfa(st, b, a, 15_000_000, 16, new Set([lost.id]));
  assert.equal(computeCompensatoryAwards(st).length, 0, "matched UFAs cancel");

  const cut = newGame({ seed: 5 });
  const from = cut.teams.find((t) => t.id !== cut.userTeamId)!.id;
  const to = cut.teams.find((t) => t.id !== cut.userTeamId && t.id !== from)!.id;
  const p = plantUfa(cut, from, to, 15_000_000, 16);
  p.waivedSeason = cut.season;
  cut.log.push({
    season: cut.season, week: 0, kind: "transaction",
    text: `${cut.teams[from].abbr} waived ${p.firstName} ${p.lastName} (${p.pos})`,
    cut: true,
    playerId: p.id,
  });
  assert.equal(qualifyingUfaMoves(cut).length, 0, "a cut is not a UFA loss");
  assert.equal(computeCompensatoryAwards(cut).length, 0);
}

// (4) Award is deterministic and idempotent. Old save without comps still loads.
{
  const st = newGame({ seed: 6 });
  const from = 1;
  const to = 2;
  plantUfa(st, from, to, 12_000_000, 16);
  const first = computeCompensatoryAwards(st);
  const second = computeCompensatoryAwards(st);
  assert.deepEqual(first, second);

  awardCompensatoryPicks(st, st.season);
  const n = (st.pickOwners ?? []).filter((p) => p.compensatory).length;
  awardCompensatoryPicks(st, st.season);
  assert.equal((st.pickOwners ?? []).filter((p) => p.compensatory).length, n);

  const raw = JSON.parse(JSON.stringify(newGame({ seed: 7 }))) as ReturnType<typeof newGame>;
  raw.pickOwners = undefined;
  const picks = buildDraftPicks(raw, raw.season);
  const owners: PickOwnership[] = raw.pickOwners ?? [];
  assert.equal(picks.length, 224);
  assert.ok(owners.length >= 224);
  assert.equal(owners.filter((p) => p.compensatory).length, 0);
}

// (5) enterDraft from a fresh league (no FA) still opens, 224 slots.
{
  const st = newGame({ seed: 8 });
  st.phase = "offseason-draft";
  enterDraft(st);
  assert.ok(st.draft);
  assert.equal(st.draft.picks.length, 224);
  initDraft(st, new Rng(st.rngState));
  assert.equal(st.draft.picks.length, 224);
}

// A playoff replacement's expiring club is recorded outside REG production.
for (const regularClub of [null, 0, 1]) {
  const st = newGame({ seed: 25 });
  const p = plantUfa(st, 1, 2, 15_000_000, 17);
  p.stats = regularClub === null ? [] : [{ ...blankSeasonLine(st.season, regularClub), games: 17 }];
  p.postseasonUsage = [{ season: st.season - 1, teamId: 3, snaps: 60 }];
  const regularBefore = structuredClone(p.stats);
  const game: Game = {
    id: 999, season: st.season, week: 22, homeId: 1, awayId: 3,
    played: true, homeScore: 21, awayScore: 0, playoffRound: "SB",
    boxScore: {
      home: blankTeamGameStats(), away: blankTeamGameStats(),
      quarters: { home: [], away: [] }, scoringPlays: [],
      players: [{ ...blankPlayerGameStat(p.id, 1, true), snaps: 60 }],
    },
  };
  applyGameStats(st, game);
  const moves = qualifyingUfaMoves(st).filter((m) => m.playerId === p.id);
  assert.equal(moves.length, 1, "REG and postseason service cannot duplicate a UFA departure");
  assert.equal(moves[0].fromTeamId, 1, "the postseason club owns the expiring contract");
  assert.equal(moves[0].toTeamId, 2);
  assert.equal(moves[0].tier, regularClub === null ? 4 : 3,
    "the existing playing-time tier still uses regular-season games");
  const awards = computeCompensatoryAwards(st);
  assert.equal(awards.length, 1);
  assert.equal(awards[0].teamId, 1, "compensation belongs to the playoff club");
  const picks = buildDraftPicks(st, st.season);
  assert.equal(picks.length, 225);
  assert.equal(picks.find((pick) => pick.compensatory)?.teamId, 1);
  assert.deepEqual(p.stats, regularBefore, "attribution cannot invent or rewrite REG production");

  p.teamId = 1;
  assert.equal(qualifyingUfaMoves(st).length, 0, "re-signing with the playoff club is not a UFA departure");
  p.teamId = 2;
  p.waivedSeason = st.season;
  assert.equal(qualifyingUfaMoves(st).length, 0, "postseason membership does not bypass the existing cut exclusion");
}

console.log("ok    draftRules — slot scale, compensatory picks, and postseason club attribution");

// A delegated user pick does not take a second punter; drafting him by hand still works.
for (const manual of [false, true]) {
  const st = newGame({ seed: 161026 });
  st.phase = "offseason-draft";
  st.draft = initDraft(st, new Rng(st.rngState));
  st.draft.picks[0].teamId = st.userTeamId;
  assert.ok(st.players.some((p) => p.teamId === st.userTeamId && p.pos === "P" && !p.status), "user already has a punter");
  const prospects = st.players.filter((p) => p.prospect && p.draftClassSeason === st.season);
  const punter = prospects[0];
  const receiver = prospects[1];
  for (const p of prospects.slice(2)) p.retired = true;
  punter.pos = "P";
  receiver.pos = "WR";
  if (manual) assert.equal(makePick(st, punter.id, new Rng(st.rngState)), true);
  else cpuPick(st, new Rng(st.rngState));
  assert.equal((manual ? punter : receiver).teamId, st.userTeamId);
  assert.equal((manual ? receiver : punter).teamId, null);
}
console.log("ok    draftRules — delegated user pick skips a spare specialist");

{
  const st = newGame({ seed: 916 });
  st.economyVersion = 2;
  const guards = st.players.filter(p => p.teamId === 0 && p.pos === "OG");
  assert.ok(guards.length >= 3);
  for (const [i,p] of guards.entries()) {
    p.age = 25;
    p.ovr = i < 2 ? 78 : 60;
    p.contract!.yearsRemaining = i === 1 ? 1 : 3;
  }
  const need = () => draftContinuity(st, 0).get("OG")!;
  assert.ok(need() > 0);
  guards[2].ovr = 69;
  assert.ok(need() < 0);
  guards[2].age = 31;
  assert.ok(need() > 0);
  assert.equal(draftContinuity(st, 0).has("QB"), false);
}
console.log("ok    two starting guards, expiring job and signed successor");

{
  const st = newGame({ seed: 42 });
  st.draft = initDraft(st, new Rng(st.rngState));
  assert.equal(draftContinuity(st, 5).size, 0);
  st.economyVersion = 2;
  assert.equal(draftContinuity(st, 5).size, 0);
  st.draft = initDraft(st, new Rng(st.rngState));
  assert.ok(draftContinuity(st, 5).size > 0);
}
console.log("ok    an economy upgrade cannot change the board mid-draft");

for (const economyVersion of [1, 2] as const) {
  const opening = newGame({seed: 394, economyVersion});
  const late = {...opening, season: opening.season + 29, history: Array(29).fill({})};
  const scale = economyVersion === 2 ? salaryCap(29, 0) / salaryCap(0, 0) : 1;
  const minimum = Math.round(LEAGUE_MINIMUM * scale);
  const rng = new Rng(394);
  for (let pick = 1; pick <= 256; pick++) {
    const round = Math.min(7, Math.ceil(pick / 32));
    const first = rookieContract(opening, round, rng, pick);
    const deal = rookieContract(late, round, rng, pick);
    assert.equal(deal.apy, Math.round(first.apy! * scale));
    assert.equal(deal.apy, rookieSlotApy(late, pick, round));
    assert.equal(deal.guaranteedYears, first.guaranteedYears);
    assert.ok(deal.baseSalary.every(v => v >= minimum));
    assert.ok(Math.abs(deal.signingBonus - first.signingBonus * scale) <= 4);
    assert.equal(deal.baseSalary.reduce((a,b) => a+b, deal.signingBonus), 4 * deal.apy!);
  }
  const udfa = udfaContract(late, rng);
  assert.deepEqual(udfa.baseSalary, [minimum, minimum, minimum]);
  assert.equal(udfa.signingBonus, 0);
}
console.log("ok    year 30 rookie quotes, guarantees and cash follow the economy version");

// The user can spend only the picks they saw. Invalid reviews are read-only.
{
  const state = newGame({ seed: 42, userTeamId: 12, economyVersion: 2 });
  enterDraft(state);
  const draft = state.draft!;
  const rng = new Rng(state.rngState);
  const future = state.players.find(p => p.prospect && p.draftClassSeason! > state.season)!;
  const pool = availableProspects(state, state.season);
  assert.ok(future);
  assert.equal(makePick(state, future.id, rng), false);
  const active = state.players.filter(p => !p.retired && !p.prospect && p.teamId !== null && !p.status);
  const full = structuredClone(state);
  const own = active.filter(p => p.teamId === state.userTeamId).length;
  for (const p of active.filter(p => p.teamId !== state.userTeamId).slice(0, 90 - own)) {
    full.players.find(q => q.id === p.id)!.teamId = state.userTeamId;
  }
  assert.equal(makePick(full, pool[0].id, rng), false);
  assert.equal(stepFullDraft(full, rng), false);
  assert.deepEqual(full.draft, draft);

  assert.ok(makePick(state, pool[0].id, rng));
  const review = moveUpReview(state);
  assert.ok(review?.assets?.length);
  const before = JSON.stringify(state);
  for (const change of [{ save: "stale" }, { seller: -1 }, { pick: -1 }, { assets: [] }]) {
    assert.equal(acceptMoveUp(state, { ...review, ...change }), null);
  }
  assert.equal(JSON.stringify(state), before);
  assert.deepEqual(acceptMoveUp(state, review), review.assets);
  assert.equal(acceptMoveUp(state, review), null);
  assert.equal(draft.picks[draft.onClock].teamId, state.userTeamId);
  assert.equal(signUdfa(state, state.userTeamId, pool[1].id, rng), false);
  draft.complete = true;
  assert.equal(signUdfa(state, state.userTeamId, future.id, rng), false);
  draft.udfaDone = true;
  assert.equal(signUdfa(state, state.userTeamId, pool[1].id, rng), false);
  for (const slot of [1, 32, 33, 48, 49, 64]) {
    const deal = rookieContract(state, slot <= 32 ? 1 : 2, rng, slot);
    assert.equal(deal.guaranteedYears === 4, slot <= 48);
    if (slot === 1) assert.ok(Math.abs(deal.signingBonus / (4 * deal.apy!) - .66) < .001);
  }
}

// No convertible salaries. A CPU team must still fund the class before
// picking, without touching the user's roster or reserving the bill twice.
{
  const s = newGame({ seed: 42, userTeamId: 12, economyVersion: 2 });
  s.phase = "offseason-draft";
  s.draft = initDraft(s, new Rng(42));
  const [club, bill] = [...rookieBillsByTeam(s)].find(([id, cost]) => id !== s.userTeamId && cost > 2_000_000)!;
  for (const p of s.players.filter(p => p.teamId === club && p.contract)) {
    p.contract = makeContract(new Rng(42), 3_000_000, 1, s.season, 0);
  }
  // No position above the regular-season minimum. Only the reserve
  // center can leave without sacrificing a starter or a quarterback.
  const centers = s.players.filter(p => p.teamId === club && p.pos === "C" && p.contract).slice(0, 2);
  assert.equal(centers.length, 2);
  centers[0].ovr = 80;
  centers[1].ovr = 55;
  centers[1].yearsPro = 5;
  centers[1].draftClassSeason = s.season - 5;
  const qbs = s.players.filter(p => p.teamId === club && p.pos === "QB" && p.contract).slice(0, 2);
  s.players = s.players.filter(p => p.teamId !== club || centers.includes(p) || qbs.includes(p));
  const user = teamCap(s, s.userTeamId);
  s.teams[club].deadCap = (s.teams[club].deadCap ?? 0) + teamCap(s, club).space - bill + 1_000_000;
  assert.equal(teamCap(s, club).space, bill - 1_000_000);
  fundDraftClasses(s);
  const funded = teamCap(s, club);
  assert.ok(funded.space >= bill);
  assert.equal(centers[0].teamId, club);
  assert.notEqual(centers[1].teamId, club);
  assert.ok(qbs.every(q => q.teamId === club));
  fundDraftClasses(s);
  assert.deepEqual(teamCap(s, club), funded);
  assert.deepEqual(teamCap(s, s.userTeamId), user);
}

// A second QB in one class is still a legal manual selection.
for (const manual of [false,true]) {
  const st = newGame({seed:161026});
  st.phase = "offseason-draft";
  st.draft = initDraft(st,new Rng(st.rngState));
  const rng = new Rng(st.rngState);
  for (const row of st.draft.picks.slice(0,2)) row.teamId = st.userTeamId;
  for (const p of st.players) if (p.teamId === st.userTeamId && p.pos === "QB") p.pos = "WR";
  const [first,second,wr,...rest] = st.players.filter(p => p.prospect && p.draftClassSeason === st.season);
  first.pos = second.pos = "QB";
  wr.pos = "WR";
  for (const p of rest) p.retired = true;
  assert.ok(makePick(st,first.id,rng));
  if (manual) assert.ok(makePick(st,second.id,rng));
  else cpuPick(st,rng);
  assert.equal((manual ? second : wr).teamId,st.userTeamId);
}

// A full room with no capable starter can still draft a clear upgrade.
for (const strong of [false,true]) {
  const st = newGame({seed:161026});
  st.phase = "offseason-draft";
  st.draft = initDraft(st,new Rng(st.rngState));
  st.draft.picks[0].teamId = st.userTeamId;
  const room = st.players.filter(p=>p.teamId===st.userTeamId && p.pos==="QB" && !p.status);
  assert.ok(room.length>=3);
  room.forEach(p=>{p.ovr=strong ? 99 : 45;});
  const [qb,wr,...rest] = st.players.filter(p=>p.prospect && p.draftClassSeason===st.season);
  for (const p of rest) p.retired=true;
  qb.pos="QB"; qb.ovr=90; qb.pot=95;
  wr.pos="WR"; wr.ovr=40; wr.pot=45;
  cpuPick(st,new Rng(7));
  assert.equal((strong ? wr : qb).teamId,st.userTeamId);
}
