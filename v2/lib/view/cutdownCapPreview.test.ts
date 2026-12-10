/**
 * Playtest 3 (2026-12-10) M1 and m2.
 *
 * M1: the cutdown review priced "cap space after" on the camp meter (the
 * top-51 count) and missed the 52nd and 53rd contracts, the cuts' dead
 * money and practice-squad stashes. On a tight cap, "Apply and start the
 * season" made the cuts, rolled into the preseason $1.83M over, and left
 * Start the Season disabled. Now the review's figure comes from the same
 * code Start the Season runs (`previewSeasonStart`), so it equals the room
 * the season starts on; a plan that cannot start the season says so and
 * Start the Season never leaves camp into a door it cannot open.
 *
 * m2: players the user released came back on his practice squad at full
 * salary (`stashOrFreeAgent`). A plain Release now clears to free agency;
 * only Place on PS stashes.
 *
 * Repro saves: `test-fixtures/cutdown/playtest3-2026-12-10.jsonl.br`, the
 * playtest's own exports (`saves/`), read through the Saves import path
 * (`readSaveFile`).
 *
 * Run: npx tsx lib/view/cutdownCapPreview.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { newGame } from "../core/newGame";
import { advanceOffseason, userCutdownLegal } from "../core/offseason";
import { applyRestructure, restructurePreview } from "../core/offseason/contracts";
import { preseasonWeeksLeft } from "../core/preseason";
import { advance as advanceSeason } from "../core/season/engine";
import { isActiveRoster, positionCount, practiceSquadCount, rosterCount, rosterIssues, teamCap } from "../core/select";
import { makeContract } from "../core/generate";
import { Rng } from "../core/rng";
import { LEAGUE_MINIMUM, POSITION_MIN, PRESEASON_WEEKS, ROSTER_LIMIT, type GameState, type Player } from "../core/types";
import { readSaveFile } from "../store/save";
import { advanceHubOffseason, previewSeasonStart, seasonStartBlock } from "../store/startSeason";
import { adoptPlannedState, planRosterRepair, type RosterRepairPlan } from "./rosterRepair";
import { hubAdvanceBlock } from "./seasonStartGate";

function ok(label: string) { console.log("ok   ", label); }

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVE = path.join(HERE, "../../test-fixtures/cutdown/playtest3-2026-12-10.jsonl.br");

function loadRepros(): Map<string, string> {
  const buf = zlib.brotliDecompressSync(fs.readFileSync(ARCHIVE), {
    params: { [zlib.constants.BROTLI_DECODER_PARAM_LARGE_WINDOW]: 1 },
  });
  const out = new Map<string, string>();
  for (const line of buf.toString("utf8").split("\n")) {
    if (!line) continue;
    const row = JSON.parse(line) as { label: string; save: string };
    out.set(row.label, row.save);
  }
  return out;
}

function mine(st: GameState): Player[] {
  return st.players.filter((p) => p.teamId === st.userTeamId && !p.retired && !p.prospect);
}

/** Play out the camp's preseason games, the way the hub does before Start the Season. */
function toCampEnd(st: GameState): void {
  let guard = 0;
  while (preseasonWeeksLeft(st) > 0 && guard++ < PRESEASON_WEEKS + 1) advanceOffseason(st, { userCutdown: false });
  assert.equal(preseasonWeeksLeft(st), 0);
  assert.equal(st.phase, "offseason-final");
}

/** Ids the plan releases from the user's club. */
function released(before: GameState, plan: RosterRepairPlan): number[] {
  const uid = before.userTeamId;
  const now = new Map(plan.state.players.map((p) => [p.id, p]));
  return mine(before).filter((p) => now.get(p.id)?.teamId !== uid).map((p) => p.id);
}

/**
 * The Apply path the dialog takes: adopt the plan, then the hub's advance.
 * Returns the advance's message.
 */
function applyAndStart(st: GameState, plan: RosterRepairPlan): string {
  adoptPlannedState(st, plan.state);
  return advanceHubOffseason(st);
}

/** A plan that starts the season: Week 1 on exactly the room it showed, and no cut back on the PS. */
function assertStartsAsPreviewed(st: GameState, label: string): void {
  const uid = st.userTeamId;
  const plan = planRosterRepair(st, "cutdown");
  assert.ok(plan.seasonStart, `${label}: a cutdown plan reads the season-start door`);
  assert.equal(plan.capAfter, plan.seasonStart!.space, `${label}: the after figure is the door's`);
  assert.ok(plan.compliant, `${label}: expected a startable plan (${plan.seasonStart!.block})`);
  const cuts = released(st, plan);
  const psBefore = new Set(mine(st).filter((p) => p.status === "ps").map((p) => p.id));
  applyAndStart(st, plan);
  assert.equal(st.phase, "regular", `${label}: one click to Week 1`);
  assert.equal(st.week, 1);
  assert.equal(teamCap(st, uid).space, plan.capAfter, `${label}: preview equals the room the season starts on`);
  assert.equal(rosterCount(st, uid), plan.seasonStart!.roster);
  assert.ok(teamCap(st, uid).space >= 0, `${label}: under the cap at Week 1`);
  for (const id of cuts) {
    const p = st.players.find((x) => x.id === id)!;
    assert.ok(!(p.teamId === uid && p.status === "ps"), `${label}: released ${p.firstName} ${p.lastName} is not on your PS`);
  }
  for (const p of mine(st).filter((x) => x.status === "ps")) {
    assert.ok(psBefore.has(p.id), `${label}: ${p.firstName} ${p.lastName} was not stashed on your PS by the cutdown`);
  }
}

/**
 * A plan that cannot start the season: the review says so before Apply,
 * and Start the Season leaves him in camp with nothing changed.
 */
function assertBlockedStaysInCamp(st: GameState, label: string): RosterRepairPlan {
  const plan = planRosterRepair(st, "cutdown");
  assert.equal(plan.compliant, false, `${label}: the review flags the plan`);
  assert.ok(plan.seasonStart!.block, `${label}: and names why`);
  assert.equal(plan.capAfter, plan.seasonStart!.space);
  // Start the Season straight from here (the hub never offers it, but a
  // headless or stale click must not strand him either).
  const before = JSON.stringify(st);
  const msg = advanceHubOffseason(st);
  assert.match(msg, /^Season not started\./, `${label}: ${msg}`);
  assert.equal(JSON.stringify(st), before, `${label}: a blocked start changes nothing`);
  assert.equal(st.phase, "offseason-final", `${label}: still in camp`);
  return plan;
}

// --- Repro saves: the 2026 and 2028 camps start on exactly the previewed room.
const repros = loadRepros();
for (const label of ["save-2026-cutdown-ps-stash", "save-2028-cutdown-tight-cap"]) {
  const st = readSaveFile(repros.get(label)!);
  toCampEnd(st);
  assert.ok(!userCutdownLegal(st), `${label}: camp is over 53`);
  // The camp meter is what the old review showed; the full count is what
  // the season-start check reads. Both saves sit on the gap.
  assert.ok(teamCap(st, st.userTeamId).space > teamCap(st, st.userTeamId, true).space, `${label}: top-51 hides contracts`);
  assertStartsAsPreviewed(st, label);
}
ok("repro saves 2026 and 2028: preview = Week 1 cap, no cut stashed back on the PS");

// --- Repro: the 2028 camp on a tighter cap. This is the 2029 shape that got
// stuck: camp meter positive, season-start room negative.
{
  const st = readSaveFile(repros.get("save-2028-cutdown-tight-cap")!);
  toCampEnd(st);
  const uid = st.userTeamId;
  // Charge dead money until the season-start room just goes negative. Dead
  // money also shrinks the carryover the roll banks, so step rather than solve.
  const room = planRosterRepair(st, "cutdown").capAfter;
  const team = st.teams[uid];
  const dead0 = team.deadCap ?? 0;
  let extra = Math.round(room / 2);
  for (let step = 0; step < 40; step++) {
    team.deadCap = dead0 + extra;
    if (planRosterRepair(st, "cutdown").capAfter < 0) break;
    extra += 100_000;
  }
  assert.ok(planRosterRepair(st, "cutdown").capAfter < 0);
  assert.ok(teamCap(st, uid).space >= 0, `camp meter still reads under the cap (${teamCap(st, uid).space})`);
  assert.equal(hubAdvanceBlock("offseason-final", rosterIssues(st, uid)), null, "Start the Season is enabled in camp");
  const plan = assertBlockedStaysInCamp(st, "2028 tight");
  assert.match(plan.seasonStart!.block!, /Over the salary cap by/);
  assert.ok(plan.capAfter < 0);
  ok(`tight 2028 camp: review says ${plan.seasonStart!.block}; Start the Season stays in camp`);

  // "Apply the plan, stay in camp": the cuts land, the phase does not move.
  adoptPlannedState(st, plan.state);
  assert.equal(st.phase, "offseason-final");
  assert.equal(rosterCount(st, uid), ROSTER_LIMIT);
  // The next step the review names: restructure. Then the season starts on the previewed room.
  const big = mine(st)
    .filter((p) => restructurePreview(st, uid, p).ok)
    .sort((a, b) => restructurePreview(st, uid, b).savings - restructurePreview(st, uid, a).savings);
  let guard = 0;
  while (previewSeasonStart(st).block && guard < big.length) {
    assert.equal(applyRestructure(st, uid, big[guard++].id).ok, true);
  }
  assert.equal(previewSeasonStart(st).block, null, "restructures clear the season-start check");
  assertStartsAsPreviewed(st, "2028 tight, restructured");
  ok("tight 2028 camp: apply-and-stay, restructure, then Week 1 on the previewed room");
}

// --- Repro: the save already stuck in the 2030 preseason still has a way out.
{
  const st = readSaveFile(repros.get("save-2030-stuck-preseason-over-cap")!);
  const uid = st.userTeamId;
  assert.equal(st.phase, "preseason");
  assert.match(seasonStartBlock(st) ?? "", /Over the salary cap by \$1\.83M/);
  const big = mine(st)
    .filter((p) => restructurePreview(st, uid, p).ok)
    .sort((a, b) => restructurePreview(st, uid, b).savings - restructurePreview(st, uid, a).savings);
  assert.ok(big.length > 0);
  assert.equal(applyRestructure(st, uid, big[0].id).ok, true);
  assert.equal(seasonStartBlock(st), null, "one restructure clears it");
  advanceSeason(st);
  assert.equal(st.phase, "regular");
  ok("stuck 2030 preseason save: one restructure, then the season starts");
}

// --- m2 on the repro: Cameron King Jr. (cut in the 2026 camp) sat on the
// user's PS at $795K into 2030. The same camp now clears him to free agency.
{
  const st = readSaveFile(repros.get("save-2026-cutdown-ps-stash")!);
  toCampEnd(st);
  const plan = planRosterRepair(st, "cutdown");
  const cuts = released(st, plan);
  assert.ok(cuts.length > 0);
  applyAndStart(st, plan);
  assert.equal(practiceSquadCount(st, st.userTeamId), 0, "no released player on the user's PS");
  for (const id of cuts) {
    const p = st.players.find((x) => x.id === id)!;
    assert.notEqual(p.teamId, st.userTeamId);
  }
  ok(`2026 camp: ${cuts.length} released, none back on the PS`);
}

// --- Seeded camps: several leagues, loose and tight. Every startable plan
// starts on exactly the previewed room; every blocked one stays in camp.
function seededCamp(seed: number, extras: number): GameState {
  const st = newGame({ seed });
  st.phase = "offseason-final";
  st.week = 22;
  st.preseason = { season: st.season + 1, week: PRESEASON_WEEKS, games: [], camp: {}, userPlan: "sit" };
  const uid = st.userTeamId;
  const rng = new Rng(seed);
  // Camp bodies on multi-year minimums: the 52nd+ contracts the top-51 meter skips.
  const street = st.players.filter((p) => p.teamId === null && !p.retired && !p.prospect).sort((a, b) => a.id - b.id);
  for (const p of street.slice(0, extras)) {
    p.teamId = uid;
    delete p.status;
    p.contract = makeContract(rng, LEAGUE_MINIMUM + 50_000, 3, st.season, 0);
  }
  // One practice-squad body already on a deal, as camps carry.
  const ps = street[extras];
  ps.teamId = uid;
  ps.status = "ps";
  ps.contract = makeContract(rng, LEAGUE_MINIMUM, 2, st.season, 0);
  if (extras > 0) assert.ok(rosterCount(st, uid) > ROSTER_LIMIT);
  return st;
}

/**
 * Charge dead money until the season-start room is about `target`. Dead
 * money also shrinks the carryover the roll banks, so the room does not
 * move one for one: secant steps on the real preview.
 */
function tightenTo(st: GameState, target: number): void {
  const team = st.teams[st.userTeamId];
  const dead0 = team.deadCap ?? 0;
  const roomAt = (extra: number) => {
    team.deadCap = dead0 + extra;
    return planRosterRepair(st, "cutdown").capAfter;
  };
  let x0 = 0;
  let y0 = roomAt(x0) - target;
  let x1 = y0;
  let y1 = roomAt(x1) - target;
  for (let i = 0; i < 8 && Math.abs(y1) > 60_000 && y1 !== y0; i++) {
    const x2 = Math.max(0, Math.round(x1 - (y1 * (x1 - x0)) / (y1 - y0)));
    x0 = x1; y0 = y1;
    x1 = x2; y1 = roomAt(x1) - target;
  }
  team.deadCap = dead0 + x1;
  assert.ok(Math.abs(y1) <= 60_000, `tightened to ${target} (off by ${y1})`);
}

let started = 0;
let blocked = 0;
for (const [seed, extras] of [[21, 9], [42, 14], [77, 6], [1234, 20]] as const) {
  // Loose: whatever room the league generated.
  {
    const st = seededCamp(seed, extras);
    const plan = planRosterRepair(st, "cutdown");
    console.log(`  seed ${seed} loose: room ${plan.capAfter}, ${plan.compliant ? "starts" : plan.seasonStart!.block}`);
    if (plan.compliant) { assertStartsAsPreviewed(st, `seed ${seed} loose`); started++; }
    else { assertBlockedStaysInCamp(st, `seed ${seed} loose`); blocked++; }
  }
  // Tight: just under, then just over, the season-start line.
  for (const margin of [250_000, -250_000]) {
    const st = seededCamp(seed, extras);
    tightenTo(st, margin);
    const plan = planRosterRepair(st, "cutdown");
    const label = `seed ${seed} margin ${margin}`;
    console.log(`  ${label}: room ${plan.capAfter}, ${plan.compliant ? "starts" : plan.seasonStart!.block}`);
    if (plan.compliant) { assertStartsAsPreviewed(st, label); started++; }
    else { assertBlockedStaysInCamp(st, label); blocked++; }
  }
}
assert.deepEqual([started, blocked], [8, 4], "loose and just-under camps start; just-over camps stay in camp");
ok(`seeded camps: ${started} started on the previewed room, ${blocked} blocked in camp`);

// --- A legal 53 that only the full count puts over: no cuts to review, but
// the review still opens (PhaseAction: changes or not compliant) and the
// season does not start.
{
  const st = seededCamp(42, 0);
  const uid = st.userTeamId;
  // Cut to exactly 53 by hand, keeping the PS body.
  let guard = 0;
  while (rosterCount(st, uid) > ROSTER_LIMIT && guard++ < 50) {
    const extra = mine(st)
      .filter((p) => isActiveRoster(p) && positionCount(st, uid, p.pos) > POSITION_MIN[p.pos])
      .sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
    extra.teamId = null;
    extra.contract = null;
  }
  assert.ok(userCutdownLegal(st));
  const room = planRosterRepair(st, "cutdown").capAfter;
  st.teams[uid].deadCap = (st.teams[uid].deadCap ?? 0) + room + 400_000;
  const plan = planRosterRepair(st, "cutdown");
  assert.deepEqual(plan.changes, []);
  assert.equal(plan.compliant, false, "a legal 53 over the season-start cap is flagged before Start the Season");
  assertBlockedStaysInCamp(st, "legal 53 over the full count");
  ok("legal 53 over the full count: flagged, and Start the Season stays in camp");
}

console.log("cutdownCapPreview: ok");
