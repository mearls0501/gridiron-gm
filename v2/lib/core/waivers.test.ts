/**
 * Regression: cuts hit waivers before FA or the cutter's practice squad.
 *
 * Design doc Part 5: everyone cut passes through waivers before you can
 * stash him. Claim order is inverse standings. Missing state.waivers =
 * nobody on the wire.
 *
 * Run: npx tsx lib/core/waivers.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { makeContract } from "./generate";
import { cutPlayer, expireContracts, reconcileRoster } from "./offseason/contracts";
import { accruedSeasons, designateIr, elevateFromPs, isPracticeSquadContract, placeOnPs, practiceSquadContract, practiceSquadEligible, practiceSquadVeteran } from "./rosterStatus";
import { Rng } from "./rng";
import { capHit, deadMoney, freeAgents, isOnWaivers, practiceSquadCount, remainingBonusProration, rosterCount, teamCap } from "./select";
import { LEAGUE_MINIMUM, Player, PRACTICE_SQUAD_LIMIT, PRACTICE_SQUAD_SALARY, PRACTICE_SQUAD_VETERAN_SALARY, PRACTICE_SQUAD_VETERAN_SLOTS, ROSTER_LIMIT } from "./types";
import { startRegularSeason } from "./season/engine";
import { enterCampAfterDraft, enterDraft, finalizeOffseason, simEntireDraft } from "./offseason";
import {
  resolvePreseasonClaims, resolveWaivers, settleWaivers, submitWaiverClaim, waiveToPracticeSquad, waiverPriority, waiverWire, withdrawWaiverClaim,
} from "./waivers";

/** The squad rate a man is owed: veteran floor with 3+ accrued seasons. */
function squadRate(p: Player): number {
  return practiceSquadVeteran(p) ? PRACTICE_SQUAD_VETERAN_SALARY : PRACTICE_SQUAD_SALARY;
}

function capHitOf(p: Player): number {
  return capHit(p.contract);
}

function clubPlayers(st: ReturnType<typeof newGame>, teamId: number) {
  return st.players.filter((p) => p.teamId === teamId && !p.retired && !p.prospect);
}

function weakest(st: ReturnType<typeof newGame>, teamId: number) {
  return clubPlayers(st, teamId)
    .filter((p) => !p.status)
    .sort((a, b) => a.ovr - b.ovr)[0];
}

/** Below replacement at WR, no upside. Clubs will not dump a surplus WR for him. */
function makeUnclaimable(p: Player): void {
  p.pos = "WR";
  p.ovr = 20;
  p.pot = 20;
  p.ceiling = 20;
  p.age = 29;
  p.draftedRound = null;
}

// Cut → on waivers, not FA. The bonus books on the waiving club now and leaves
// the contract; base and guarantee stay on it. Old saves missing the list load.
{
  const st = newGame({ seed: 1 });
  assert.ok(!("waivers" in st) || st.waivers === undefined);
  const raw = JSON.parse(JSON.stringify(st)) as typeof st;
  assert.ok(!("waivers" in raw) || raw.waivers === undefined);
  assert.equal(waiverWire(raw).length, 0);

  const p = weakest(st, st.userTeamId);
  const contract = p.contract;
  assert.ok(contract);
  const beforeDead = st.teams[st.userTeamId].deadCap ?? 0;
  const bonus = Math.round(remainingBonusProration(contract));
  const cut = cutPlayer(st, p.id);
  assert.equal(cut.ok, true, cut.reason ?? "cut");
  assert.equal(p.teamId, null);
  assert.equal(p.status, undefined);
  assert.deepEqual(p.contract!.baseSalary, contract!.baseSalary);
  assert.equal(p.contract!.guaranteedYears, contract!.guaranteedYears);
  assert.equal(remainingBonusProration(p.contract), 0, "the bonus left the contract");
  assert.equal(isOnWaivers(st, p.id), true);
  assert.equal(freeAgents(st).some((x) => x.id === p.id), false);
  assert.equal(st.teams[st.userTeamId].deadCap ?? 0, beforeDead + bonus, "the bonus books at the cut");
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT - 1);
  assert.equal((st.waivers ?? []).some((w) => w.playerId === p.id && w.originalTeamId === st.userTeamId && w.bookedAtCut), true);

  const trip = JSON.parse(JSON.stringify(st)) as typeof st;
  assert.equal(trip.waivers?.length, 1);
  assert.equal(isOnWaivers(trip, p.id), true);
}

// Place on PS from the roster is the same waive — he does not skip to PS.
{
  const st = newGame({ seed: 2 });
  const p = weakest(st, st.userTeamId);
  const cut = cutPlayer(st, p.id);
  assert.equal(cut.ok, true);
  assert.notEqual(p.status, "ps");
  assert.equal(isOnWaivers(st, p.id), true);
  assert.equal(practiceSquadCount(st, st.userTeamId), 0);
}

// Unclaimed at window close: the user's Place on PS stashes him if under 16.
{
  const st = newGame({ seed: 3 });
  const p = weakest(st, st.userTeamId);
  makeUnclaimable(p);
  const cut = waiveToPracticeSquad(st, p.id);
  assert.equal(cut.ok, true);
  assert.equal(st.waivers?.find((w) => w.playerId === p.id)?.stash, true);
  resolveWaivers(st);
  assert.equal(isOnWaivers(st, p.id), false);
  assert.equal(p.status, "ps", `unclaimed stash; landed team=${p.teamId} status=${p.status}`);
  assert.equal(p.teamId, st.userTeamId);
  assert.ok(p.contract);
  assert.equal(practiceSquadCount(st, st.userTeamId), 1);
  assert.equal(st.waivers, undefined);
  // Playtest 3: he signs a practice-squad deal, not his old contract.
  assert.equal(isPracticeSquadContract(p.contract), true);
  assert.deepEqual(p.contract!.baseSalary, [squadRate(p)]);
  assert.equal(p.contract!.signingBonus, 0);
  assert.equal(p.contract!.guaranteedYears, 0);
}

// Playtest 3: a stash releases the old deal. Its bonus booked at the waive;
// the guarantee left on it books when he clears, the same as a release; the
// squad deal is all that stays on the cap. Elevation is an active deal at
// the league minimum.
{
  const st = newGame({ seed: 3 });
  const p = weakest(st, st.userTeamId);
  makeUnclaimable(p);
  p.contract = { years: 3, yearsRemaining: 3, baseSalary: [2_000_000, 2_100_000, 2_200_000], signingBonus: 900_000,
    bonusProrationYears: 3, signedSeason: st.season, guaranteedYears: 1, apy: 2_400_000 };
  const before = st.teams[st.userTeamId].deadCap ?? 0;
  assert.equal(waiveToPracticeSquad(st, p.id).ok, true);
  assert.equal(st.teams[st.userTeamId].deadCap, before + 900_000, "bonus at the waive");
  resolveWaivers(st);
  assert.equal(p.status, "ps");
  assert.equal(st.teams[st.userTeamId].deadCap, before + 900_000 + 2_000_000, "the guaranteed year at the clear");
  assert.equal(teamCap(st, st.userTeamId).committed - (st.teams[st.userTeamId].deadCap ?? 0)
    - clubPlayers(st, st.userTeamId).filter((x) => x.id !== p.id).reduce((a, x) => a + capHitOf(x), 0),
    squadRate(p), "only the squad deal is on his line");
  const n = rosterCount(st, st.userTeamId);
  assert.equal(n, ROSTER_LIMIT - 1);
  assert.equal(elevateFromPs(st, p.id).ok, true);
  assert.equal(p.status, undefined);
  assert.deepEqual(p.contract!.baseSalary, [LEAGUE_MINIMUM], "on the 53 he is paid at least the minimum");
  assert.equal(isPracticeSquadContract(p.contract), false);
}

// Playtest 3 m2: a player the user releases is not stashed back on his
// practice squad at full salary. Unclaimed, he is a free agent.
{
  const st = newGame({ seed: 3 });
  const p = weakest(st, st.userTeamId);
  makeUnclaimable(p);
  assert.equal(cutPlayer(st, p.id).ok, true);
  assert.equal(st.waivers?.find((w) => w.playerId === p.id)?.stash, undefined);
  resolveWaivers(st);
  assert.equal(isOnWaivers(st, p.id), false);
  assert.equal(p.teamId, null, "released and unclaimed: a free agent");
  assert.equal(p.contract, null);
  assert.equal(practiceSquadCount(st, st.userTeamId), 0);
}

// CPU clubs still stash their own unclaimed cuts (waiver-clearing design, unchanged).
{
  const st = newGame({ seed: 3 });
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const p = weakest(st, cpu);
  makeUnclaimable(p);
  assert.equal(cutPlayer(st, p.id).ok, true);
  resolveWaivers(st);
  assert.equal(p.status, "ps", `CPU stash; landed team=${p.teamId} status=${p.status}`);
  assert.equal(p.teamId, cpu);
  assert.deepEqual(p.contract!.baseSalary, [squadRate(p)], "a CPU stash is a practice-squad deal too");
}

// Claim moves him to the claiming club's 53 with base and guarantee; the bonus
// stayed with the waiving club (CBA Art. 13 §6(b)(ii)). No cash fee.
{
  const st = newGame({ seed: 4 });
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const p = weakest(st, cpuId);
  makeUnclaimable(p);
  const kept = p.contract;
  assert.ok(kept);
  assert.equal(cutPlayer(st, p.id).ok, true);

  const slot = weakest(st, st.userTeamId);
  slot.injuryWeeks = 10;
  assert.equal(designateIr(st, slot.id).ok, true);
  assert.ok(rosterCount(st, st.userTeamId) < ROSTER_LIMIT);

  const claim = submitWaiverClaim(st, p.id);
  assert.equal(claim.ok, true, claim.reason ?? "claim");
  resolveWaivers(st);
  assert.equal(p.teamId, st.userTeamId);
  assert.equal(p.status, undefined);
  assert.deepEqual(p.contract!.baseSalary, kept!.baseSalary);
  assert.equal(p.contract!.guaranteedYears, kept!.guaranteedYears);
  assert.equal(remainingBonusProration(p.contract), 0, "no bonus travels with a claim");
  assert.equal(isOnWaivers(st, p.id), false);
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);
}

// Original club cannot claim its own waived player. Withdraw works.
{
  const st = newGame({ seed: 5 });
  const p = weakest(st, st.userTeamId);
  assert.equal(cutPlayer(st, p.id).ok, true);
  const own = submitWaiverClaim(st, p.id);
  assert.equal(own.ok, false);
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const q = weakest(st, cpuId);
  makeUnclaimable(q);
  assert.equal(cutPlayer(st, q.id).ok, true);
  const slot = weakest(st, st.userTeamId);
  slot.injuryWeeks = 10;
  designateIr(st, slot.id);
  assert.equal(submitWaiverClaim(st, q.id).ok, true);
  assert.equal(withdrawWaiverClaim(st, q.id).ok, true);
  resolveWaivers(st);
  assert.notEqual(q.teamId, st.userTeamId);
}

// Unclaimed and PS full → FA. The bonus booked at the waive; the guarantee at the clear.
{
  const st = newGame({ seed: 6 });
  const extras = clubPlayers(st, st.userTeamId).filter((p) => !p.status);
  for (let i = 0; i < PRACTICE_SQUAD_LIMIT; i++) {
    extras[i].ovr = 80;
    assert.equal(placeOnPs(st, extras[i].id).ok, true);
  }
  assert.equal(practiceSquadCount(st, st.userTeamId), PRACTICE_SQUAD_LIMIT);
  const p = extras[PRACTICE_SQUAD_LIMIT];
  makeUnclaimable(p);
  const beforeDead = st.teams[st.userTeamId].deadCap ?? 0;
  const owed = deadMoney(p.contract);
  const bonus = Math.round(remainingBonusProration(p.contract));
  assert.equal(cutPlayer(st, p.id).ok, true);
  assert.ok(p.contract);
  assert.equal(st.teams[st.userTeamId].deadCap ?? 0, beforeDead + bonus);
  resolveWaivers(st);
  assert.equal(p.teamId, null);
  assert.equal(p.contract, null);
  assert.equal(isOnWaivers(st, p.id), false);
  assert.ok(freeAgents(st).some((x) => x.id === p.id));
  assert.ok(Math.abs((st.teams[st.userTeamId].deadCap ?? 0) - (beforeDead + owed)) <= 2, "bonus + guarantee = deadMoney at the cut");
}

// Inverse standings: worse record claims first. CPU with a slot takes him.
{
  const st = newGame({ seed: 7 });
  st.phase = "regular";
  st.week = 8;
  const user = weakest(st, st.userTeamId);
  user.ovr = 88;
  const kept = user.contract;
  assert.equal(cutPlayer(st, user.id).ok, true);

  const order = waiverPriority(st);
  const firstCpu = order.find((id) => id !== st.userTeamId);
  assert.ok(firstCpu !== undefined);
  const hole = weakest(st, firstCpu);
  hole.injuryWeeks = 10;
  designateIr(st, hole.id);
  resolveWaivers(st);
  assert.equal(user.teamId, firstCpu);
  assert.deepEqual(user.contract!.baseSalary, kept!.baseSalary);
}

// Cutdown extras go to waivers, not straight to PS or FA. Resolve sends the
// user's unclaimed leftovers to free agency, not his PS (playtest 3 m2).
// Active 53 stays locked.
{
  const st = newGame({ seed: 8 });
  st.phase = "offseason-final";
  const fas = st.players
    .filter((p) => p.teamId === null && !p.retired && !p.prospect)
    .sort((a, b) => a.ovr - b.ovr);
  const rng = new Rng(st.rngState);
  for (let i = 0; i < 5; i++) {
    fas[i].teamId = st.userTeamId;
    makeUnclaimable(fas[i]);
    fas[i].contract = makeContract(rng, LEAGUE_MINIMUM, 1, st.season, 0);
  }
  assert.equal(rosterCount(st, st.userTeamId), 58);
  reconcileRoster(st, st.userTeamId, rng, ROSTER_LIMIT, true);
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);
  assert.equal(practiceSquadCount(st, st.userTeamId), 0);
  const waived = (st.waivers ?? []).filter((w) => w.originalTeamId === st.userTeamId);
  assert.equal(waived.length, 5);
  for (const w of waived) {
    assert.equal(isOnWaivers(st, w.playerId), true);
    assert.equal(freeAgents(st).some((x) => x.id === w.playerId), false);
  }
  resolveWaivers(st);
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT);
  assert.equal(practiceSquadCount(st, st.userTeamId), 0, "released extras are not stashed on his PS");
  for (const w of waived) assert.ok(freeAgents(st).some((x) => x.id === w.playerId), "unclaimed: a free agent");
  st.rngState = rng.state;
}

// startRegularSeason closes the window (preseason leftovers).
{
  const st = newGame({ seed: 9 });
  st.phase = "preseason";
  const p = weakest(st, st.userTeamId);
  makeUnclaimable(p);
  assert.equal(waiveToPracticeSquad(st, p.id).ok, true);
  startRegularSeason(st);
  assert.equal(p.status, "ps");
  assert.equal(p.teamId, st.userTeamId);
  assert.equal(st.waivers, undefined);
}

// A club that cuts to make a claim slot puts that man on the NEXT window.
// One resolve leaves him; settle closes the chain.
{
  const st = newGame({ seed: 10 });
  st.phase = "regular";
  st.week = 8;
  const p = weakest(st, st.userTeamId);
  p.pos = "WR";
  p.ovr = 92;
  p.pot = 92;
  p.ceiling = 92;
  assert.equal(cutPlayer(st, p.id).ok, true);
  resolveWaivers(st);
  assert.ok(p.teamId !== null && p.teamId !== st.userTeamId, "CPU claims the stud");
  assert.ok((st.waivers ?? []).length >= 1, "claim-cut sits on the next window");
  assert.equal((st.waivers ?? []).some((w) => w.playerId === p.id), false);
  settleWaivers(st);
  assert.equal(st.waivers, undefined);
}

// A full club claiming a man releases one whose deal has no signing bonus
// left. It does not pull a bonus forward to swap bodies off the wire.
{
  const st = newGame({ seed: 10 });
  st.phase = "regular";
  st.week = 8;
  const cpuId = waiverPriority(st).find((id) => id !== st.userTeamId)!;
  const wrs = clubPlayers(st, cpuId).filter((x) => x.pos === "WR" && !x.status).sort((a, b) => a.ovr - b.ovr);
  assert.ok(wrs.length >= 4);
  // Everybody in the room carries a bonus except the second-worst.
  for (const w of wrs) w.contract = makeContract(new Rng(1), 3_000_000, 3, st.season, 0);
  const free = wrs[1];
  free.contract = makeContract(new Rng(1), LEAGUE_MINIMUM, 1, st.season, 0);
  assert.ok(remainingBonusProration(wrs[0].contract) > 0);
  assert.equal(remainingBonusProration(free.contract), 0);
  const deadBefore = st.teams[cpuId].deadCap ?? 0;

  const p = weakest(st, st.userTeamId);
  p.pos = "WR";
  p.ovr = 92;
  p.pot = 92;
  p.ceiling = 92;
  assert.equal(cutPlayer(st, p.id).ok, true);
  resolveWaivers(st);
  assert.equal(p.teamId, cpuId, "the first club in the order claims him");
  assert.equal(free.teamId, null, "the man with no bonus made the room");
  assert.equal(wrs[0].teamId, cpuId, "the worst man kept his place; his bonus stayed spread");
  assert.equal(st.teams[cpuId].deadCap ?? 0, deadBefore, "the claim accelerated nothing");
}

// Headless draft + camp fill + Start the Season: extras hit waivers first,
// then the claim-cut chain settles so the desk is not the whole dump.
{
  const st = newGame({ seed: 42 });
  enterDraft(st);
  simEntireDraft(st);
  const rng = new Rng(st.rngState);
  enterCampAfterDraft(st, rng);
  st.rngState = rng.state;
  const extras = st.teams.reduce((n, t) => n + Math.max(0, rosterCount(st, t.id) - ROSTER_LIMIT), 0);
  assert.ok(extras > 200, `camp dump too small: extras=${extras}`);
  const logAt = st.log.length;
  finalizeOffseason(st);
  const waived = st.log.slice(logAt).filter((e) => e.text.includes(" waived ")).length;
  assert.ok(waived >= extras, `extras must hit waivers; waived=${waived} extras=${extras}`);
  assert.equal(st.phase, "preseason");
  for (const t of st.teams) {
    assert.equal(rosterCount(st, t.id), ROSTER_LIMIT, `${t.abbr} after cutdown`);
  }
  const wire = st.waivers?.length ?? 0;
  assert.ok(wire < 120, `Start the Season must settle the claim chain; wire=${wire}`);
  for (const t of st.teams) {
    assert.ok(teamCap(st, t.id).space >= 0, `${t.abbr} over cap after settle`);
  }
  let ps = 0;
  for (const t of st.teams) ps += practiceSquadCount(st, t.id);
  assert.ok(ps > 0, "unclaimed extras may PS-stash");
  startRegularSeason(st);
  assert.ok((st.waivers?.length ?? 0) < 120, `season-start wire=${st.waivers?.length ?? 0}`);
}

console.log("waivers: ok");

// Preseason: resolve the user's pending claims before the start gate, with
// no calendar or RNG movement, and never past the user's cap.
{
  const st = newGame({ seed: 161026 });
  assert.equal(st.phase, "preseason");
  const rng = st.rngState;
  const cpuId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const incoming = clubPlayers(st, cpuId).slice(0, 2);
  for (const p of incoming) {
    makeUnclaimable(p);
    p.contract = makeContract(new Rng(22), LEAGUE_MINIMUM, 1, st.season, 0);
    assert.equal(cutPlayer(st, p.id).ok, true);
  }
  for (const p of clubPlayers(st, st.userTeamId).slice(0, 2)) {
    p.status = "ir";
    p.injuryWeeks = 6;
  }
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT - 2);
  for (const p of incoming) assert.equal(submitWaiverClaim(st, p.id).ok, true);

  const trip = JSON.parse(JSON.stringify(st)) as typeof st;
  const result = resolvePreseasonClaims(trip);
  assert.equal(result.ok, true);
  assert.equal(result.outcomes.length, 2);
  assert.ok(result.outcomes.every((s) => /awarded to your active/.test(s)), result.outcomes.join(" | "));
  assert.equal(rosterCount(trip, trip.userTeamId), ROSTER_LIMIT);
  assert.equal(trip.phase, "preseason");
  assert.equal(trip.week, 0);
  assert.equal(trip.rngState, rng);
  const settled = JSON.stringify(trip);
  assert.equal(resolvePreseasonClaims(trip).ok, false, "nothing left to resolve");
  assert.equal(JSON.stringify(trip), settled);
  startRegularSeason(trip);
  assert.equal(trip.phase, "regular");
  assert.equal(trip.week, 1);

  // Carried cap room is real spending room for a claim, as for a signing.
  const carried = JSON.parse(JSON.stringify(st)) as typeof st;
  const carryTeam = carried.teams[carried.userTeamId];
  carryTeam.capCarryover = 0;
  carryTeam.deadCap = (carryTeam.deadCap ?? 0) + teamCap(carried, carried.userTeamId).space + LEAGUE_MINIMUM;
  carryTeam.capCarryover = LEAGUE_MINIMUM * 4;
  assert.ok(teamCap(carried, carried.userTeamId).space > 0);
  const withRoom = resolvePreseasonClaims(carried);
  assert.ok(withRoom.outcomes.every((line) => /awarded to your active/.test(line)), withRoom.outcomes.join(" | "));
  assert.ok(teamCap(carried, carried.userTeamId).space >= 0);

  // One claim too expensive: the other still lands.
  const mixed = JSON.parse(JSON.stringify(st)) as typeof st;
  mixed.players.find((p) => p.id === incoming[1].id)!.contract = makeContract(new Rng(23), 1e9, 1, st.season, 0);
  const partial = resolvePreseasonClaims(mixed);
  assert.equal(partial.outcomes.filter((line) => /awarded to your active/.test(line)).length, 1);
  assert.equal(rosterCount(mixed, mixed.userTeamId), ROSTER_LIMIT - 1);
  assert.equal(mixed.rngState, rng);

  // One open slot for two claims.
  const oneSlot = JSON.parse(JSON.stringify(st)) as typeof st;
  const reserved = oneSlot.players.find((p) => p.teamId === oneSlot.userTeamId && p.status === "ir")!;
  delete reserved.status;
  const crowded = resolvePreseasonClaims(oneSlot);
  assert.equal(rosterCount(oneSlot, oneSlot.userTeamId), ROSTER_LIMIT);
  assert.ok(crowded.outcomes.some((line) => /no open roster slot/.test(line)), crowded.outcomes.join(" | "));

  // Neither contract fits: no award, no spending past the cap, no auto-fill.
  for (const p of incoming) {
    st.players.find((x) => x.id === p.id)!.contract = makeContract(new Rng(23), 1e9, 1, st.season, 0);
  }
  const capBefore = teamCap(st, st.userTeamId).space;
  const rejected = resolvePreseasonClaims(st);
  assert.equal(rejected.ok, true);
  assert.ok(rejected.outcomes.every((s) => /did not fit/.test(s)), rejected.outcomes.join(" | "));
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT - 2);
  assert.ok(teamCap(st, st.userTeamId).space >= capBefore);
  assert.equal(st.phase, "preseason");
  assert.equal(st.rngState, rng);
  console.log("ok    waivers — preseason claims resolve early, within the user's cap");
}

// Playtest 3: moving a squad man up pays him the minimum, and that has to fit.
{
  const st = newGame({ seed: 5 });
  const p = weakest(st, st.userTeamId);
  makeUnclaimable(p);
  assert.equal(waiveToPracticeSquad(st, p.id).ok, true);
  resolveWaivers(st);
  assert.equal(p.status, "ps");
  const room = teamCap(st, st.userTeamId).space;
  st.teams[st.userTeamId].deadCap = (st.teams[st.userTeamId].deadCap ?? 0) + room - 100_000;
  const r = elevateFromPs(st, p.id);
  assert.equal(r.ok, false, "no room for the minimum");
  assert.equal(p.status, "ps");
  st.teams[st.userTeamId].deadCap = (st.teams[st.userTeamId].deadCap ?? 0) - room;
  assert.equal(elevateFromPs(st, p.id).ok, true);
  assert.ok(teamCap(st, st.userTeamId).space >= 0);
  console.log("ok    elevation needs room for the league minimum");
}

// Playtest 3 round 2: squad eligibility is the CBA's (Article 33): 2 or fewer
// accrued seasons, or one of 6 veterans per club, who are paid the veteran floor.
{
  const st = newGame({ seed: 6 });
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const young = weakest(st, cpu);
  young.draftClassSeason = st.season - 1; young.stats = []; young.yearsPro = 1;
  assert.equal(accruedSeasons(young), 0);
  assert.equal(practiceSquadEligible(st, young, cpu), true);
  assert.equal(practiceSquadContract(st, young).baseSalary[0], PRACTICE_SQUAD_SALARY);
  const vet = clubPlayers(st, cpu).find((p) => p.id !== young.id && !p.status)!;
  vet.draftClassSeason = undefined as unknown as number; vet.stats = []; vet.yearsPro = 6;
  assert.equal(accruedSeasons(vet), 6, "a generated veteran's years before he was on file count");
  assert.equal(practiceSquadContract(st, vet).baseSalary[0], PRACTICE_SQUAD_VETERAN_SALARY);
  const vets = clubPlayers(st, cpu).filter((p) => p.id !== young.id && p.id !== vet.id).slice(0, PRACTICE_SQUAD_VETERAN_SLOTS);
  for (const p of vets) { p.status = "ps"; p.draftClassSeason = undefined as unknown as number; p.stats = []; p.yearsPro = 5; }
  assert.equal(practiceSquadEligible(st, vet, cpu), false, "the seventh veteran is not eligible");
  assert.equal(practiceSquadEligible(st, young, cpu), true, "a young man still is");
  console.log("ok    practice-squad eligibility follows accrued seasons and the veteran cap");
}

// Round 2: a CPU club keeps a drafted man inside his rookie window from its
// squad on a reserve/future deal; an undrafted squad man walks at expiry.
{
  const st = newGame({ seed: 8 });
  const cpu = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const [a, b] = clubPlayers(st, cpu).filter((p) => !p.status).slice(0, 2);
  for (const p of [a, b]) { p.status = "ps"; p.contract = practiceSquadContract(st, p); }
  a.draftedRound = 6; a.draftClassSeason = st.season - 1;
  b.draftedRound = null;
  expireContracts(st);
  assert.equal(a.teamId, cpu, "the drafted squad man stays");
  assert.equal(a.status, undefined, "on a futures deal, back in camp");
  assert.deepEqual(a.contract!.baseSalary, [LEAGUE_MINIMUM]);
  assert.equal(b.teamId, null, "the undrafted squad man walks");
  console.log("ok    reserve/future deals keep a CPU club's drafted squad men");
}

// A full CPU roster can improve its only kicker at cutdown without
// sacrificing a second position, accepting an injury or exceeding the cap.
for (const scenario of ["upgrade", "hurt", "expensive", "less accurate"]) {
  const st = newGame({ seed: 777, economyVersion: 2 });
  const club = waiverPriority(st).find(id => id !== st.userTeamId)!;
  const kicker = (id: number) => clubPlayers(st, id).find(p => p.pos === "K")!;
  const out = kicker(club);
  const incoming = kicker(st.userTeamId);
  out.ovr = 55;
  out.attrs.kac = 60;
  out.contract = makeContract(new Rng(1), LEAGUE_MINIMUM, 1, st.season, 0);
  incoming.ovr = 90;
  incoming.attrs.kac = scenario === "less accurate" ? 58 : 88;
  incoming.injuryWeeks = scenario === "hurt" ? 2 : 0;
  incoming.contract = makeContract(new Rng(2), scenario === "expensive" ? 1e9 : LEAGUE_MINIMUM, 1, st.season, 0);
  assert.ok(cutPlayer(st, incoming.id).ok);
  resolveWaivers(st);
  assert.equal(kicker(club).id, scenario === "upgrade" ? incoming.id : out.id, scenario);
  assert.equal(rosterCount(st, club), ROSTER_LIMIT);
  assert.ok(teamCap(st, club, true).space >= 0);
}
