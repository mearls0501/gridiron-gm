/**
 * Regression: IR and practice squad as a status flag on state.players.
 *
 * Injured men occupied the 53 until cut. Cutdown leftovers went to FA only.
 * IR frees a slot; PS holds 16 after the 90→53 cut. Missing status = active.
 *
 * Run: npx tsx lib/core/rosterStatus.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import {
  returnHealthyReserves, enterDraft, enterCampAfterDraft, finalizeOffseason, simEntireDraft,
} from "./offseason";
import { playPreseasonWeek } from "./preseason";
import { askingPrice, fillCampRosters, fillRoster, freeActiveSlot, QB_53_MAX, reconcileRoster, signPlayer } from "./offseason/contracts";
import { fillCpuIrReplacements } from "./irFill";
import { startRegularSeason, simulateWeek } from "./season/engine";
import { resolveWaivers, settleWaivers } from "./waivers";
import { makeContract } from "./generate";
import { Rng } from "./rng";
import { isActiveRoster, isOnWaivers, positionCount, practiceSquadCount, rosterCount, rosterIssues } from "./select";
import {
  CAMP_ROSTER_LIMIT, IR_MIN_GAMES, IR_RETURN_DESIGNATIONS, LEAGUE_MINIMUM,
  PRACTICE_SQUAD_LIMIT, PS_ELEVATIONS_PER_PLAYER, POSITIONS, ROSTER_LIMIT, STARTERS,
} from "./types";
import { rosterCapView } from "../view/rosterCap";
import { injuredStarterDetail } from "./season/briefing";
import {
  activateFromIr, autoActivateFromIr, autoDesignateIr, canDesignateIr, designateIr, irActivationBlock,
  elevateFromPs, foldPracticeSquad, placeOnPs, resetSeasonRosterFlags, tickIrGames,
} from "./rosterStatus";

function clubPlayers(st: ReturnType<typeof newGame>, teamId: number) {
  return st.players.filter((p) => p.teamId === teamId && !p.retired && !p.prospect);
}

function cheapestFa(st: ReturnType<typeof newGame>) {
  return st.players
    .filter((p) => p.teamId === null && !p.retired && !p.prospect)
    .sort((a, b) => a.ovr - b.ovr)[0];
}

function starterIds(st: ReturnType<typeof newGame>, teamId: number): number[] {
  const chart = st.teams[teamId].depthChart;
  const ids: number[] = [];
  for (const pos of POSITIONS) {
    ids.push(...(chart[pos] ?? []).slice(0, STARTERS[pos]));
  }
  return ids;
}

// Missing status is active. JSON round-trip keeps the optional field.
{
  const st = newGame({ seed: 1 });
  const p = clubPlayers(st, st.userTeamId)[0];
  assert.equal(p.status, undefined);
  assert.equal(isActiveRoster(p), true);
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);

  p.status = "ir";
  p.irGames = 2;
  const raw = JSON.parse(JSON.stringify(st)) as typeof st;
  const back = raw.players.find((x) => x.id === p.id)!;
  assert.equal(back.status, "ir");
  assert.equal(back.irGames, 2);
  const fresh = raw.players.find((x) => x.status === undefined || x.status === null);
  assert.ok(fresh, "old-save players without status survive stringify");
  assert.equal(isActiveRoster(fresh), true);
}

// Injured-on-53 still counts until designated. IR frees a slot; sign works.
{
  const st = newGame({ seed: 2 });
  const p = clubPlayers(st, st.userTeamId).sort((a, b) => a.ovr - b.ovr)[0];
  p.injuryWeeks = 8;
  p.injuryDesc = "Torn ACL";
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT, "injured still occupies the 53");
  assert.equal(canDesignateIr(p), true);
  assert.equal(rosterIssues(st, st.userTeamId).filter((i) => i.kind === "underLimit").length, 0);

  const named = designateIr(st, p.id);
  assert.equal(named.ok, true, named.reason ?? "designate");
  assert.equal(p.status, "ir");
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT - 1);
  assert.ok(rosterIssues(st, st.userTeamId).some((i) => i.kind === "underLimit"));

  const tooSoon = designateIr(st, p.id);
  assert.equal(tooSoon.ok, false);

  const fa = cheapestFa(st);
  assert.ok(fa);
  const rng = new Rng(st.rngState);
  const signed = signPlayer(st, fa.id, st.userTeamId, 1, askingPrice(st, fa), rng);
  assert.equal(signed.ok, true, signed.reason ?? "IR must free a slot so a replacement can sign");
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);
  st.rngState = rng.state;
}

// Short injuries cannot go on IR.
{
  const st = newGame({ seed: 3 });
  const p = clubPlayers(st, st.userTeamId)[0];
  p.injuryWeeks = 2;
  assert.equal(canDesignateIr(p), false);
  assert.equal(designateIr(st, p.id).ok, false);
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);
}

// PS does not count against 53. Elevate burns one of 3.
{
  const st = newGame({ seed: 4 });
  const p = clubPlayers(st, st.userTeamId).sort((a, b) => a.ovr - b.ovr)[0];
  const parked = placeOnPs(st, p.id);
  assert.equal(parked.ok, true, parked.reason ?? "place");
  assert.equal(p.status, "ps");
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT - 1);
  assert.equal(practiceSquadCount(st, st.userTeamId), 1);

  for (let n = 1; n <= PS_ELEVATIONS_PER_PLAYER; n++) {
    const up = elevateFromPs(st, p.id);
    assert.equal(up.ok, true, up.reason ?? "elevate");
    assert.equal(isActiveRoster(p), true);
    assert.equal(p.psElevations, n);
    assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);
    const back = placeOnPs(st, p.id);
    assert.equal(back.ok, true, back.reason ?? "re-place");
  }
  const burned = elevateFromPs(st, p.id);
  assert.equal(burned.ok, false);
  assert.match(burned.reason ?? "", /3/);
}

// Return-from-IR respects min 4 games and the 8-designation cap.
{
  const st = newGame({ seed: 5 });
  const p = clubPlayers(st, st.userTeamId).sort((a, b) => a.ovr - b.ovr)[0];
  p.injuryWeeks = 10;
  assert.equal(designateIr(st, p.id).ok, true);

  p.injuryWeeks = 0;
  p.injuryDesc = null;
  const stillShort = activateFromIr(st, p.id);
  assert.equal(stillShort.ok, false);
  assert.match(stillShort.reason ?? "", /4/);

  p.irGames = IR_MIN_GAMES - 1;
  assert.equal(activateFromIr(st, p.id).ok, false);

  p.irGames = IR_MIN_GAMES;
  const back = activateFromIr(st, p.id);
  assert.equal(back.ok, true, back.reason ?? "activate");
  assert.equal(isActiveRoster(p), true);
  assert.equal(st.teams[st.userTeamId].irReturnsUsed, 1);

  st.teams[st.userTeamId].irReturnsUsed = IR_RETURN_DESIGNATIONS;
  const q = clubPlayers(st, st.userTeamId).find((x) => x.id !== p.id)!;
  q.injuryWeeks = 12;
  assert.equal(designateIr(st, q.id).ok, true, "designations gate returns, not the IR place");
  q.injuryWeeks = 0;
  q.irGames = IR_MIN_GAMES;
  const capped = activateFromIr(st, q.id);
  assert.equal(capped.ok, false);
  assert.match(capped.reason ?? "", /designation/);
}

// tickIrGames only credits clubs that played.
{
  const st = newGame({ seed: 6 });
  const p = clubPlayers(st, st.userTeamId)[0];
  p.injuryWeeks = 8;
  designateIr(st, p.id);
  tickIrGames(st, [st.userTeamId]);
  assert.equal(p.irGames, 1);
  tickIrGames(st, [st.userTeamId + 1]);
  assert.equal(p.irGames, 1);
}

// CPU auto-IRs its own long injuries when designations remain; never the user.
{
  const st = newGame({ seed: 7 });
  st.phase = "regular";
  const user = clubPlayers(st, st.userTeamId)[0];
  user.injuryWeeks = 10;
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const cpu = clubPlayers(st, cpuId).sort((a, b) => a.ovr - b.ovr)[0];
  cpu.injuryWeeks = 10;
  autoDesignateIr(st);
  assert.equal(user.status, undefined);
  assert.equal(cpu.status, "ir");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT - 1);

  const rng = new Rng(st.rngState);
  fillRoster(st, cpuId, rng);
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  cpu.injuryWeeks = 0;
  cpu.injuryDesc = null;
  cpu.irGames = IR_MIN_GAMES;
  autoActivateFromIr(st, (id) => freeActiveSlot(st, id));
  assert.equal(isActiveRoster(cpu), true);
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  assert.equal(user.status, undefined);
  st.rngState = rng.state;
}

// Return designations gate activate, not the IR place. CPU still IRs after 8.
{
  const st = newGame({ seed: 12 });
  st.phase = "regular";
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  st.teams[cpuId].irReturnsUsed = IR_RETURN_DESIGNATIONS;
  const cpu = clubPlayers(st, cpuId).sort((a, b) => a.ovr - b.ovr)[0];
  cpu.injuryWeeks = 10;
  autoDesignateIr(st);
  assert.equal(cpu.status, "ir");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT - 1);
  cpu.injuryWeeks = 0;
  cpu.irGames = IR_MIN_GAMES;
  autoActivateFromIr(st, () => true);
  assert.equal(cpu.status, "ir", "8th return used: place still works, activate does not");
}

// Cutdown extras hit waivers first; unclaimed stash to PS (up to 16).
// A CPU club: the user's released extras are never stashed (playtest 3 m2,
// below).
for (const who of ["cpu", "user"] as const) {
  const st = newGame({ seed: 11 });
  st.phase = "offseason-final";
  const club = who === "user" ? st.userTeamId : st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const fas = st.players.filter((p) => p.teamId === null && !p.retired && !p.prospect);
  const rng = new Rng(st.rngState);
  const n0 = rosterCount(st, club);
  const ps0 = practiceSquadCount(st, club);
  for (let i = 0; i < 7; i++) {
    fas[i].teamId = club;
    fas[i].pos = "WR";
    fas[i].ovr = 20;
    fas[i].pot = 20;
    fas[i].age = 29;
    fas[i].draftedRound = null;
    // Young enough for the squad's standard tier (2 or fewer accrued
    // seasons); seven veterans would overrun the 6 veteran slots.
    fas[i].yearsPro = 1;
    fas[i].stats = [];
    fas[i].contract = makeContract(rng, LEAGUE_MINIMUM, 1, st.season, 0);
  }
  assert.equal(rosterCount(st, club), n0 + 7);
  reconcileRoster(st, club, rng, ROSTER_LIMIT, true);
  assert.equal(rosterCount(st, club), ROSTER_LIMIT);
  assert.equal(practiceSquadCount(st, club), ps0, "cutdown extras wait on waivers");
  const waived = (st.waivers ?? []).filter((w) => w.originalTeamId === club).map((w) => w.playerId);
  assert.equal(waived.length, n0 + 7 - ROSTER_LIMIT);
  for (const id of waived) assert.equal(isOnWaivers(st, id), true);
  resolveWaivers(st);
  if (who === "cpu") {
    assert.equal(practiceSquadCount(st, club), ps0 + waived.length);
  } else {
    assert.equal(practiceSquadCount(st, club), ps0, "the user's released extras are not stashed on his PS");
    for (const id of waived) {
      const p = st.players.find((x) => x.id === id)!;
      assert.notEqual(p.teamId, club, "a released extra is claimed elsewhere or a free agent");
    }
  }
  st.rngState = rng.state;
}

// Cutdown keeps at most 3 active QBs. A 53 that is already full does not
// trim, so the surplus sort never reaches a fourth quarterback. Camp fill
// and an in-season reconcile do not use the cutdown flag.
{
  assert.equal(QB_53_MAX, 3);
  const st = newGame({ seed: 21 });
  st.phase = "offseason-final";
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const active = () => st.players.filter(
    (p) => p.teamId === cpuId && !p.retired && !p.prospect && isActiveRoster(p),
  );
  assert.equal(positionCount(st, cpuId, "QB"), 3);
  const donor = active().filter((p) => p.pos !== "QB").sort((a, b) => b.ovr - a.ovr)[0];
  donor.pos = "QB";
  donor.ovr = 90;
  assert.equal(positionCount(st, cpuId, "QB"), 4);
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);

  const camp = newGame({ seed: 21 });
  camp.phase = "offseason-final";
  const campDonor = camp.players.filter(
    (p) => p.teamId === cpuId && !p.retired && !p.prospect && isActiveRoster(p) && p.pos !== "QB",
  ).sort((a, b) => b.ovr - a.ovr)[0];
  campDonor.pos = "QB";
  campDonor.ovr = 90;
  const campRng = new Rng(camp.rngState);
  // The fill, not `reconcileRoster`: camp fill signs past the cap, and the
  // cap release that follows now takes minimum deals first, quarterbacks
  // among them. The cutdown flag lives in the fill.
  fillRoster(camp, cpuId, campRng);
  assert.ok(positionCount(camp, cpuId, "QB") >= 4, "camp fill is not the 53 cutdown");

  const season = newGame({ seed: 21 });
  season.phase = "regular";
  const seasonDonor = season.players.filter(
    (p) => p.teamId === cpuId && !p.retired && !p.prospect && isActiveRoster(p) && p.pos !== "QB",
  ).sort((a, b) => b.ovr - a.ovr)[0];
  seasonDonor.pos = "QB";
  seasonDonor.ovr = 90;
  const seasonRng = new Rng(season.rngState);
  reconcileRoster(season, cpuId, seasonRng);
  assert.equal(positionCount(season, cpuId, "QB"), 4, "in-season auto-fix is not the cutdown");
  assert.equal(rosterCount(season, cpuId), ROSTER_LIMIT);

  const rng = new Rng(st.rngState);
  reconcileRoster(st, cpuId, rng, ROSTER_LIMIT, true);
  assert.ok(positionCount(st, cpuId, "QB") <= QB_53_MAX, "fourth QB stayed on the 53");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  settleWaivers(st);
  assert.ok(positionCount(st, cpuId, "QB") <= QB_53_MAX, "waiver settlement put a fourth QB back");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  for (const t of st.teams) {
    if (t.id === cpuId) continue;
    assert.ok(positionCount(st, t.id, "QB") <= QB_53_MAX, `${t.abbr} claimed a fourth QB`);
  }
}

// The 3-QB cutdown is CPU-only. A user club that reaches cutdown with 4
// keeps all 4. A CPU club on the same call is still capped at 3.
{
  const st = newGame({ seed: 22 });
  st.phase = "offseason-final";
  const userId = st.userTeamId;
  const cpuId = st.teams.find((t) => t.id !== userId)!.id;

  function forceFour(teamId: number) {
    while (positionCount(st, teamId, "QB") < 4) {
      const donor = st.players.filter(
        (p) => p.teamId === teamId && !p.retired && !p.prospect && isActiveRoster(p) && p.pos !== "QB",
      ).sort((a, b) => b.ovr - a.ovr || a.id - b.id)[0];
      assert.ok(donor, `no donor to make a fourth QB for ${teamId}`);
      donor.pos = "QB";
      donor.ovr = 90;
    }
    assert.equal(positionCount(st, teamId, "QB"), 4);
    assert.equal(rosterCount(st, teamId), ROSTER_LIMIT);
  }
  forceFour(userId);
  forceFour(cpuId);

  const rng = new Rng(st.rngState);
  reconcileRoster(st, userId, rng, ROSTER_LIMIT, true);
  reconcileRoster(st, cpuId, rng, ROSTER_LIMIT, true);
  assert.equal(positionCount(st, userId, "QB"), 4, "user cutdown keeps the fourth QB");
  assert.equal(rosterCount(st, userId), ROSTER_LIMIT);
  assert.ok(positionCount(st, cpuId, "QB") <= QB_53_MAX, "CPU cutdown still caps at 3");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  st.rngState = rng.state;
}

// finalizeOffseason still locks every club's ACTIVE count at 53.
{
  const st = newGame({ seed: 1 });
  enterDraft(st);
  simEntireDraft(st);
  const userBefore = rosterCount(st, st.userTeamId);
  const rng = new Rng(st.rngState);
  enterCampAfterDraft(st, rng);
  st.rngState = rng.state;

  // Camp fill is CPU-only (playtest 2026-12-06 M1): the user's camp is theirs.
  const userN = rosterCount(st, st.userTeamId);
  assert.equal(userN, userBefore, "camp fill does not sign for the user");
  for (const t of st.teams) {
    if (t.id === st.userTeamId) continue;
    const n = rosterCount(st, t.id);
    assert.ok(n > 60, `${t.abbr} camp roster ${n} should sit well above 53 toward 90`);
    assert.ok(n <= CAMP_ROSTER_LIMIT);
  }
  assert.equal(rosterIssues(st, st.userTeamId).filter((i) => i.kind === "overLimit").length, 0);

  finalizeOffseason(st);
  for (const t of st.teams) {
    assert.equal(rosterCount(st, t.id), ROSTER_LIMIT, `${t.abbr} active after cutdown`);
    assert.ok(practiceSquadCount(st, t.id) <= PRACTICE_SQUAD_LIMIT, `${t.abbr} PS over 16`);
    if (t.id === st.userTeamId) continue;
    assert.ok(positionCount(st, t.id, "QB") <= QB_53_MAX, `${t.abbr} kept a fourth QB on the 53`);
  }
  assert.equal(st.phase, "preseason");
  const after = rosterCapView(st, st.userTeamId);
  assert.equal(after.label, "53/53");
  assert.equal(after.cutdown, false);
}

// Camp 90 still works: fill/reconcile do not dump to 53, PS stash is cutdown-only.
{
  const st = newGame({ seed: 8 });
  st.phase = "offseason-final";
  const fas = st.players.filter((p) => p.teamId === null && !p.retired && !p.prospect);
  const rng = new Rng(st.rngState);
  for (let i = 0; i < 7; i++) {
    fas[i].teamId = st.userTeamId;
    fas[i].contract = makeContract(rng, LEAGUE_MINIMUM, 1, st.season, 0);
  }
  fillRoster(st, st.userTeamId, rng);
  const afterFill = rosterCount(st, st.userTeamId);
  assert.ok(afterFill >= 60, `camp fill trimmed to ${afterFill}`);
  assert.ok(afterFill <= CAMP_ROSTER_LIMIT);
  reconcileRoster(st, st.userTeamId, rng);
  const afterRec = rosterCount(st, st.userTeamId);
  assert.ok(afterRec >= 60, `camp reconcile dumped to ${afterRec}`);
  assert.ok(afterRec <= CAMP_ROSTER_LIMIT);
  assert.equal(practiceSquadCount(st, st.userTeamId), 0, "camp reconcile does not stash to PS");
  st.rngState = rng.state;
}

// fold + reset: last year's PS re-enter the 53 pool; elevation / return counters clear.
{
  const st = newGame({ seed: 9 });
  const p = clubPlayers(st, st.userTeamId)[0];
  placeOnPs(st, p.id);
  p.psElevations = 2;
  st.teams[st.userTeamId].irReturnsUsed = 3;
  foldPracticeSquad(st, st.userTeamId);
  assert.equal(isActiveRoster(p), true);
  resetSeasonRosterFlags(st);
  assert.equal(p.psElevations, undefined);
  assert.equal(st.teams[st.userTeamId].irReturnsUsed, undefined);
}

// CPU IR replacement: fill the open 53; do not sit a healthy starter; skip the user.
{
  const st = newGame({ seed: 21 });
  st.phase = "regular";
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const user = clubPlayers(st, st.userTeamId).sort((a, b) => a.ovr - b.ovr)[0];
  user.injuryWeeks = 10;
  const cpu = clubPlayers(st, cpuId).sort((a, b) => a.ovr - b.ovr)[0];
  cpu.injuryWeeks = 10;
  const healthy = starterIds(st, cpuId).filter((id) => id !== cpu.id);
  autoDesignateIr(st);
  assert.equal(user.status, undefined);
  assert.equal(cpu.status, "ir");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT - 1);
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);

  const parent = new Rng(st.rngState);
  const controlParent = new Rng(st.rngState);
  void new Rng(controlParent.int(1, 0x7ffffffe));
  const fillChild = new Rng(parent.int(1, 0x7ffffffe));
  fillCpuIrReplacements(st, fillChild);
  assert.equal(parent.state, controlParent.state, "fill lives on the child stream");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  assert.equal(cpu.status, "ir");
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT, "user was never designated");
  for (const id of healthy) {
    const p = st.players.find((x) => x.id === id)!;
    assert.equal(p.teamId, cpuId, `${p.lastName} left the club`);
    assert.equal(isActiveRoster(p), true, `${p.lastName} was sat/waived to make IR room`);
    assert.equal(isOnWaivers(st, id), false);
  }

  designateIr(st, user.id);
  const afterUser = rosterCount(st, st.userTeamId);
  const rng2 = new Rng(st.rngState);
  fillCpuIrReplacements(st, rng2);
  assert.equal(rosterCount(st, st.userTeamId), afterUser, "user still signs their own replacement");
  assert.equal(user.status, "ir");
}

// Elevate from that club's PS into the IR slot when one is sitting there.
{
  const st = newGame({ seed: 22 });
  st.phase = "regular";
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const parked = clubPlayers(st, cpuId).sort((a, b) => a.ovr - b.ovr)[0];
  assert.equal(placeOnPs(st, parked.id).ok, true);
  const injured = clubPlayers(st, cpuId).filter((p) => isActiveRoster(p)).sort((a, b) => a.ovr - b.ovr)[0];
  injured.injuryWeeks = 10;
  autoDesignateIr(st);
  assert.equal(injured.status, "ir");
  assert.equal(parked.status, "ps");
  const rng = new Rng(st.rngState);
  fillCpuIrReplacements(st, rng);
  assert.equal(isActiveRoster(parked), true, "PS body should take the open 53 slot");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  assert.ok((parked.psElevations ?? 0) >= 1);
}

// Activate-from-IR still frees a slot onto PS first if someone filled.
{
  const st = newGame({ seed: 23 });
  st.phase = "regular";
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const cpu = clubPlayers(st, cpuId).sort((a, b) => a.ovr - b.ovr)[0];
  cpu.injuryWeeks = 10;
  autoDesignateIr(st);
  const rng = new Rng(st.rngState);
  fillCpuIrReplacements(st, rng);
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  cpu.injuryWeeks = 0;
  cpu.injuryDesc = null;
  cpu.irGames = IR_MIN_GAMES;
  const psBefore = practiceSquadCount(st, cpuId);
  const wireBefore = (st.waivers ?? []).map((w) => w.playerId).sort((a, b) => a - b).join(",");
  autoActivateFromIr(st, (id) => freeActiveSlot(st, id));
  assert.equal(isActiveRoster(cpu), true);
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT);
  assert.equal(practiceSquadCount(st, cpuId), psBefore + 1, "return parks the extra on PS first");
  const wireAfter = (st.waivers ?? []).map((w) => w.playerId).sort((a, b) => a - b).join(",");
  assert.equal(wireAfter, wireBefore, "the extra body is parked, not waived");
}

// simulateWeek: CPU 4+ week injury ends at 53 (replacement + IR). User designate stays open.
{
  const st = newGame({ seed: 24 });
  startRegularSeason(st);
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const cpu = clubPlayers(st, cpuId).sort((a, b) => a.ovr - b.ovr)[0];
  cpu.injuryWeeks = 10;
  cpu.injuryDesc = "Torn ACL";
  const healthy = starterIds(st, cpuId).filter((id) => id !== cpu.id);
  const user = clubPlayers(st, st.userTeamId).sort((a, b) => a.ovr - b.ovr)[0];
  user.injuryWeeks = 10;
  user.injuryDesc = "Torn ACL";
  assert.equal(designateIr(st, user.id).ok, true);
  simulateWeek(st);
  assert.equal(cpu.status, "ir");
  assert.equal(cpu.irGames, 0, "postgame placement cannot count the game just played");
  assert.equal(user.irGames, 1, "pregame placement earns credit");
  assert.equal(rosterCount(st, cpuId), ROSTER_LIMIT, "CPU filled the IR slot");
  assert.equal(user.status, "ir");
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT - 1, "user slot stays open");
  for (const id of healthy) {
    const p = st.players.find((x) => x.id === id)!;
    if (p.status === "ir") continue;
    assert.equal(p.teamId, cpuId);
    assert.equal(isActiveRoster(p), true, `${p.lastName} sat after CPU IR fill`);
  }
}

console.log("irps: ok");

{
  const st = newGame({ seed: 3 });
  const starters = clubPlayers(st, st.userTeamId).slice(0, 2);
  starters[0].injuryWeeks = IR_MIN_GAMES - 1;
  starters[1].injuryWeeks = IR_MIN_GAMES;
  const short = injuredStarterDetail([starters[0]]);
  assert.match(short, /skipped automatically/);
  assert.doesNotMatch(short, /eat the snaps/);
  assert.doesNotMatch(short, /IR/);
  const long = injuredStarterDetail([starters[1]]);
  assert.match(long, /Review IR eligibility/);
  assert.match(long, new RegExp(`${IR_MIN_GAMES}`));
  console.log("ok    injured starter — IR when the absence is long enough");
}

// A healed stint from a prior league year returns in the offseason or the
// next preseason without the 4-game minimum or a new-season designation.
// A stint placed this preseason, and every in-season stint, keeps both rules.
{
  const st = newGame({ seed: 161026 });
  assert.equal(st.phase, "preseason");
  const p = clubPlayers(st, st.userTeamId)[0];
  p.status = "ir";
  p.injuryWeeks = 0;
  p.irGames = 0;
  p.irSeason = st.season - 1;
  st.teams[st.userTeamId].irReturnsUsed = IR_RETURN_DESIGNATIONS;
  assert.equal(irActivationBlock(st, p), null);
  assert.equal(activateFromIr(st, p.id).ok, true);
  assert.equal(st.teams[st.userTeamId].irReturnsUsed, IR_RETURN_DESIGNATIONS, "offseason return spends no designation");
  assert.equal(p.irSeason, undefined, "activation clears the stint year");

  p.status = "ir";
  p.irSeason = st.season - 1;
  p.injuryWeeks = 2;
  assert.match(irActivationBlock(st, p)!, /Still injured/);
  p.injuryWeeks = 0;
  const replacement = cheapestFa(st);
  replacement.teamId = st.userTeamId;
  assert.match(irActivationBlock(st, p)!, /No open 53-man roster slot/);
  assert.equal(activateFromIr(st, p.id).ok, false);
  replacement.teamId = null;

  st.phase = "regular";
  assert.match(irActivationBlock(st, p)!, new RegExp(`${IR_MIN_GAMES} games`));
  st.phase = "offseason-final";
  assert.equal(irActivationBlock(st, p), null);

  // Placed this preseason: in-season rules.
  st.phase = "preseason";
  p.irSeason = st.season;
  assert.match(irActivationBlock(st, p)!, new RegExp(`${IR_MIN_GAMES} games`));

  // Legacy save: no stint year on the player.
  const legacy = JSON.parse(JSON.stringify(st)) as typeof st;
  delete legacy.players.find((x) => x.id === p.id)!.irSeason;
  assert.equal(activateFromIr(legacy, p.id).ok, true);

  // designateIr stamps the year.
  const q = clubPlayers(st, st.userTeamId).find((x) => isActiveRoster(x) && x.id !== p.id)!;
  q.injuryWeeks = IR_MIN_GAMES + 2;
  assert.equal(designateIr(st, q.id).ok, true);
  assert.equal(q.irSeason, st.season);
  console.log("ok    IR — prior-year stint returns in the offseason without a designation");
}

{
  const state = newGame({ seed: 42 });
  const [healthy, injured] = state.players.filter(p => p.teamId === state.userTeamId && p.contract);
  healthy.status = injured.status = "ir";
  healthy.injuryWeeks = 0;
  injured.injuryWeeks = 4;
  state.phase = "offseason-tag";
  returnHealthyReserves(state);
  assert.equal(healthy.status, undefined);
  assert.equal(injured.status, "ir");
}

// With cover, preserve a four-week starter's eligibility through the bye.
// A depleted room still needs a replacement spot.
{
  const st = newGame({ seed: 205 });
  startRegularSeason(st);
  const team = st.teams.find(t => t.id !== st.userTeamId)!;
  const room = clubPlayers(st, team.id).filter(p => p.pos === "QB" && isActiveRoster(p))
    .sort((a, b) => b.ovr - a.ovr);
  assert.ok(room.length >= 2);
  const qb = room[0];
  qb.injuryWeeks = IR_MIN_GAMES;
  autoDesignateIr(st);
  assert.equal(isActiveRoster(qb), true);
  for (const backup of room.slice(1)) backup.injuryWeeks = 2;
  autoDesignateIr(st);
  assert.equal(qb.status, "ir");
  assert.equal(qb.irGames, 0);
}

// The last return goes to the better player even if a reserve clears first.
{
  const st = newGame({ seed: 206 });
  startRegularSeason(st);
  const team = st.teams.find(t => t.id !== st.userTeamId)!;
  const room = clubPlayers(st, team.id).filter(isActiveRoster).sort((a,b) => a.ovr - b.ovr);
  const low = room[0], high = room[room.length - 1];
  team.irReturnsUsed = IR_RETURN_DESIGNATIONS - 1;
  for (const p of [low, high]) {
    p.injuryWeeks = 6;
    assert.ok(designateIr(st, p.id).ok);
    p.irGames = 5;
  }
  low.injuryWeeks = 0;
  high.injuryWeeks = 1;
  autoActivateFromIr(st, () => assert.fail("there is an open spot"));
  assert.equal(low.status, "ir");
  assert.equal(team.irReturnsUsed, IR_RETURN_DESIGNATIONS - 1);
  high.injuryWeeks = 0;
  autoActivateFromIr(st, () => assert.fail("there is an open spot"));
  assert.equal(isActiveRoster(high), true);
  assert.equal(low.status, "ir");
  assert.equal(team.irReturnsUsed, IR_RETURN_DESIGNATIONS);
}

// A covered reserve can free a slot under pressure, unless a bye would
// extend the absence or the club has just one uncommitted return.
for (const situation of ["four games", "bye", "last return", "no pressure"]) {
  const st = newGame({ seed: 205 });
  startRegularSeason(st);
  const team = st.teams.find(t => t.id !== st.userTeamId)!;
  const room = clubPlayers(st, team.id).filter(isActiveRoster);
  const qbs = room.filter(p => p.pos === "QB").sort((a,b) => b.ovr - a.ovr);
  const reserve = qbs[1];
  reserve.ovr = qbs[0].ovr - 1;
  reserve.injuryWeeks = IR_MIN_GAMES;
  if (situation !== "no pressure") {
    for (const p of room.filter(p => p.pos !== "QB").slice(0, 2)) p.injuryWeeks = 1;
  }
  if (situation === "last return") team.irReturnsUsed = IR_RETURN_DESIGNATIONS - 1;
  const games = st.games.filter(g => g.homeId === team.id || g.awayId === team.id);
  st.week = situation === "bye" ? Array.from({length: 18}, (_, i) => i + 1)
    .find(w => !games.some(g => g.week === w))! - 1 : 1;
  for (const g of games) if (g.week <= st.week) g.played = true;
  autoDesignateIr(st);
  assert.equal(reserve.status === "ir", situation === "four games", situation);
}

// A CPU club must bring last year's healthy reserves to camp before
// filling the 90, even if the 53 was full at the start of free agency.
{
  const st = newGame({ seed: 205 });
  startRegularSeason(st);
  const team = st.teams.find(t => t.id !== st.userTeamId)!;
  const [healthy, injured] = clubPlayers(st, team.id).filter(isActiveRoster);
  for (const p of [healthy, injured]) {
    p.injuryWeeks = 5;
    assert.ok(designateIr(st, p.id).ok);
    p.irGames = 1;
  }
  healthy.injuryWeeks = 0;
  team.irReturnsUsed = IR_RETURN_DESIGNATIONS;
  st.phase = "offseason-fa";
  returnHealthyReserves(st);
  assert.equal(healthy.status, "ir");
  st.phase = "offseason-draft";
  returnHealthyReserves(st);
  assert.ok(isActiveRoster(healthy));
  assert.equal(healthy.irGames, undefined);
  assert.equal(healthy.irSeason, undefined);
  assert.equal(injured.status, "ir");
  assert.equal(team.irReturnsUsed, IR_RETURN_DESIGNATIONS);
}

// A player due back during camp needs a spot before optional invitations.
{
  const st = newGame({ seed: 207 });
  const team = st.teams.find(t => t.id !== st.userTeamId)!;
  const [p] = clubPlayers(st, team.id).filter(isActiveRoster);
  p.status = "ir";
  p.irGames = 1;
  p.injuryWeeks = 1;
  st.phase = "offseason-final";
  fillCampRosters(st, new Rng(8));
  assert.ok(rosterCount(st, team.id) < CAMP_ROSTER_LIMIT);
  playPreseasonWeek(st);
  assert.equal(p.injuryWeeks, 0);
  assert.ok(isActiveRoster(p));
  assert.equal(p.irGames, undefined);
  assert.ok(rosterCount(st, team.id) <= CAMP_ROSTER_LIMIT);
}
