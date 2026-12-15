/**
 * The game must not change the user's roster or cap silently, or against
 * its own preview (playtest 2026-12-06, M1 and M2).
 *
 * M1: Finish the Draft (`enterCampAfterDraft`) fills CPU camps toward 90
 * and leaves the user's roster and cap as the user left them.
 * M2: in the franchise-tag window the Auto-fix preview reads the hub's
 * meter (`screenCap`), and a one-year deal it signs starts next league
 * year instead of landing on the expiring list.
 *
 * Run: npx tsx lib/view/silentRosterCap.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { advanceOffseason, enterCampAfterDraft, enterDraft, simEntireDraft } from "../core/offseason";
import { franchiseCalendar } from "./franchiseCalendar";
import { faPool } from "../core/offseason/freeAgency";
import { POSITIONS } from "../core/types";
import { inviteCampTryouts, expiringPlayers } from "../core/offseason/contracts";
import { Rng } from "../core/rng";
import { formatMoney, rosterCount, teamCap } from "../core/select";
import { ROSTER_LIMIT } from "../core/types";
import { resignStepRows, screenCap } from "./resignStep";
import { adoptPlannedState, planRosterRepair } from "./rosterRepair";

function ok(label: string) { console.log("ok   ", label); }

type State = ReturnType<typeof newGame>;

function userIds(st: State): number[] {
  return st.players.filter((p) => p.teamId === st.userTeamId).map((p) => p.id).sort((a, b) => a - b);
}

/** A tag-window club short of 53, with expiring deals so the two meters differ. */
function tagWindowShort(seed: number): State {
  const st = newGame({ seed });
  st.phase = "offseason-tag";
  st.week = 0;
  const roster = st.players.filter((p) => p.teamId === st.userTeamId && !p.retired && !p.prospect && p.contract);
  // Two expiring veterans: the closing-year meter charges them, the coming-year one does not.
  for (const p of roster.slice(0, 2)) {
    p.contract!.yearsRemaining = 1;
    p.contract!.baseSalary = [p.contract!.baseSalary[0]];
  }
  // Two open spots for Auto-fix to fill.
  for (const p of roster.slice(-2)) {
    p.teamId = null;
    p.contract = null;
  }
  assert.ok(rosterCount(st, st.userTeamId) < ROSTER_LIMIT, "setup: user roster is short");
  assert.notEqual(screenCap(st).space, teamCap(st, st.userTeamId).space, "setup: the two meters differ");
  return st;
}

// M1. Finish the Draft leaves the user's roster and cap untouched; CPU clubs still fill.
{
  const st = newGame({ seed: 42 });
  enterDraft(st);
  simEntireDraft(st);
  const u = st.userTeamId;
  const idsBefore = userIds(st);
  const capBefore = teamCap(st, u).space;
  const logBefore = st.log.length;
  const cpuBefore = new Map(st.teams.map((t) => [t.id, rosterCount(st, t.id)]));

  const rng = new Rng(st.rngState);
  enterCampAfterDraft(st, rng);
  st.rngState = rng.state;

  assert.deepEqual(userIds(st), idsBefore, "camp fill signed or released no one on the user's club");
  assert.equal(teamCap(st, u).space, capBefore, "user cap space unchanged by camp fill");
  const abbr = st.teams[u].abbr;
  const userSignings = st.log.slice(logBefore).filter((e) => e.kind === "transaction" && e.text.startsWith(`${abbr} signed`));
  assert.equal(userSignings.length, 0, "no signing for the user's club");

  let filled = 0;
  for (const t of st.teams) {
    if (t.id === u) continue;
    const n = rosterCount(st, t.id);
    assert.ok(n >= Math.max(ROSTER_LIMIT, cpuBefore.get(t.id)!), `${t.abbr} camp at ${n}`);
    if (n > cpuBefore.get(t.id)!) filled++;
  }
  assert.ok(filled >= 25, `CPU clubs still fill toward 90 (${filled} grew)`);
  ok("Finish the Draft: user roster and cap untouched, CPU camps filled");

  const market = structuredClone(st);
  market.phase = "offseason-fa";
  market.fa = { round: 1, maxRounds: 4, bids: [], complete: false };
  assert.match(franchiseCalendar(market).now, /Wave 1/);
  market.fa.round = 4;
  assert.match(franchiseCalendar(market).now, /Wave 4/);
  market.fa.complete = true;
  assert.match(franchiseCalendar(market).now, /Bidding closed/);
  const camp = structuredClone(st);
  assert.equal(franchiseCalendar(camp).now, "Camp · Game 1");
  const before = faPool(camp).length;
  const count = inviteCampTryouts(camp);
  assert.ok(count > 0);
  assert.equal(faPool(camp).length, before + count);
  for (const pos of POSITIONS) assert.ok(faPool(camp).some(p => p.pos === pos));
  assert.equal(inviteCampTryouts(camp), 0);
  assert.deepEqual(userIds(camp), idsBefore);
  assert.equal(screenCap(camp).space, capBefore);
  assert.equal(camp.rngState, st.rngState);
  ok("one camp tryout class adds every position without spending cap or changing the roster");

  // The camp still runs, and the cutdown still brings the user to a legal 53.
  let guard = 0;
  while (st.phase === "offseason-final" && guard++ < 6) advanceOffseason(st);
  assert.equal(st.phase, "preseason");
  assert.equal(inviteCampTryouts(st), 0);
  assert.equal(rosterCount(st, u), ROSTER_LIMIT, "cutdown still makes the user legal");
  ok("short user camp plays preseason and reaches a legal 53 at cutdown");
}

// M2a. The Auto-fix preview's cap figure is the hub's measure in the tag window.
{
  const st = tagWindowShort(7);
  const plan = planRosterRepair(st, "fix");
  assert.ok(plan.changes.some((c) => c.startsWith("Sign ")), "Auto-fix signs someone");
  const shown = formatMoney(screenCap(plan.state).space);
  assert.ok(plan.summary.includes(`${shown} cap space`), `preview "${plan.summary}" reads the hub meter ${shown}`);
  adoptPlannedState(st, plan.state);
  assert.equal(formatMoney(screenCap(st).space), shown, "hub after Apply equals the preview");
  ok("tag-window Auto-fix preview equals the hub cap figure, before and after Apply");
}

// M2b. A player Auto-fix (hub) or Auto-fill (roster) signs in the tag window
// is not on that off-season's expiring list, and is still under contract
// once the window closes. Auto-fill signs one-year minimums, the deals the
// playtest saw walk.
for (const mode of ["fix", "fill"] as const) {
  const st = tagWindowShort(11);
  const before = new Set(userIds(st));
  const walkBefore = resignStepRows(st).length;
  const plan = planRosterRepair(st, mode);
  adoptPlannedState(st, plan.state);
  const signed = st.players.filter((p) => p.teamId === st.userTeamId && !before.has(p.id));
  assert.ok(signed.length > 0, `${mode}: signed someone`);
  if (mode === "fill") assert.ok(signed.every((p) => p.contract?.years === 1), "fill: one-year minimums");
  const expiring = new Set(expiringPlayers(st, st.userTeamId).map((p) => p.id));
  for (const p of signed) {
    assert.ok(!expiring.has(p.id), `${mode}: ${p.firstName} ${p.lastName} signed in the tag window is not expiring`);
  }
  assert.equal(resignStepRows(st).length, walkBefore, `${mode}: the will-walk count does not grow`);

  // Closing the window runs the roll: he is still under contract for the new league year.
  advanceOffseason(st);
  assert.equal(st.phase, "offseason-fa");
  for (const p of signed) {
    assert.equal(p.teamId, st.userTeamId, `${mode}: ${p.lastName} survives FA open`);
    assert.equal(p.contract?.yearsRemaining, p.contract?.years, `${mode}: ${p.lastName} keeps his full term`);
    assert.ok(!p.contract?.startsNextLeagueYear);
  }
  ok(`tag-window ${mode === "fix" ? "Auto-fix" : "Auto-fill"} signings start next league year and do not walk`);
}
