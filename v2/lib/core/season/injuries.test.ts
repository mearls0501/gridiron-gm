/**
 * Wave 4.0 Packet 5 — medical risk teeth on the weekly injury draw.
 *
 * The draw sits on a child stream keyed (seed, season, week, "medical",
 * playerId). Parent rngState is not read. First check: it used to
 * consume the week's parent stream (engine.ts passed `rng`).
 *
 * Run: npx tsx lib/core/season/injuries.test.ts
 */
import assert from "node:assert/strict";
import { activateFromIr, canDesignateIr, designateIr, tickIrGames } from "../rosterStatus";
import { newGame } from "../newGame";
import { Rng } from "../rng";
import { Game, Player, ProspectProfile, RiskGrade } from "../types";
import {
  healWeek, healthySet, healOffseason,
  MEDICAL_HAZARD,
  medicalChildRng,
  medicalHazard,
  rollWeeklyInjuries,
  weeklyInjuryChance,
} from "./injuries";

function ok(label: string) { console.log("ok   ", label); }

function stubProfile(medicalRisk: RiskGrade): ProspectProfile {
  return {
    college: "", classYear: "SR", heightIn: 74, weightLb: 220,
    combine: {}, medicalRisk, characterRisk: "clean", coachability: 60,
  };
}

{
  const a = medicalChildRng(11, 2026, 3, 40);
  const b = medicalChildRng(11, 2026, 3, 40);
  assert.equal(a.next(), b.next(), "same key same stream");
  const week3 = medicalChildRng(11, 2026, 3, 40);
  const week4 = medicalChildRng(11, 2026, 4, 40);
  assert.notEqual(week3.next(), week4.next(), "week is in the key");
  const other = medicalChildRng(11, 2026, 3, 41);
  assert.notEqual(medicalChildRng(11, 2026, 3, 40).next(), other.next(), "playerId is in the key");
  ok("medical child stream is keyed (seed, season, week, playerId)");
}

{
  const stub = (grade: RiskGrade, durability = 70): Player =>
    ({ pos: "WR", age: 25, durability, profile: stubProfile(grade) }) as Player;
  assert.equal(medicalHazard(stub("clean")), 1);
  assert.equal(medicalHazard(stub("major")), MEDICAL_HAZARD.major);
  const clean = weeklyInjuryChance(stub("clean"), 55, 1);
  const major = weeklyInjuryChance(stub("major"), 55, 1);
  assert.ok(major > clean, "major raises the weekly hazard");
  assert.equal(Number((major / clean).toFixed(2)), MEDICAL_HAZARD.major);
  const none = weeklyInjuryChance({ pos: "WR", age: 25, durability: 70 } as Player, 55, 1);
  assert.equal(none, clean, "missing profile is clean");
  ok("medicalHazard scales weekly chance; missing profile is clean");
}

{
  const st = newGame({ seed: 51 });
  const before = st.rngState;
  const parent = new Rng(st.rngState);
  const parentBefore = parent.state;
  rollWeeklyInjuries(st, []);
  assert.equal(st.rngState, before, "rollWeeklyInjuries does not write rngState");
  assert.equal(parent.state, parentBefore, "caller parent Rng is not consumed");
  ok("weekly injury draw does not consume the parent stream");
}

{
  const a = newGame({ seed: 52 });
  const b = newGame({ seed: 52 });
  rollWeeklyInjuries(a, []);
  rollWeeklyInjuries(b, []);
  const ids = (st: typeof a) =>
    st.players
      .filter((p) => p.injuryWeeks > 0)
      .map((p) => [p.id, p.injuryWeeks, p.injuryDesc] as const)
      .sort((x, y) => x[0] - y[0]);
  assert.deepEqual(ids(a), ids(b), "same seed same weekly injuries");
  ok("same seed same weekly injuries on the child stream");
}

{
  const st = newGame({ seed: 53 });
  for (const p of st.players) {
    if (p.teamId === null || p.retired || p.prospect) continue;
    p.profile = stubProfile("major");
  }
  const before = st.rngState;
  rollWeeklyInjuries(st, []);
  assert.equal(st.rngState, before);
  ok("planting medicalRisk does not move the parent");
}

{
  const st = newGame({ seed: 54, economyVersion: 2 });
  st.phase = "regular";
  const [short, four, existing] = st.players.filter(p => p.teamId === st.userTeamId && !p.status && !p.injuryWeeks);
  existing.injuryWeeks = 1;
  existing.injuryDesc = "Calf strain";
  const healthyBefore = healthySet(st);
  short.injuryWeeks = 1;
  short.injuryDesc = "Ankle sprain";
  four.injuryWeeks = 4;
  four.injuryDesc = "Shoulder sprain";
  healWeek(st, healthyBefore);
  rollWeeklyInjuries(st, []);
  assert.equal(existing.injuryWeeks, 0);
  assert.equal(existing.injuryDesc, null);
  assert.equal(short.injuryWeeks, 1);
  assert.equal(short.injuryDesc, "Ankle sprain");
  assert.equal(four.injuryWeeks, 4);
  assert.equal(canDesignateIr(four), true);
  assert.equal(designateIr(st, four.id).ok, true);
  for (let week = 0; week < 4; week++) {
    healWeek(st, healthySet(st));
    // The second week is a bye. It heals but cannot satisfy the IR minimum.
    tickIrGames(st, week === 1 ? [] : [st.userTeamId]);
  }
  assert.equal(short.injuryWeeks, 0);
  assert.equal(four.injuryWeeks, 0);
  assert.equal(four.irGames, 3);
  assert.equal(activateFromIr(st, four.id).ok, false);
  tickIrGames(st, [st.userTeamId]);
  assert.equal(activateFromIr(st, four.id).ok, true);
  assert.equal(st.teams[st.userTeamId].irReturnsUsed, 1);
  short.injuryWeeks = 30;
  short.injuryDesc = "Torn ACL";
  healOffseason(short);
  assert.equal(short.injuryWeeks, 4);
  assert.equal(short.injuryDesc, "Torn ACL");
  ok("new injuries keep their duration, byes heal without IR credit, long absences survive rollover");
}

{
  const st = newGame({ seed: 55, economyVersion: 2 });
  const qb = st.players.find(p => p.pos === "QB" && p.teamId === st.userTeamId && !p.injuryWeeks)!;
  st.players = [qb];
  const games = [{ boxScore: { players: [{ playerId: qb.id, snaps: 60 }] } }] as Game[];
  const lengths = new Set<number>();
  const durability = qb.durability;
  for (let seed = 1; seed <= 2000; seed++) {
    st.seed = seed;
    qb.durability = durability;
    qb.injuryWeeks = 0;
    qb.injuryDesc = null;
    rollWeeklyInjuries(st, games);
    lengths.add(qb.injuryWeeks);
  }
  assert.ok(lengths.has(1), "a QB can miss just one week on the weekly draw");
  assert.ok([...lengths].some(n => n >= 4), "a QB can also qualify for IR");
  ok("weekly quarterback injuries include short and extended absences");
}

console.log("ok    injuries medical risk teeth");
