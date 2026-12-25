/**
 * Roster scale: specialists do not sort as stars, and 99 potential is rare.
 *
 * Stored grades, kick attributes, and the save RNG stay put. Run:
 * npx tsx lib/core/presentedRating.test.ts
 */
import assert from "node:assert/strict";
import { growthBonusLabel, focusGain } from "../view/focus";
import { developmentMultiplier, focusBonus, canFocus, cpuDevelopmentFocus, eligibleFocus } from "./staff";
import { developPlayer } from "./offseason/progression";
import { Rng } from "./rng";
import { newGame } from "./newGame";
import {
  POSITION_WEIGHTS, computeOvr, presentOvrText, presentPotText, presentedAttr, presentedOvr, presentedPot, projectedPotential, relevantAttrs,
} from "./ratings";
import { visibleOvr, visiblePot, veteranIntel } from "./scouting";
import { isActiveRoster } from "./select";
import { Player } from "./types";

assert.equal(presentedOvr("WR", 88), 88);
assert.equal(presentedOvr("K", 86), 74);
assert.equal(presentedOvr("P", 75), 63);
assert.equal(presentedPot("WR", 88, 90), 90);
assert.equal(presentedPot("WR", 74, 99), 87);
assert.equal(presentedPot("WR", 96, 99), 99);
assert.equal(presentedPot("WR", 92, 99), 98);
assert.equal(presentedPot("K", 86, 99), 82);
assert.equal(presentOvrText("K", "84-88"), "72-76");
assert.equal(presentOvrText("K", "?"), "?");
assert.equal(presentOvrText("WR", "84-88"), "84-88");
assert.equal(presentPotText("WR", 74, "96-99"), "86-87");
assert.equal(presentPotText("K", 65.39051966487898, "65-68"), "53-56");
assert.equal(presentPotText("WR", 74.5, "96-99"), "86-87");
assert.equal(presentPotText("P", 70.2, "?"), "?");

{
  let prev = -1;
  for (let pot = 70; pot <= 99; pot++) {
    const shown = presentedPot("QB", 70, pot);
    assert.ok(shown >= 70 && shown <= 99);
    assert.ok(shown >= prev);
    prev = shown;
  }
}

{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const rngBefore = st.rngState;
  const ownK = st.players.find((p) => p.teamId === st.userTeamId && p.pos === "K");
  assert.ok(ownK);
  // Seed 777, WR 915. Decimal arithmetic once returned 50.49999999999999.
  const wr = { ...ownK.attrs, rte:43, cth:52, spd:55, acc:54, agi:56, jmp:49, awr:42, elu:58 };
  assert.equal(computeOvr(wr, "WR"), 51);
  assert.equal(computeOvr({ ...wr, elu:57 }, "WR"), 50);
  assert.equal(computeOvr({ ...wr, elu:59 }, "WR"), 51);
  for (const pos of Object.keys(POSITION_WEIGHTS) as Player["pos"][]) {
    const weights = Object.values(POSITION_WEIGHTS[pos]);
    assert.ok(weights.every(w => Math.round(w*100)/100 === w));
    assert.equal(weights.reduce((sum,w) => sum+Math.round(w*100),0), 100);
  }
  // The same tie must round up on both the raw and roster scales.
  assert.equal(computeOvr({ ...ownK.attrs, kac:65, kpw:81, dsc:83 }, "K"), 72);
  assert.equal(computeOvr({ ...ownK.attrs, kac:53, kpw:69, dsc:71 }, "K"), 60);
  const shifted = { ...ownK.attrs };
  for (const key of relevantAttrs("K")) shifted[key] = presentedAttr("K", key, ownK.attrs[key]);
  assert.equal(computeOvr(shifted, "K"), presentedOvr("K", ownK.ovr));
  assert.equal(visibleOvr(st, ownK), String(presentedOvr("K", ownK.ovr)));
  assert.notEqual(visibleOvr(st, ownK), String(ownK.ovr));
  assert.equal(presentedPot("K", ownK.ovr, ownK.pot), 83);
  assert.equal(visiblePot(st, ownK), "79"); // Already past peak.
  const young = { ...ownK, age: 26, peakAge: 28 };
  // A four-point gap with one event left yields 4 × .13 × .5 × .95.
  assert.equal(projectedPotential(young), 79);
  assert.equal(projectedPotential({ ...young, pot: young.ovr + 8 }), 79);
  assert.equal(projectedPotential({ ...young, ovr: 90, pot: 99 }), 79);
  assert.equal(projectedPotential({ ...young, pos: "P", ovr: 89, pot: 99 }), 78);
  assert.equal(projectedPotential({ ...young, pos: "P", ovr: 89, pot: 98 }), 77);
  assert.equal(projectedPotential({ ...young, pos: "WR", ovr: 80, pot: 86 }), 80);
  assert.equal(projectedPotential({ ...young, pos: "WR", ovr: 80, pot: 87 }), 81);
  assert.equal(projectedPotential({ ...young, pot: young.ovr + 3 }), 79);
  assert.equal(canFocus(young), true);
  const project = { ...young, pos: "WR" as const, age: 23, ovr: 70, pot: 90 };
  // Four events closing 28%, 22%, 22%, 13% of ten expected points.
  assert.equal(projectedPotential(project), 76);
  const history = [{ season: 2026 }, { season: 2027 }, { season: 2028 }];
  const rookie = { ...project, draftClassSeason: 2028 };
  assert.equal(projectedPotential(rookie, history), 76);
  assert.equal(projectedPotential({ ...rookie, draftClassSeason: 2027 }, history), 75);
  const returning = { ...rookie, draftClassSeason: 2027 };
  const review = {
    teamId: st.userTeamId, season: 2028,
    players: [{ playerId: returning.id, before: 63, after: 70, focus: false, injuryWeeks: 0, capHit: 0, contractYears: 1 }],
  };
  assert.equal(projectedPotential(returning, history, review), 77);
  assert.equal(projectedPotential({ ...returning, devSpeed: 0.3, ceiling: 70 }, history, review), 77);
  assert.equal(projectedPotential(returning, history, { ...review, season: 2027 }), 75);
  assert.equal(projectedPotential(returning, history, { ...review, teamId: 1 }), 75);
  assert.equal(projectedPotential(returning, history, { ...review, players: [] }), 75);
  assert.equal(projectedPotential(rookie, history, review), 76);
  assert.equal(projectedPotential({ ...returning, peakAge: 24 }, history, review), 70);
  const flat = { ...review, players: [{ ...review.players[0], before: 70 }] };
  assert.equal(projectedPotential(returning, history, flat), 73);
  assert.equal(projectedPotential({ ...returning, pot: 71 }, history, review), 71);
  assert.equal(projectedPotential({ ...rookie, draftClassSeason: 2025 }, history), 73);
  assert.equal(projectedPotential({ ...young, draftClassSeason: 2025 }, history), 79);
  assert.equal(projectedPotential({ ...project, ceiling: 70, devSpeed: 0.3 }), 76);
  assert.equal(projectedPotential({ ...project, age: 26 }), 71);
  assert.equal(projectedPotential({ ...project, age: 27 }), 70);
  assert.equal(canFocus({ ...young, pot: young.ovr }), false);
  assert.equal(canFocus({ ...young, age: 27 }), false);
  const veteran = { ...ownK, pos: "OT" as const, age: 30, peakAge: 31, ovr: 81, pot: 99 };
  assert.equal(projectedPotential(veteran), 81);
  const team = st.teams[st.userTeamId];
  const projects = st.players.filter(p => p.teamId === team.id && canFocus(p));
  assert.ok(projects.length >= 3);
  const picks = cpuDevelopmentFocus(st, team.id);
  assert.equal(picks.length, 3);
  assert.ok(picks.every(id => projects.some(p => p.id === id)));
  const stale = { ...team, devFocus: [ownK.id, -1, picks[0], picks[0], ...picks] };
  assert.deepEqual(eligibleFocus(st, stale), picks);
  const player = projects.find(p => p.id === picks[0])!;
  const club = { ...team, devFocus: [] as number[], staff: { development: 25, scouting: 25, training: 25, scheme: 25 } };
  const league = { ...st, teams: st.teams.map(t => t.id === club.id ? club : t) };
  for (const dev of [25, 40]) {
    club.staff.development = dev;
    club.staff.training = 50 - dev;
    club.devFocus = [];
    const base = developmentMultiplier(league, player);
    assert.equal(focusBonus(club, 0), 0);
    assert.equal(focusGain(league, player, 0), 0);
    assert.equal(focusGain(league, veteran, 1), 0);
    const solo = focusGain(league, player, 1);
    assert.ok(solo > focusGain(league, player, 2));
    assert.ok(focusGain(league, player, 2) > focusGain(league, player, 3));
    const starter = focusGain(league, player, 1, 700);
    assert.ok(starter > focusGain(league, player, 1, 350));
    assert.equal(starter, focusGain(league, player, 1, 1100));
    assert.equal(focusGain(league, player, 1, -10), focusGain(league, player, 1, 0));
    assert.equal(solo, focusGain(league, { ...player, ceiling: player.ovr, devSpeed: 0.3 }, 1));
    for (const n of [1, 2, 3]) {
      club.devFocus = picks.slice(0, n);
      assert.equal(growthBonusLabel(club, n), `+${dev * 1.5 / n}%`);
      assert.equal(developmentMultiplier(league, player), base * (1 + focusBonus(club, n)));
    }
  }

  const rivalK = st.players.find((p) => p.teamId !== st.userTeamId && p.teamId !== null && p.pos === "K" && !p.prospect);
  assert.ok(rivalK);
  const intel = veteranIntel(st, rivalK);
  const raw = intel.ovrHigh - intel.ovrLow <= 2
    ? String(Math.round((intel.ovrLow + intel.ovrHigh) / 2))
    : `${intel.ovrLow}-${intel.ovrHigh}`;
  assert.equal(visibleOvr(st, rivalK), presentOvrText("K", raw));
  assert.notEqual(visibleOvr(st, rivalK), String(rivalK.ovr));
  assert.match(visibleOvr(st, rivalK), /^\d{2}(-\d{2})?$/);
  assert.match(visiblePot(st, rivalK), /^\d{2}(-\d{2})?$/);
  const faK = st.players.find((p) => p.teamId === null && p.pos === "K" && !p.prospect && !p.retired);
  assert.ok(faK);
  assert.match(visibleOvr(st, faK), /^\d{2}(-\d{2})?$/);
  assert.match(visiblePot(st, faK), /^\d{2}(-\d{2})?$/);
  assert.notEqual(visibleOvr(st, faK), String(faK.ovr));
  for (const p of st.players) {
    if (p.retired) continue;
    if (knowsOwn(st, p)) continue;
    const ovr = visibleOvr(st, p);
    const pot = visiblePot(st, p);
    if (!p.prospect) {
      const [lo, hi = lo] = ovr.split("-").map(Number);
      const [floor, ceiling = floor] = pot.split("-").map(Number);
      const rating = presentedOvr(p.pos, p.ovr);
      const potential = presentedPot(p.pos, p.ovr, p.pot);
      assert.ok(floor <= projectedPotential(p) && projectedPotential(p) <= ceiling);
      assert.ok(lo <= rating && rating <= hi && floor <= potential && potential <= ceiling);
    }
    assert.doesNotMatch(ovr, /\./);
    assert.doesNotMatch(pot, /\./);
    if (p.pos === "K" || p.pos === "P") assert.notEqual(ovr, String(p.ovr));
  }
  assert.equal(st.rngState, rngBefore);
}

function knowsOwn(st: ReturnType<typeof newGame>, p: Player): boolean {
  return !p.prospect && p.teamId === st.userTeamId;
}

function active(players: Player[], teamId: number): Player[] {
  return players.filter((p) => p.teamId === teamId && isActiveRoster(p) && !p.prospect && !p.retired);
}

{
  let slots = 0;
  let spec = 0;
  let n = 0;
  let pot99 = 0;
  for (const seed of [1, 42, 77, 100, 2026]) {
    const st = newGame({ seed, userTeamId: 0 });
    for (const t of st.teams) {
      const rows = active(st.players, t.id)
        .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
      const top = rows.slice(0, 10);
      slots += top.length;
      spec += top.filter((p) => p.pos === "K" || p.pos === "P").length;
      for (const p of rows) {
        n++;
        const shown = presentedPot(p.pos, p.ovr, p.pot);
        assert.ok(shown >= presentedOvr(p.pos, p.ovr));
        if (shown >= 99) {
          pot99++;
          assert.ok(p.ovr >= 93, `${p.pos} ${p.ovr}/${p.pot} should not print 99`);
        }
      }
    }
    const user = active(st.players, st.userTeamId)
      .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
    assert.ok(user[0].pos !== "K" && user[0].pos !== "P", `seed ${seed} best player is ${user[0].pos}`);
    const n99 = user.filter((p) => presentedPot(p.pos, p.ovr, p.pot) >= 99).length;
    assert.ok(n99 <= 1, `seed ${seed} user roster prints ${n99} players at 99`);
  }
  assert.ok(spec / slots < 0.04, `specialists still take ${(100 * spec / slots).toFixed(1)}% of top-10 slots`);
  assert.ok(pot99 / n < 0.005, `99 POT is ${(100 * pot99 / n).toFixed(2)}% of rostered players`);
}


// A rounded attribute change may exceed the intended gain. Hold the
// realised grade to the development limit, including after coaching.
{
  const st = newGame({ seed:777, userTeamId:12, economyVersion:2 });
  let trials = 0;
  for (const player of st.players) {
    if (player.teamId === null || player.age >= player.peakAge || player.ceiling >= player.pot) continue;
    for (const seed of [1, 12, 55, 100]) {
      const p = { ...player, attrs:{ ...player.attrs } };
      if (seed === 12) p.ceiling += 0.75; // Partial progress from staff investment.
      developPlayer(st, p, new Rng(seed));
      assert.ok(Object.values(p.attrs).every(Number.isInteger));
      assert.equal(p.ovr, computeOvr(p.attrs,p.pos));
      assert.ok(p.ovr <= p.ceiling && p.ceiling <= player.pot, `${p.id} passed his development limit`);
      trials++;
    }
  }
  assert.ok(trials > 0);
}

console.log("ok    presentedRating — specialists leave the top of the roster, 99 POT is rare");
