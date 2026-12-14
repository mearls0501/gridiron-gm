/**
 * Playtest 2 (2026-12-08) N1: Start the Season's cutdown changed the user's
 * roster behind a bare Confirm (released QB2 Trey Dabney, signed a 50-OVR
 * OG; in 2028 signed 7 players). Now the cutdown is a plan the user reviews
 * and applies; the hub's advance never cuts or signs for him.
 *
 * Also: playtest 1 minor 15 (Start the Season is one step) and playtest 2
 * minor 1 (Auto-fix does not claim compliance it has not reached).
 *
 * Run: npx tsx lib/view/cutdownPlan.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { advanceOffseason, finalizeOffseason, qbCutKeepsBackup, userCutdownLegal } from "../core/offseason";
import { isActiveRoster, positionCount, practiceSquadCount, rosterCount, teamCap } from "../core/select";
import { makeContract } from "../core/generate";
import { Rng } from "../core/rng";
import { LEAGUE_MINIMUM, POSITION_MIN, PRESEASON_WEEKS, ROSTER_LIMIT, type GameState, type Player } from "../core/types";
import { adoptPlannedState, planRosterRepair } from "./rosterRepair";
import { advanceHubOffseason } from "../store/startSeason";
import { autoFixCompliance } from "./seasonStartGate";

function ok(label: string) { console.log("ok   ", label); }

function atCutdownDoor(st: GameState): void {
  st.phase = "offseason-final";
  st.week = 22;
  st.preseason = { season: st.season + 1, week: PRESEASON_WEEKS, games: [], camp: {}, userPlan: "sit" };
}

function mine(st: GameState): Player[] {
  return st.players.filter((p) => p.teamId === st.userTeamId && !p.retired && !p.prospect);
}

function activeIds(st: GameState): number[] {
  return mine(st).filter(isActiveRoster).map((p) => p.id).sort((a, b) => a - b);
}

/** Snapshot of everything the user owns: who, where, and on what deal. */
function userBook(st: GameState): string {
  return JSON.stringify(mine(st).map((p) => [p.id, p.status ?? "", p.contract]).sort((a, b) => (a[0] as number) - (b[0] as number)));
}

/** Exactly 53 active, every position minimum met. */
function legal53(st: GameState): void {
  const uid = st.userTeamId;
  let guard = 0;
  while (rosterCount(st, uid) > ROSTER_LIMIT && guard++ < 100) {
    const extra = mine(st)
      .filter((p) => isActiveRoster(p) && positionCount(st, uid, p.pos) > POSITION_MIN[p.pos])
      .sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
    extra.teamId = null;
    extra.contract = null;
  }
  assert.equal(rosterCount(st, uid), ROSTER_LIMIT);
  assert.ok(userCutdownLegal(st));
}

/** A free agent with a minimum deal, for planting on the user's practice squad. */
function plantPs(st: GameState, n: number): number[] {
  const out: number[] = [];
  const r = new Rng(7);
  for (const p of st.players) {
    if (out.length >= n) break;
    if (p.teamId !== null || p.retired || p.prospect) continue;
    p.teamId = st.userTeamId;
    p.status = "ps";
    p.contract = makeContract(r, LEAGUE_MINIMUM, 1, st.season, 0);
    out.push(p.id);
  }
  assert.equal(out.length, n);
  return out;
}

// --- N1: an illegal roster gets a reviewable plan; nothing moves without Apply.
{
  const st = newGame({ seed: 41 });
  atCutdownDoor(st);
  legal53(st);
  const uid = st.userTeamId;
  // Two OGs gone: 51 active and under the OG minimum.
  const ogs = mine(st).filter((p) => p.pos === "OG" && isActiveRoster(p)).slice(0, 2);
  for (const p of ogs) { p.teamId = null; p.contract = null; }
  assert.equal(userCutdownLegal(st), false);

  const bookBefore = userBook(st);
  const rngBefore = st.rngState;
  const plan = planRosterRepair(st, "cutdown");
  assert.equal(userBook(st), bookBefore, "planning changes nothing");
  assert.equal(st.rngState, rngBefore, "planning does not move the live RNG");
  assert.ok(plan.changes.length > 0, "the plan lists its moves");
  assert.ok(plan.changes.some((c) => /^Sign .*\(OG\)/.test(c)), `plan signs an OG: ${plan.changes.join(" | ")}`);
  assert.ok(plan.changes.every((c) => /cap hit|waivers|IR|practice squad|Rewrite/.test(c)));
  assert.equal(rosterCount(plan.state, uid), ROSTER_LIMIT);
  assert.equal(plan.capBefore, teamCap(st, uid).space);
  // The after figure is the season-start room (playtest 3 M1), not the camp meter.
  assert.ok(plan.seasonStart, "a cutdown plan reads the season-start door");
  assert.equal(plan.capAfter, plan.seasonStart!.space);
  assert.equal(plan.seasonStart!.block, null);
  assert.ok(plan.compliant);
  const again = planRosterRepair(st, "cutdown");
  assert.deepEqual(again.changes, plan.changes, "asking twice gives the same plan");
  ok("illegal roster: a reviewable plan with moves and cap effect; planning changes nothing");

  // Declined: the hub advance does not cut or sign. A short roster cannot
  // start the season, so camp does not close: he stays where he can still
  // fix it, with the reason (playtest 3 M1: never a preseason he cannot leave).
  const declined = structuredClone(st);
  const msg = advanceHubOffseason(declined);
  assert.equal(declined.phase, "offseason-final", "a short roster stays in camp");
  assert.match(msg, /Season not started\. Fix your roster/);
  assert.deepEqual(activeIds(declined), activeIds(st), "no cut or signing without Apply");
  assert.ok(!(declined.ledger ?? []).some((e) => e.c === "cutdown"), "no game cutdown rows");
  ok("declined plan: Start the Season makes no move for him and says why it stopped");

  // Applied: the live roster equals the plan, and the advance keeps it.
  adoptPlannedState(st, plan.state);
  assert.equal(userBook(st), userBook(plan.state), "applying adopts exactly the plan");
  const planned = activeIds(plan.state);
  advanceHubOffseason(st);
  assert.equal(st.phase, "regular", "applied plan: one click to Week 1");
  assert.equal(st.week, 1);
  assert.equal(teamCap(st, uid).space, plan.capAfter, "the season starts on the room the plan showed");
  assert.deepEqual(activeIds(st), planned, "the cutdown does not touch the applied 53");
  ok("applied plan equals the plan, and Start the Season keeps it");
}

// --- Legal roster: nothing happens, practice squad included.
{
  const st = newGame({ seed: 42 });
  atCutdownDoor(st);
  legal53(st);
  const ps = plantPs(st, 2);
  assert.ok(userCutdownLegal(st));
  const plan = planRosterRepair(st, "cutdown");
  assert.deepEqual(plan.changes, [], "a legal 53 needs no plan");
  const active = activeIds(st);
  // Even the headless cutdown (the harness's stand-in for Apply) is a no-op.
  const headless = structuredClone(st);
  finalizeOffseason(headless);
  assert.deepEqual(activeIds(headless), active, "headless cutdown leaves a legal 53 alone");
  for (const id of ps) assert.equal(headless.players.find((p) => p.id === id)!.status, "ps", "practice squad is not folded");
  advanceHubOffseason(st);
  assert.equal(st.phase, "regular", "legal roster: Start the Season is one step");
  assert.deepEqual(activeIds(st), active);
  assert.equal(practiceSquadCount(st, st.userTeamId), 2);
  ok("legal roster: no plan, no move, one step to Week 1");
}

// --- QB floor: the plan prefers a non-QB and never thins the room below 55.
{
  const st = newGame({ seed: 43 });
  atCutdownDoor(st);
  legal53(st);
  const uid = st.userTeamId;
  const qbs = mine(st).filter((p) => p.pos === "QB" && isActiveRoster(p)).sort((a, b) => b.ovr - a.ovr);
  assert.ok(qbs.length >= 2);
  // Starter 80, backup 56, and a 50 third man signed off the street.
  qbs[0].ovr = 80; qbs[1].ovr = 56;
  for (const p of qbs.slice(2)) { p.teamId = null; p.contract = null; }
  const third = st.players.find((p) => p.teamId === null && !p.retired && !p.prospect && p.pos === "QB")!;
  third.teamId = uid; third.ovr = 50; delete third.status;
  third.contract = makeContract(new Rng(3), LEAGUE_MINIMUM, 1, st.season, 0);
  // Two street bodies on the 53 as well: the plan must cut two.
  const qbsBefore = mine(st).filter((p) => p.pos === "QB" && isActiveRoster(p)).length;
  assert.equal(qbsBefore, 3);
  plantPs(st, 2).forEach((id) => { delete st.players.find((p) => p.id === id)!.status; });
  assert.equal(rosterCount(st, uid), ROSTER_LIMIT + 2);

  assert.equal(qbCutKeepsBackup(st, uid, third), true, "cutting the 50 leaves the 56 behind the starter");
  assert.equal(qbCutKeepsBackup(st, uid, qbs[1]), false, "cutting the 56 leaves a 50 backup: under the floor");
  // Hurt backup: he does not count as the healthy man behind the starter.
  qbs[1].injuryWeeks = 2;
  assert.equal(qbCutKeepsBackup(st, uid, third), false, "with the 56 hurt, the 50 is the only healthy backup");
  qbs[1].injuryWeeks = 0;

  const plan = planRosterRepair(st, "cutdown");
  assert.ok(plan.changes.length >= 2, plan.changes.join(" | "));
  assert.ok(!plan.changes.some((c) => /\(QB\)/.test(c) && /^Release/.test(c)), `no QB cut: ${plan.changes.join(" | ")}`);
  const qbsAfter = plan.state.players.filter((p) => p.teamId === uid && p.pos === "QB" && isActiveRoster(p));
  assert.equal(qbsAfter.length, 3, "the QB room is intact");
  ok("cutdown plan prefers a non-QB and keeps the healthy backup at or above 55");
}

// --- Headless runs still reach a legal 53 (the harness applies the plan).
{
  const st = newGame({ seed: 44 });
  atCutdownDoor(st);
  legal53(st);
  const short = mine(st).filter((p) => isActiveRoster(p) && p.pos === "CB").slice(0, 2);
  for (const p of short) { p.teamId = null; p.contract = null; }
  advanceOffseason(st);
  assert.equal(st.phase, "preseason");
  assert.equal(rosterCount(st, st.userTeamId), ROSTER_LIMIT, "headless cutdown fills to 53");
  ok("headless advance still brings the user to 53");
}

// --- Minor 1: Auto-fix names what is still open.
{
  const st = newGame({ seed: 45 });
  st.phase = "regular";
  st.week = 3;
  legal53(st);
  assert.deepEqual(autoFixCompliance(st), { compliant: true, line: "Roster and cap brought back into compliance" });
  const gone = mine(st).filter((p) => isActiveRoster(p)).slice(0, 8);
  for (const p of gone) { p.teamId = null; p.contract = null; }
  const read = autoFixCompliance(st);
  assert.equal(read.compliant, false);
  assert.match(read.line, /Roster still 45\/53: 8 short of 53/);
  assert.doesNotMatch(read.line, /compliance/);
  ok("Auto-fix at 45/53 says the roster is short, not compliant");
}

console.log("cutdownPlan: ok");
