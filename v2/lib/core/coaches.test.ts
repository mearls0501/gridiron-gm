/**
 * People-layer coaches: generation, effectiveCoach, old-save backfill,
 * parent-stream stillness, CPU poach of the user OC.
 *
 * Run: npx tsx lib/core/coaches.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newGame } from "./newGame";
import { preset } from "./difficulty";
import { coachCandidates, planCoachChange } from "../view/coachComparison";
import { decodeSave, encodeSave } from "../store/codec";
import { effectiveCoach, setCallSheet } from "./callSheet";
import {
  COACH_CONTRACT,
  COORD_RATING_CENTRE,
  COORD_YARDS_PER_POINT,
  COORDINATOR_ROLES,
  COACH_ROLES,
  EMPTY_COORDINATOR_COST,
  STC_FG_PER_POINT,
  STC_PUNT_YARDS_PER_POINT,
  coordinatorPlayYards,
  coachAsk, coachingCash, coordinatorQualityYards, specialTeamsQuality, userHireTerm,
  emptyCoordinatorFlags,
  emptyHeadCoachFlag,
  ensureCoachMarket,
  ensureCoaches,
  setPlayedShadow,
  zeroPlayedShadow,
  fireCoach, renewCoach, renewalAsk,
  fireCpuHeadCoaches,
  hireCoach,
  peopleCoachDials,
  runCoachCarousel,
  specialTeamsRating,
  staffChairFlags,
  staffVacancyItem,
  staffSlot,
  tickCoachContracts,
  vacantDcYards,
  vacantOcYards,
  vacantStcFgDelta,
  vacantStcPuntDelta,
} from "./coaches";
import { clamp, Rng } from "./rng";
import { developPlayer, runRecap } from "./offseason";
import { ensureOwners } from "./owner";
import { dedupeOwnerAndCoachNames, uniquifyPersonName } from "./peopleNames";
import { CoachRole, GameState } from "./types";

function ok(label: string) { console.log("ok   ", label); }

function stripPeople(st: GameState): GameState {
  const raw = JSON.parse(JSON.stringify(st)) as GameState;
  for (const t of raw.teams) {
    delete t.coaches;
    delete t.owner;
  }
  delete raw.coachMarket;
  delete raw.nextCoachId;
  return raw;
}

{
  const st = stripPeople(newGame({ seed: 41 }));
  const before = st.rngState;
  assert.equal(st.teams[st.userTeamId].coaches, undefined, "newGame does not touch generate.ts");
  ensureCoaches(st);
  assert.equal(st.rngState, before, "coaches child stream must not move the parent");
  let sharedCoordinators = 0;
  for (const t of st.teams) {
    assert.ok(t.coaches?.hc && t.coaches.oc && t.coaches.dc && t.coaches.stc, `${t.abbr} missing a chair`);
    assert.equal(t.coaches.hc.name, t.coach.name, "HC keeps the generated coach name");
    assert.equal(t.coaches.hc.offense, t.coach.offense, "HC still copies Team.coach");
    assert.equal(t.coaches.hc.passBias, t.coach.passBias, "HC still copies Team.coach");
    assert.equal(peopleCoachDials(t)!.offense, t.coaches.oc.offense, `${t.abbr} filled OC is not penalized`);
    for (const role of COORDINATOR_ROLES) {
      const person = staffSlot(t, role)!;
      assert.ok(person.offense >= 25 && person.offense <= 95, `${t.abbr} ${role} offense`);
      assert.ok(person.defense >= 25 && person.defense <= 95, `${t.abbr} ${role} defense`);
      assert.ok(person.development >= 25 && person.development <= 95, `${t.abbr} ${role} development`);
      if (
        person.offense === t.coach.offense &&
        person.defense === t.coach.defense &&
        person.development === t.coach.development &&
        person.aggression === t.coach.aggression &&
        person.passBias === t.coach.passBias &&
        person.shadowTendency === t.coach.shadowTendency
      ) sharedCoordinators++;
    }
  }
  assert.equal(sharedCoordinators, 0, "coordinators must not be copies of the head coach");
  assert.ok((st.coachMarket?.length ?? 0) >= 8, "unemployed market is stocked");
  ok("ensure fills 32 clubs; HC copies, coordinators do not; parent stream still");
}

{
  const a = newGame({ seed: 42 });
  const b = newGame({ seed: 42 });
  ensureCoaches(a);
  ensureCoaches(b);
  assert.equal(a.teams[0].coaches!.oc!.name, b.teams[0].coaches!.oc!.name);
  assert.equal(a.teams[7].coaches!.dc!.name, b.teams[7].coaches!.dc!.name);
  const c = newGame({ seed: 43 });
  ensureCoaches(c);
  assert.notEqual(a.teams[0].coaches!.oc!.name, c.teams[0].coaches!.oc!.name);
  ok("same seed same OC names; different seed differs");
}

{
  const st = newGame({ seed: 11 });
  const team = st.teams[st.userTeamId];
  const bare = JSON.parse(JSON.stringify(team));
  delete bare.coaches;
  assert.equal(effectiveCoach(bare), bare.coach, "no people, no sheet → same reference");
  ensureCoaches(st);
  assert.equal(effectiveCoach(team).passBias, team.coaches!.oc!.passBias, "OC pass bias is the call");
  assert.equal(effectiveCoach(team).offense, team.coaches!.oc!.offense, "filled OC is not penalized");
  const oc = team.coaches!.oc!;
  const original = oc.passBias;
  oc.passBias = original === 0.25 ? -0.25 : 0.25;
  const blended = effectiveCoach(team);
  assert.equal(blended.passBias, oc.passBias, "OC passBias feeds the dial path");
  assert.notEqual(blended, team.coach);
  oc.passBias = original;
  setCallSheet(st, { passLean: 1 });
  assert.equal(effectiveCoach(team).passBias, 1, "call sheet still wins");
  ok("effectiveCoach: identity when matching, OC then sheet");
}

{
  const st = stripPeople(newGame({ seed: 17 }));
  assert.equal(st.teams[0].coaches, undefined);
  assert.equal(st.teams[0].owner, undefined);
  const before = st.rngState;
  ensureCoaches(st);
  assert.equal(st.rngState, before);
  for (const t of st.teams) {
    for (const role of COACH_ROLES) {
      assert.ok(staffSlot(t, role), `stripped save missing ${t.abbr} ${role}`);
    }
  }
  const round = decodeSave(encodeSave(st));
  assert.equal(round.teams[3].coaches!.hc!.name, st.teams[3].coaches!.hc!.name);
  ok("old save without coaches loads; codec keeps the people");
}

{
  const st = newGame({ seed: 19 });
  ensureCoaches(st);
  const user = st.teams[st.userTeamId];
  const oc = user.coaches!.oc!;
  oc.offense = 95;
  const ocName = oc.name;
  for (const t of st.teams) {
    if (t.id === st.userTeamId) continue;
    delete t.coaches!.hc;
  }
  const extended = structuredClone(st);
  extended.phase = "offseason-recap";
  const renewed = extended.teams[user.id].coaches!.oc!;
  renewed.yearsRemaining = 1;
  const pay = renewalAsk(renewed, "oc", 3);
  renewCoach(extended, "oc", renewed.id, 3, pay - 1);
  assert.equal(renewed.protectedReview, undefined);
  renewCoach(extended, "oc", renewed.id, 3, pay);
  assert.equal(renewed.protectedReview, extended.season);
  tickCoachContracts(extended);
  const saved = decodeSave(encodeSave(extended));
  runCoachCarousel(saved);
  assert.equal(saved.teams[user.id].coaches!.oc?.id, oc.id, "a renewed OC survives the immediate hiring cycle");
  saved.season++;
  for (const t of saved.teams) if (t.id !== user.id) delete t.coaches!.hc;
  assert.ok(runCoachCarousel(saved).some(e => e.kind === "poach"), "later promotions remain possible");
  const before = st.rngState;
  const events = runCoachCarousel(st);
  assert.equal(st.rngState, before, "carousel is child-stream only");
  const poach = events.find((e) => e.kind === "poach" && e.fromTeamId === st.userTeamId);
  assert.ok(poach, "a vacant CPU HC poaches the user OC");
  assert.equal(user.coaches!.oc, undefined, "user OC chair stays empty");
  const hired = st.teams[poach!.teamId];
  assert.equal(hired.coaches!.hc!.name, ocName);
  assert.equal(hired.coaches!.hc!.role, "hc");
  ok("CPU poach of user OC; user chair left vacant");
}

{
  const st = newGame({ seed: 21 });
  ensureCoaches(st);
  const before = st.rngState;
  const user = st.userTeamId;
  const oc = st.teams[user].coaches!.oc!;
  const r = fireCoach(st, user, "oc");
  assert.equal(r.ok, true);
  assert.equal(st.teams[user].coaches!.oc, undefined);
  assert.ok(st.coachMarket!.some((c) => c.id === oc.id));
  const hire = hireCoach(st, user, oc.id, "oc");
  assert.equal(hire.ok, true);
  assert.equal(st.teams[user].coaches!.oc!.id, oc.id);
  assert.equal(st.rngState, before);
  const cpu = st.teams.find((t) => t.id !== user)!;
  assert.equal(fireCoach(st, cpu.id, "hc").ok, false, "cannot fire a CPU coach from the desk");
  ok("user fire/hire; parent still; CPU desk is read-only");
}

{
  const st = newGame({ seed: 22, economyVersion: 2 });
  ensureCoachMarket(st);
  const team = st.teams[st.userTeamId];
  const roster = st.players.filter(p => p.teamId === team.id && !p.retired);
  // Replay identical players and draws across the personnel change.
  const changes = () => roster.map(p => developPlayer(st, structuredClone(p), new Rng(p.id)));
  team.coach.development = 50;
  team.coaches!.hc!.development = 50;
  const neutral = changes();
  const oldId = team.coaches!.hc!.id;
  assert.ok(fireCoach(st, team.id, "hc").ok);
  team.coach.development = 25;
  assert.deepEqual(changes(), neutral, "a vacancy does not inherit a former coach's penalty");
  const hire = st.coachMarket!.find(c => c.role === "hc" && c.id !== oldId)!;
  hire.development = 95;
  assert.ok(hireCoach(st, team.id, hire.id, "hc").ok);
  const improved = changes();
  assert.ok(improved.some((n, i) => n > neutral[i]), "the replacement affects actual player growth");
  const recap = (years: number, rating = 95) => {
    const copy = structuredClone(st);
    const club = copy.teams[team.id];
    club.coaches!.hc!.development = rating;
    club.coaches!.hc!.yearsRemaining = years;
    runRecap(copy);
    assert.equal(!!club.coaches?.hc, years > 1);
    return copy.players.filter(p => p.teamId === club.id).map(p => p.ovr);
  };
  assert.notDeepEqual(recap(1), recap(1, 25), "the live recap responds to the named coach");
  assert.deepEqual(recap(1), recap(2), "contract expiry preserves the final year's development");
  delete team.coaches;
  team.coach.development = 95;
  assert.deepEqual(changes(), improved, "legacy saves use the equivalent original coach rating");
  ok("offseason development follows the active head coach, vacancy and legacy fallback");
}

// A user hire signs at least the role's minimum term, not the market body's
// leftover year (which would expire at the very next recap).
{
  const st = newGame({ seed: 22 });
  ensureCoachMarket(st);
  const user = st.userTeamId;
  for (const role of ["hc", "oc", "dc", "stc"] as const) {
    fireCoach(st, user, role);
    const body = st.coachMarket!.find((c) => (role === "hc" || c.role === role) && c.teamId === null)!;
    body.years = COACH_CONTRACT[role].yearsHi;
    body.yearsRemaining = 1;
    assert.equal(hireCoach(st, user, body.id, role).ok, true);
    const hired = st.teams[user].coaches![role]!;
    assert.equal(hired.yearsRemaining, COACH_CONTRACT[role].yearsLo, `${role} hire gets the minimum term`);
    assert.equal(hired.years, COACH_CONTRACT[role].yearsLo, `${role} hire is a new deal`);
  }
  // A longer remainder is kept.
  fireCoach(st, user, "oc");
  const long = st.coachMarket!.find((c) => c.role === "oc")!;
  long.yearsRemaining = COACH_CONTRACT.oc.yearsHi;
  assert.equal(hireCoach(st, user, long.id, "oc").ok, true);
  assert.equal(st.teams[user].coaches!.oc!.yearsRemaining, COACH_CONTRACT.oc.yearsHi);
  ok("user coach hires get at least the role's minimum term");
}

{
  const st = newGame({ seed: 23 });
  ensureCoaches(st);
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!;
  const hc = cpu.coaches!.hc!;
  const name = hc.name;
  hc.yearsRemaining = 1;
  const before = st.rngState;
  const expired = tickCoachContracts(st);
  assert.equal(st.rngState, before, "tick is deterministic; no parent draw");
  assert.ok(expired.some((c) => c.name === name), "HC with 1 year left expires");
  assert.equal(cpu.coaches!.hc, undefined, "expired HC leaves the chair empty");
  assert.ok(st.coachMarket!.some((c) => c.name === name));
  ok("coach contracts tick and expire");
}

{
  const st = newGame({ seed: 25 });
  ensureCoaches(st);
  for (const t of st.teams) {
    if (t.id === st.userTeamId) continue;
    if (t.coaches?.hc) t.coaches.hc.yearsRemaining = 1;
  }
  tickCoachContracts(st);
  const vacant = st.teams.filter((t) => t.id !== st.userTeamId && !t.coaches?.hc);
  assert.ok(vacant.length > 0, "some CPU HC chairs emptied");
  runCoachCarousel(st);
  for (const t of vacant) {
    const hc = t.coaches?.hc;
    assert.ok(hc, `${t.abbr} carousel did not fill HC`);
    assert.ok(hc.yearsRemaining >= 1, `${t.abbr} hired an expired 0-year deal`);
  }
  ok("carousel grants a new deal when hiring an expired coach");
}

{
  const st = newGame({ seed: 24 });
  ensureCoaches(st);
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!;
  const hc = cpu.coaches!.hc!;
  hc.hiredSeason = st.season - 2;
  const before = st.rngState;
  fireCpuHeadCoaches(st);
  assert.equal(st.rngState, before, "CPU HC fire draws nothing on the parent");
  ok("fireCpuHeadCoaches is child-stream still");
}

{
  const st = newGame({ seed: 80 });
  assert.equal(st.stcSeeded, true, "league start has introduced the STC chair");
  for (const t of st.teams) {
    assert.ok(t.coaches?.oc && t.coaches.dc && t.coaches.stc, `${t.abbr} missing a rated coordinator`);
    for (const role of COORDINATOR_ROLES) {
      const person = staffSlot(t, role)!;
      assert.ok(Number.isFinite(person.offense) && person.offense > 0, `${t.abbr} ${role} has no offense rating`);
      assert.ok(Number.isFinite(person.defense) && person.defense > 0, `${t.abbr} ${role} has no defense rating`);
      assert.ok(Number.isFinite(person.passBias), `${t.abbr} ${role} has no pass bias`);
      assert.ok(Number.isFinite(person.shadowTendency), `${t.abbr} ${role} has no shadow tendency`);
      assert.ok(person.name.length > 0, `${t.abbr} ${role} has a name`);
    }
    assert.equal(emptyCoordinatorFlags(t).length, 0, `${t.abbr} starts with every chair filled`);
  }
  const user = st.teams[st.userTeamId];
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!;
  assert.ok(user.coaches!.oc && cpu.coaches!.oc, "user and CPU both start with an OC");
  ok("every club, user and CPU, has rated coordinators at league start");
}

{
  const st = newGame({ seed: 81 });
  const sides = [st.teams[st.userTeamId], st.teams.find((t) => t.id !== st.userTeamId)!];
  for (const team of sides) {
    const other = st.teams.find((t) => t.id !== team.id)!;
    team.coaches!.oc!.offense = 77;
    assert.equal(peopleCoachDials(team)!.offense, 77, "filled OC keeps his rating");
    assert.equal(vacantOcYards(team), 0, "filled OC pays no vacancy cost");
    assert.equal(coordinatorPlayYards(team, other), 0, "filled chairs do not move play yards");
    assert.equal(vacantStcFgDelta(team), 0, "filled STC does not move field goals");
    assert.equal(vacantStcPuntDelta(team), 0, "filled STC does not move punts");
    assert.equal(specialTeamsRating(team), team.coaches!.stc!.offense);

    const fallbackOff = team.coaches!.hc!.offense;
    const oc = team.coaches!.oc!;
    delete team.coaches!.oc;
    const penalized = clamp(fallbackOff - EMPTY_COORDINATOR_COST, 0, 100);
    assert.equal(peopleCoachDials(team)!.offense, penalized, "empty OC is the fallback minus the cost");
    assert.equal(vacantOcYards(team), (penalized - fallbackOff) * COORD_YARDS_PER_POINT);
    assert.ok(vacantOcYards(team) < 0, "empty OC costs yards");
    assert.equal(coordinatorPlayYards(team, other), vacantOcYards(team));
    team.coaches!.oc = oc;

    const fallbackDef = team.coaches!.hc!.defense;
    const dc = team.coaches!.dc!;
    delete team.coaches!.dc;
    const penalizedDef = clamp(fallbackDef - EMPTY_COORDINATOR_COST, 0, 100);
    assert.equal(peopleCoachDials(team)!.defense, penalizedDef, "empty DC is the fallback minus the cost");
    assert.equal(vacantDcYards(team), (fallbackDef - penalizedDef) * COORD_YARDS_PER_POINT);
    assert.ok(vacantDcYards(team) > 0, "empty DC costs yards allowed");
    assert.equal(coordinatorPlayYards(other, team), vacantDcYards(team));
    team.coaches!.dc = dc;
    assert.equal(coordinatorPlayYards(team, other), 0, "restored OC and DC pay nothing");

    const stc = team.coaches!.stc!;
    delete team.coaches!.stc;
    assert.equal(specialTeamsRating(team), COORD_RATING_CENTRE - EMPTY_COORDINATOR_COST);
    assert.equal(vacantStcFgDelta(team), -EMPTY_COORDINATOR_COST * STC_FG_PER_POINT);
    assert.equal(vacantStcPuntDelta(team), -EMPTY_COORDINATOR_COST * STC_PUNT_YARDS_PER_POINT);
    assert.ok(vacantStcFgDelta(team) < 0 && vacantStcPuntDelta(team) < 0, "empty STC costs kicks");
    team.coaches!.stc = stc;
    assert.equal(vacantStcFgDelta(team), 0, "putting the STC back removes the cost");
    assert.equal(coordinatorPlayYards(team, other), 0, "filled chairs again pay nothing");
  }
  ok("empty OC, DC, and STC apply the cost; filled chairs do not");
}

{
  const st = newGame({ seed: 82 });
  const user = st.teams[st.userTeamId];
  assert.deepEqual(emptyCoordinatorFlags(user), [], "filled chairs raise no Hub flag");
  delete user.coaches!.dc;
  const flags = emptyCoordinatorFlags(user);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].role, "dc");
  assert.match(flags[0].message, /Defensive coordinator chair is empty/);
  assert.equal(flags[0].href, "/staff");
  delete user.coaches!.oc;
  delete user.coaches!.stc;
  const all = emptyCoordinatorFlags(user);
  assert.deepEqual(all.map((f) => f.role), ["oc", "dc", "stc"]);
  for (const f of all) assert.match(f.message, /chair is empty/);
  ensureCoaches(st);
  assert.equal(user.coaches!.dc, undefined, "ensure does not refill a chair the GM emptied");
  assert.ok(emptyCoordinatorFlags(user).some((f) => f.role === "dc"));
  ok("Hub flag appears when a coordinator chair is empty");
}

{
  const st = newGame({ seed: 84 });
  delete st.stcSeeded;
  for (const t of st.teams) delete t.coaches!.stc;
  const before = st.rngState;
  ensureCoaches(st);
  assert.equal(st.rngState, before, "STC backfill is the coaches child stream");
  for (const t of st.teams) assert.ok(t.coaches!.stc, `${t.abbr} STC introduced once`);
  delete st.teams[st.userTeamId].coaches!.stc;
  ensureCoaches(st);
  assert.equal(st.teams[st.userTeamId].coaches!.stc, undefined, "after introduction a vacancy stays empty");
  ok("an old staff gets one STC; a later vacancy stays empty");
}

{
  const st = newGame({ seed: 3 });
  const team = st.teams[1];
  const dc = team.coaches!.dc!;
  dc.shadowTendency = 0.95;
  team.coach.shadowTendency = 0;
  assert.equal(effectiveCoach(team).shadowTendency, 0.95, "zeroing the head coach leaves the DC in the game");
  team.coach.shadowTendency = 0.4;
  zeroPlayedShadow(team);
  assert.equal(dc.shadowTendency, 0, "sides trial zeroes the DC");
  assert.equal(team.coach.shadowTendency, 0.4, "sides trial does not zero the head coach");
  assert.equal(effectiveCoach(team).shadowTendency, 0, "the shadow the game plays is 0");

  const bare = stripPeople(newGame({ seed: 3 }));
  const old = bare.teams[1];
  old.coach.shadowTendency = 0.4;
  zeroPlayedShadow(old);
  assert.equal(old.coach.shadowTendency, 0, "no DC: the played dial is Team.coach");
  assert.equal(effectiveCoach(old).shadowTendency, 0);
  ok("sides trial zeroes the shadow the game plays");
}

{
  const st = newGame({ seed: 3 });
  const team = st.teams[1];
  const dc = team.coaches!.dc!;
  dc.shadowTendency = 0.2;
  team.coach.shadowTendency = 1;
  assert.equal(effectiveCoach(team).shadowTendency, 0.2, "writing the head coach leaves the DC in the game");
  team.coach.shadowTendency = 0.4;
  setPlayedShadow(team);
  assert.equal(dc.shadowTendency, 1, "shadow trial sets the DC to 1");
  assert.equal(team.coach.shadowTendency, 0.4, "shadow trial does not set the head coach");
  assert.equal(effectiveCoach(team).shadowTendency, 1, "the shadow the game plays is 1");

  const bare = stripPeople(newGame({ seed: 3 }));
  const old = bare.teams[1];
  old.coach.shadowTendency = 0.4;
  setPlayedShadow(old);
  assert.equal(old.coach.shadowTendency, 1, "no DC: the played dial is Team.coach");
  assert.equal(effectiveCoach(old).shadowTendency, 1);
  ok("shadow trial sets the shadow the game plays to 1");
}

{
  const ROLES: CoachRole[] = ["hc", "oc", "dc", "stc"];
  const st = newGame({ seed: 42 });
  const before = st.rngState;
  ensureOwners(st);
  ensureCoaches(st);
  assert.equal(st.rngState, before, "name dedupe must not draw on the parent stream");
  const names: string[] = [];
  for (const t of st.teams) {
    names.push(t.coach.name);
    assert.equal(t.coaches!.hc!.name, t.coach.name, `${t.abbr} HC is still that coach`);
    for (const role of ROLES) {
      const person = t.coaches![role]!;
      if (role === "hc") continue;
      names.push(person.name);
    }
    names.push(t.owner!.name);
  }
  for (const c of st.coachMarket ?? []) names.push(c.name);
  assert.equal(new Set(names).size, names.length, "owners and coaches share no full name");

  const raw = st.teams[0].coach.name;
  const oc = st.teams[1].coaches!.oc!;
  const owner = st.teams[2].owner!;
  oc.name = raw;
  owner.name = raw;
  const mid = st.rngState;
  dedupeOwnerAndCoachNames(st);
  assert.equal(st.rngState, mid, "suffixing a collision does not draw");
  assert.equal(st.teams[0].coach.name, raw, "the earlier coach keeps the name");
  assert.equal(st.teams[0].coaches!.hc!.name, raw);
  assert.notEqual(oc.name, raw);
  assert.ok(oc.name.startsWith(`${raw} `), `coordinator should be suffixed, got ${oc.name}`);
  assert.notEqual(owner.name, raw);
  assert.notEqual(owner.name, oc.name);
  const again = oc.name;
  dedupeOwnerAndCoachNames(st);
  assert.equal(oc.name, again, "a second pass does not stack suffixes");

  const hired = st.coachMarket![0];
  const taken = hired.name;
  st.teams[3].coaches!.dc!.name = taken;
  uniquifyPersonName(st, hired);
  assert.notEqual(hired.name, taken);
  assert.equal(st.teams[3].coaches!.dc!.name, taken, "only the new person is renamed");
  assert.equal(st.rngState, mid);
  ok("owners and coaches do not share a full name, and the parent stream stays put");
}

function marketRoleCount(st: GameState, role: CoachRole): number {
  let n = 0;
  for (const coach of st.coachMarket ?? []) if (coach.role === role) n++;
  return n;
}

{
  // Seed 42's opening draw stocks no offensive coordinator. CPU fill
  // then hires or mints coordinators straight onto chairs, and a pool
  // already full of head coaches never restocks that role.
  const st = newGame({ seed: 42 });
  assert.equal(marketRoleCount(st, "oc"), 0, "fixture opens with no offensive coordinator");
  const user = st.userTeamId;
  for (let i = 0; i < 3; i++) {
    for (const team of st.teams) {
      for (const role of COACH_ROLES) {
        const person = team.coaches?.[role];
        if (person && person.yearsRemaining > 1) person.yearsRemaining = 1;
      }
    }
    const parent = st.rngState;
    tickCoachContracts(st);
    runCoachCarousel(st);
    assert.equal(st.rngState, parent, "coordinator top-up does not move the parent stream");
    for (const role of COORDINATOR_ROLES) {
      assert.ok(
        marketRoleCount(st, role) >= 2,
        `offseason ${i + 1} keeps ${role} on the desk (have ${marketRoleCount(st, role)})`,
      );
    }
    for (const team of st.teams) {
      if (team.id === user) continue;
      assert.ok(team.coaches?.oc, `${team.abbr} CPU OC is filled`);
    }
  }
  for (const coach of st.coachMarket ?? []) coach.role = "hc";
  const before = st.rngState;
  ensureCoachMarket(st);
  assert.equal(st.rngState, before, "opening the desk does not move the parent stream");
  assert.ok(marketRoleCount(st, "oc") >= 2, "an all-head-coach pool still gains offensive coordinators");
  const ids = (st.coachMarket ?? []).map((c) => c.id).join(",");
  ensureCoachMarket(st);
  assert.equal((st.coachMarket ?? []).map((c) => c.id).join(","), ids, "a second top-up in the same week adds nobody");
  ok("the staff market keeps offensive coordinators");
}

{
  const st = newGame({ seed: 42 });
  const user = st.teams[st.userTeamId];
  assert.equal(emptyHeadCoachFlag(user), null, "a filled head coach chair is not flagged");
  const name = user.coaches!.hc!.name;
  const id = user.coaches!.hc!.id;
  user.coaches!.hc!.yearsRemaining = 1;
  tickCoachContracts(st);
  assert.equal(user.coaches?.hc, undefined, "the user's head coach contract expires");
  assert.ok(
    st.log.some((e) => e.text.includes(`let head coach ${name}'s contract expire`)),
    "the expiry is on the log",
  );
  runCoachCarousel(st);
  const departed =
    (st.coachMarket ?? []).find((c) => c.id === id)
    ?? st.teams.map((t) => t.coaches?.hc).find((c) => c?.id === id);
  assert.equal(departed?.name, name, "the departed head coach keeps the name on the expiry log");
  assert.equal(user.coaches?.hc, undefined, "the carousel leaves the user's head coach chair empty");
  const flag = emptyHeadCoachFlag(user);
  assert.ok(flag, "an empty head coach chair raises a flag");
  assert.equal(flag!.role, "hc");
  assert.equal(flag!.message, "Head coach chair is empty");
  assert.equal(flag!.detail, "Hire a head coach from the market.");
  assert.equal(flag!.href, "/staff");
  assert.equal(staffChairFlags(user)[0]?.role, "hc", "the head coach flag leads the hub list");
  // The hub's decision inbox lists the chair flags through buildActionItems;
  // the flag's own detail carries the hire prompt.
  const hub = readFileSync(new URL("../../app/page.tsx", import.meta.url), "utf8");
  const briefing = readFileSync(new URL("./season/briefing.ts", import.meta.url), "utf8");
  assert.match(hub, /<DecisionInbox/);
  assert.match(hub, /buildActionItems\(state\)/);
  assert.match(briefing, /staffChairFlags\(team\)/);
  const one = staffVacancyItem([emptyHeadCoachFlag(user)!]);
  assert.equal(one?.label, "Head coach chair is empty", "a single empty chair keeps its own wording");
  assert.equal(staffVacancyItem([]), null);
  ok("an empty head coach chair is a hub notice with a hire prompt");
}

// A veteran kicker can hold his technique after his athletic peak. Compare
// identical draws across rulesets, including the next draw after development.
{
  const st = newGame({ seed: 22, economyVersion: 2 });
  const season = (pos: "K" | "P", age: number, economyVersion: 1 | 2) => {
    const p = structuredClone(st.players.find(player => player.pos === pos && player.teamId !== null)!);
    p.peakAge = 27;
    p.age = age;
    const rng = new Rng(42);
    const delta = developPlayer({ ...st, economyVersion }, p, rng, 50);
    assert.ok(p.ovr <= p.pot);
    return { delta, attrs: p.attrs, next: rng.int(0, 1000000) };
  };
  const veteran = season("K", 30, 2);
  const legacy = season("K", 30, 1);
  assert.ok(veteran.attrs.kac > legacy.attrs.kac);
  assert.equal(veteran.attrs.spd, legacy.attrs.spd);
  assert.equal(veteran.next, legacy.next);
  assert.ok(season("K", 36, 2).delta < 0);
  assert.deepEqual(season("K", 24, 2), season("K", 24, 1));
  assert.deepEqual(season("P", 30, 2), season("P", 30, 1));
}

console.log("ok    coaches people layer");

{
  const s = newGame({seed:637,userTeamId:12,economyVersion:2,settings:{difficulty:preset(2)}});
  ensureCoaches(s);
  const user = s.teams[12];
  const dismissed = user.coaches!.stc!;
  const fired = planCoachChange(s,"stc",null).state!;
  const reopened = decodeSave(encodeSave(fired));
  const cash = coachingCash(reopened);
  assert.equal(cash.severance,dismissed.salary);
  assert.equal(planCoachChange(reopened,"stc",dismissed.id).ok,false);
  assert.equal(hireCoach(reopened,12,dismissed.id,"stc").ok,false);
  assert.deepEqual(coachingCash(reopened),cash);
  const pool = coachCandidates(reopened,"stc");
  assert.ok(pool.length && pool.every(p => p.id !== dismissed.id));
  const cheapest = pool.sort((a,b) => a.salary-b.salary)[0];
  assert.ok(planCoachChange(reopened,"stc",cheapest.id).ok);
  const hire = (reverse: boolean) => {
    const copy = structuredClone(s);
    delete copy.teams[0].coaches!.hc;
    if (reverse) copy.coachMarket!.reverse();
    const before = copy.rngState;
    runCoachCarousel(copy);
    assert.equal(copy.rngState,before);
    const p = copy.teams[0].coaches!.hc!;
    assert.equal(p.salary,coachAsk(p,"hc"));
    assert.equal(p.yearsRemaining,p.years);
    assert.equal(p.years,userHireTerm(p,"hc"));
    return p.id;
  };
  assert.equal(hire(false),hire(true));
  for (const side of ["oc","dc"] as const) {
    const copy = structuredClone(s);
    copy.phase = "offseason-recap";
    const coord = copy.teams[12].coaches![side]!;
    coord.yearsRemaining = 1;
    coord.salary = COACH_CONTRACT[side].salaryHi;
    renewCoach(copy,side,coord.id,3,renewalAsk(coord,side,3));
    assert.equal(coord.protectedReview,copy.season);
  }
  const d = s.teams[0];
  user.coaches!.oc!.offense = d.coaches!.dc!.defense = 60;
  assert.equal(coordinatorQualityYards(user,d),0);
  user.coaches!.oc!.offense = 95;
  assert.equal(coordinatorQualityYards(user,d),6 * COORD_YARDS_PER_POINT);
  d.coaches!.dc!.defense = 95;
  assert.equal(coordinatorQualityYards(user,d),0);
  dismissed.offense = 35;
  const price = coachAsk(dismissed,"stc");
  assert.ok(specialTeamsQuality(user) < 0);
  dismissed.offense = 95;
  assert.ok(specialTeamsQuality(user) > 0 && coachAsk(dismissed,"stc") > price);
  ok("franchise staff contracts, interview protection, quality and dismissal after reload");
}
