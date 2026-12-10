/**
 * Franchise-tag review dialog: the preview is the outcome.
 *
 * The hub's Tag button used to apply the tag in one click. It now opens the
 * same review dialog as every other contract action: the real writer
 * (`applyFranchiseTag`, coming-year meter) runs on a copy, the dialog shows
 * that copy, and Confirm adopts it.
 *
 * Asserts: preview = post-confirm state = the live writer (rngState
 * included); the tender, its coming-year charge and the room before/after
 * are the tag-window meter's; refusals carry the writer's own reason; the
 * rookie-bill warning appears exactly when the room left is below the bill;
 * previewing never moves the live franchise or its RNG.
 *
 * Run: npx tsx lib/view/tagReview.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { Rng } from "../core/rng";
import { advance } from "../core/season/engine";
import { advanceOffseason, isOffseason } from "../core/offseason";
import {
  applyFranchiseTag, comingYearCapHit, expiringPlayers, extensionAskingApy, franchiseTagSalary,
  projectedRoomAfterRookies, tagWindowCap,
} from "../core/offseason/contracts";
import { GameState } from "../core/types";
import { adoptPlannedState } from "./rosterRepair";
import { pendingMessage, planContractProposal } from "./contractProposal";
import { screenCap } from "./resignStep";
import { rookieBillSigningWarning } from "./rookieBill";

const ok = (msg: string) => console.log(`ok    ${msg}`);
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

function reachTagWindow(st: GameState): void {
  let g = 0;
  while (!isOffseason(st.phase) && g++ < 40) advance(st);
  let o = 0;
  while (st.phase !== "offseason-tag" && o++ < 6) advanceOffseason(st);
  assert.equal(st.phase, "offseason-tag");
}

/** Confirm, the way the dialog does it: adopt the planned copy. */
function confirmed(st: GameState, planned: GameState): GameState {
  const target = structuredClone(st);
  adoptPlannedState(target, planned);
  return target;
}

/** The hub's old one-click write, on a copy. */
function liveTag(st: GameState, playerId: number): { state: GameState; reason?: string; ok: boolean } {
  const s = structuredClone(st);
  const rng = new Rng(s.rngState);
  const r = applyFranchiseTag(s, s.userTeamId, playerId, rng, "comingYear");
  s.rngState = rng.state;
  return { state: s, ok: r.ok, reason: r.reason };
}

/** Move the user's room on the tag-window meter to `target`. */
function setRoom(st: GameState, target: number): void {
  const t = st.teams[st.userTeamId];
  const now = tagWindowCap(st, st.userTeamId).space;
  t.retirementDeadPending = (t.retirementDeadPending ?? 0) + (now - target);
  assert.equal(screenCap(st).space, target);
}

const st = newGame({ seed: 1344531619 });
reachTagWindow(st);
const uid = st.userTeamId;
const candidates = expiringPlayers(st, uid).slice().sort((a, b) => b.ovr - a.ovr || a.id - b.id);
assert.ok(candidates.length >= 2, "need two expiring players");
const before = JSON.stringify(st);
const rngBefore = st.rngState;

// Room the dialog's tests can set without the writer refusing on cap: the
// top expiring player is often unaffordable on a real book.
const base = structuredClone(st);
const p = candidates[0];
const tender = franchiseTagSalary(structuredClone(base), p);
const { bill } = projectedRoomAfterRookies(base);
assert.ok(bill > 0, "the tag window prices a draft class");
setRoom(base, tender + bill + 5_000_000);
const baseBefore = JSON.stringify(base);
const baseRng = base.rngState;

// (1) Preview = post-confirm state = the live writer, rngState included.
{
  const plan = planContractProposal(base, "tag", p.id);
  assert.equal(plan.ok, true, plan.message);
  assert.ok(plan.state && plan.tag);
  const live = liveTag(base, p.id);
  assert.equal(live.ok, true);
  const after = confirmed(base, plan.state);
  assert.deepEqual(plain(after), plain(plan.state), "tag: post-confirm state = the preview");
  assert.deepEqual(plain(after), plain(live.state), "tag: confirm = the hub's old one-click write");
  assert.equal(after.rngState, live.state.rngState, "tag: the RNG draw is the previewed one");
  assert.ok(after.franchiseTags?.some((t) => t.season === after.season && t.teamId === uid && t.playerId === p.id));

  // Figures are the tag-window meter's, read from the tagged copy.
  const tagged = plan.state.players.find((x) => x.id === p.id)!;
  assert.equal(plan.tag.tender, tender, "tender = franchiseTagSalary");
  assert.equal(plan.tag.tender, tagged.contract!.baseSalary[0]);
  assert.equal(plan.tag.charge, comingYearCapHit(plan.state, tagged), "charge = coming-year meter line");
  assert.equal(plan.tag.leagueYear, base.season + 1, "the charge lands in the coming league year");
  assert.equal(plan.roomBefore, tagWindowCap(base, uid).space);
  assert.equal(plan.roomAfter, tagWindowCap(plan.state, uid).space);
  assert.equal(plan.roomBefore - plan.roomAfter, plan.tag.charge, "room drops by exactly the tender's charge");
  assert.equal(plan.tag.consecutive, 1);
  assert.equal(plan.tag.askBefore, extensionAskingApy(base, uid, p));
  assert.equal(plan.tag.askAfter, plan.tag.askBefore, "the tag does not move his asking price");
  assert.equal(plan.rookieWarning, null, "room after still covers the class");
  assert.match(pendingMessage(plan.message), /^Tags .+ — 1yr at \$/, "future tense before Confirm");
  assert.match(plan.message, /is franchise-tagged — 1yr at \$/, "the toast after Confirm");
  ok("tag preview = post-confirm state = live writer; tender, charge and room on the tag-window meter");

  // The club's tag is spent: a second tag is refused with the writer's reason.
  const second = planContractProposal(after, "tag", candidates[1].id);
  assert.equal(second.ok, false);
  assert.equal(second.message, liveTag(after, candidates[1].id).reason);
  assert.match(second.message, /already used its franchise tag/);
  ok("a second tag is refused with the writer's own reason");
}

// (2) Can't afford: the writer's refusal, no plan, nothing moved.
{
  const broke = structuredClone(base);
  setRoom(broke, tender - 1);
  const brokeBefore = JSON.stringify(broke);
  const plan = planContractProposal(broke, "tag", p.id);
  assert.equal(plan.ok, false);
  assert.equal(plan.state, null);
  assert.equal(plan.tag, null);
  assert.equal(plan.rookieWarning, null);
  const live = liveTag(broke, p.id);
  assert.equal(live.ok, false);
  assert.equal(plan.message, live.reason, "refusal = the writer's reason");
  assert.match(plan.message, /^Not enough cap space\. That tender costs \$/);
  assert.equal(JSON.stringify(broke), brokeBefore, "a refused preview leaves the franchise byte-identical");
  ok("can't-afford refusal is the writer's own reason");
}

// (3) Rookie-bill warning: shown when the room left is below the bill, and
// it is the same line the hub's tag row prints.
{
  const tight = structuredClone(base);
  setRoom(tight, tender + Math.floor(bill / 2));
  const plan = planContractProposal(tight, "tag", p.id);
  assert.equal(plan.ok, true, plan.message);
  assert.ok(plan.roomAfter < bill);
  assert.ok(plan.rookieWarning, "warns when room after the tag is below the rookie bill");
  assert.match(plan.rookieWarning!, /your draft class will cost about/);
  assert.equal(plan.rookieWarning, rookieBillSigningWarning(tight, plan.roomBefore, plan.roomAfter));
  const hubRow = rookieBillSigningWarning(tight, screenCap(tight).space, screenCap(tight).space - tender);
  assert.equal(plan.rookieWarning, hubRow, "dialog warning = the hub tag row's warning");

  const roomy = structuredClone(base);
  setRoom(roomy, tender + bill);
  assert.equal(planContractProposal(roomy, "tag", p.id).rookieWarning, null, "no warning when the class is covered");
  ok("rookie-bill warning appears exactly when room after the tag is below the bill");
}

// (4) Previewing never touched the live franchise or its RNG.
assert.equal(JSON.stringify(base), baseBefore, "base franchise untouched by every preview");
assert.equal(base.rngState, baseRng);
{
  const plan = planContractProposal(st, "tag", p.id);
  assert.ok(plan.ok || /Not enough cap space/.test(plan.message), plan.message);
}
assert.equal(JSON.stringify(st), before, "live franchise untouched by previewing");
assert.equal(st.rngState, rngBefore, "live rngState untouched by previewing");
ok("live state and rngState untouched by previewing");

console.log("TAG REVIEW PASSED: preview = outcome, writer refusals, rookie-bill warning, live state untouched");
