/**
 * Playtest 3 (2026-12-10) minor findings m1, m5 and m7.
 *
 * m1: the in-season free-agent refusal quoted his asking price, rounded
 *     ("wants at least $9.1M") while $8.35M was accepted. The message now
 *     quotes the floor the check uses (`minimumAcceptableApy`), rounded up,
 *     and offering the quoted figure is always accepted.
 * m5: Auto-fix filled a camp to 90 and the cutdown kept 7 QBs (it cut every
 *     non-quarterback surplus first). Fill and fix now stop at 53, and the
 *     reviewed cutdown cuts over-stocked positions first. The headless
 *     cutdown (`finalizeOffseason`) does not take that path.
 * m7: every button whose click the read-only guard refuses is marked
 *     `writes` (disabled in a read-only tab). Static check here; the two-tab
 *     browser check is in scripts/e2e.mjs.
 *
 * Run: npx tsx lib/view/playtest3Minor.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { newGame } from "../core/newGame";
import { makeContract, makePlayer } from "../core/generate";
import { Rng } from "../core/rng";
import {
  FA_ASKING_FLOOR, askingPrice, cutPlayer, formatFloor, minimumAcceptableApy, reconcileRoster, signPlayer,
} from "../core/offseason/contracts";
import { runUserCutdown } from "../core/offseason";
import { isActiveRoster, positionCount, rosterCount } from "../core/select";
import {
  CAMP_ROSTER_LIMIT, LEAGUE_MINIMUM, POSITIONS, POSITION_ACTIVE_MAX, POSITION_MIN, POSITION_TARGET, PRESEASON_WEEKS,
  ROSTER_LIMIT,
  type GameState, type Player,
} from "../core/types";
import { adoptPlannedState, planRosterRepair } from "./rosterRepair";
import { advanceHubOffseason } from "../store/startSeason";

function ok(label: string) { console.log("ok   ", label); }

const clone = (st: GameState) => JSON.parse(JSON.stringify(st)) as GameState;
const street = (st: GameState) =>
  st.players.filter((p) => p.teamId === null && !p.retired && !p.prospect);
/** "$8.33M" / "$732K" in a message, as dollars. */
function quoted(msg: string): number {
  const m = /\$(\d+(?:\.\d+)?)([MK])/.exec(msg);
  assert.ok(m, `a dollar figure in: ${msg}`);
  return Math.round(Number(m[1]) * (m[2] === "M" ? 1_000_000 : 1_000));
}

// --- m1: formatting never rounds the floor down --------------------------------
{
  assert.equal(formatFloor(9_050_000 * FA_ASKING_FLOOR), "$8.33M", "the playtest's $9.05M ask");
  assert.equal(formatFloor(8_320_000), "$8.32M");
  assert.equal(formatFloor(8_320_001), "$8.33M");
  assert.equal(formatFloor(12_345_001), "$12.35M", "above $10M too: never $12.3M");
  assert.equal(formatFloor(731_400), "$732K");
  for (const v of [731_400, 999_999, 1_000_000, 8_326_000, 9_999_999, 12_345_001, 41_234_567]) {
    assert.ok(quoted(`at least ${formatFloor(v)}`) >= Math.ceil(v), `${formatFloor(v)} >= ${v}`);
  }
  ok("m1: the floor is shown rounded up to the shown precision");
}

// --- m1: in season, the refusal quotes exactly what the check accepts -------------
{
  const st = newGame({ seed: 20261210 });
  st.phase = "regular";
  st.week = 2;
  const uid = st.userTeamId;
  // Room for one more, so the roster check never answers first.
  const spare = st.players.find((p) => p.teamId === uid && isActiveRoster(p)
    && positionCount(st, uid, p.pos) > POSITION_MIN[p.pos])!;
  cutPlayer(st, spare.id);
  const priced = street(st)
    .filter((p) => askingPrice(st, p) > LEAGUE_MINIMUM * 1.3)
    .sort((a, b) => askingPrice(st, b) - askingPrice(st, a) || a.id - b.id);
  assert.ok(priced.length >= 5, "priced free agents exist");
  let checked = 0;
  for (const fa of priced.slice(0, 25)) {
    const floor = minimumAcceptableApy(st, fa);
    assert.equal(floor, Math.ceil(askingPrice(st, fa) * FA_ASKING_FLOOR), "one floor: 92% of asking, whole dollars up");
    const low = clone(st);
    const refused = signPlayer(low, fa.id, uid, 2, floor - 1, new Rng(1));
    assert.equal(refused.ok, false, "a dollar under the floor is refused");
    assert.match(refused.reason!, /wants at least \$[\d.]+[MK] per year\./);
    assert.ok(refused.reason!.includes(formatFloor(floor)), `quotes the floor: ${refused.reason}`);
    const named = quoted(refused.reason!);
    assert.ok(named >= floor && named - floor < 10_000, `quoted ${named} is the floor ${floor}, rounded up`);
    for (const offer of [floor, named]) {
      const s = clone(st);
      const r = signPlayer(s, fa.id, uid, 2, offer, new Rng(1));
      // A refusal at the floor may only be the cap, never the price.
      assert.ok(r.ok || /cap space/.test(r.reason ?? ""), `${offer} accepted: ${r.reason}`);
    }
    checked++;
  }
  assert.ok(checked >= 5);
  ok(`m1: in-season refusal quotes the floor the check uses (${checked} free agents)`);
}

// --- m5 ---------------------------------------------------------------------------
function atCutdownDoor(st: GameState): void {
  st.phase = "offseason-final";
  st.week = 22;
  st.preseason = { season: st.season + 1, week: PRESEASON_WEEKS, games: [], camp: {}, userPlan: "sit" };
}

function shape(st: GameState): Record<string, number> {
  return Object.fromEntries(POSITIONS.map((p) => [p, positionCount(st, st.userTeamId, p)]));
}

/** Put street bodies on the user's camp roster on one-year minimums. */
function stuff(st: GameState, pick: (p: Player) => boolean, n: number): number {
  const r = new Rng(9);
  let added = 0;
  for (const p of street(st)) {
    if (added >= n) break;
    if (!pick(p)) continue;
    p.teamId = st.userTeamId;
    p.status = undefined;
    p.contract = makeContract(r, LEAGUE_MINIMUM, 1, st.season, 0);
    added++;
  }
  return added;
}

/** The playtest's camp: 5 extra quarterbacks, then any bodies up to 80. */
function lopsidedCamp(seed: number): GameState {
  const st = newGame({ seed });
  atCutdownDoor(st);
  const r = new Rng(seed);
  for (let i = 0; i < 5; i++) {
    st.players.push(makePlayer(r, st.nextPlayerId++, { pos: "QB", targetOvr: 58 + i, age: 24 + i, season: st.season }));
  }
  assert.equal(stuff(st, (p) => p.pos === "QB", 5), 5, "spare QBs on the street");
  stuff(st, (p) => p.pos !== "K" && p.pos !== "P", 80 - rosterCount(st, st.userTeamId));
  return st;
}

{
  for (const seed of [41, 77, 2039]) {
    const st = lopsidedCamp(seed);
    const uid = st.userTeamId;
    assert.ok(positionCount(st, uid, "QB") >= 7, "a 7-QB camp, as in the playtest");
    const before = JSON.stringify(st);
    const plan = planRosterRepair(st, "cutdown");
    assert.equal(JSON.stringify(st), before, "planning leaves the live franchise alone");
    const after = shape(plan.state);
    assert.equal(rosterCount(plan.state, uid), ROSTER_LIMIT);
    for (const pos of POSITIONS) {
      assert.ok(after[pos] >= POSITION_MIN[pos], `seed ${seed}: ${pos} ${after[pos]} under its minimum`);
      assert.ok(after[pos] <= POSITION_ACTIVE_MAX[pos], `seed ${seed}: ${pos} ${after[pos]} over its ceiling`);
    }
    assert.ok(plan.changes.some((c) => /\(QB\) to waivers/.test(c)), "surplus quarterbacks are cut");

    // The headless cutdown is not this path: it still keeps quarterbacks
    // last (its sim and the gate do not move).
    const headless = clone(st);
    const rng = new Rng(headless.rngState);
    runUserCutdown(headless, rng);
    const legacy = clone(st);
    const rng2 = new Rng(legacy.rngState);
    reconcileRoster(legacy, uid, rng2, ROSTER_LIMIT, true);
    assert.equal(JSON.stringify(headless.players), JSON.stringify(legacy.players), "headless cutdown is the old call");
    assert.ok(positionCount(headless, uid, "QB") > POSITION_ACTIVE_MAX.QB, "and keeps its old order");

    // #316: the season starts on exactly the room the plan showed.
    assert.ok(plan.seasonStart && plan.seasonStart.block === null, `plan starts the season: ${plan.seasonStart?.block}`);
    const live = clone(st);
    adoptPlannedState(live, plan.state);
    advanceHubOffseason(live);
    assert.equal(live.phase, "regular");
    assert.equal(plan.seasonStart!.space, plan.capAfter);
    ok(`m5: seed ${seed} cutdown plan keeps every position between its minimum and ceiling`);
  }
}

// The 53 keeps sensible depth: a position that lost bodies in the cut
// still has its depth target, so no room was thinned while another kept
// extras.
{
  const st = lopsidedCamp(41);
  const plan = planRosterRepair(st, "cutdown");
  const camp = shape(st);
  const after = shape(plan.state);
  for (const pos of POSITIONS) {
    if (pos === "K" || pos === "P" || after[pos] >= camp[pos]) continue;
    assert.ok(after[pos] >= POSITION_TARGET[pos],
      `${pos} cut below its depth target (${after[pos]} < ${POSITION_TARGET[pos]}): ${JSON.stringify(after)}`);
  }
  ok("m5: surplus comes off over-stocked positions before thin ones");
}

// Auto-fix and Auto-fill in camp aim at 53, not 90.
{
  const st = newGame({ seed: 77 });
  atCutdownDoor(st);
  const uid = st.userTeamId;
  // Four short of 53, as in the playtest's inbox.
  for (const p of st.players.filter((x) => x.teamId === uid && isActiveRoster(x)
    && positionCount(st, uid, x.pos) > POSITION_MIN[x.pos]).slice(0, 4)) {
    p.teamId = null;
    p.contract = null;
  }
  assert.equal(rosterCount(st, uid), ROSTER_LIMIT - 4);
  for (const mode of ["fix", "fill"] as const) {
    const plan = planRosterRepair(st, mode);
    const n = rosterCount(plan.state, uid);
    assert.ok(n <= ROSTER_LIMIT, `${mode}: ${n} signed past 53 toward ${CAMP_ROSTER_LIMIT}`);
    assert.ok(n > ROSTER_LIMIT - 4, `${mode}: it still fills (${n})`);
    for (const pos of POSITIONS) {
      assert.ok(positionCount(plan.state, uid, pos) <= Math.max(POSITION_ACTIVE_MAX[pos], positionCount(st, uid, pos)),
        `${mode}: ${pos} filled past its ceiling`);
    }
  }
  ok("m5: camp Auto-fix and Auto-fill stop at 53");
}

// --- m7: every inline write is marked `writes` -------------------------------------
{
  const v2 = join(__dirname, "..", "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".tsx")) files.push(p);
    }
  };
  walk(join(v2, "app"));
  walk(join(v2, "components"));
  const WRITE = /\b(apply|advance|simTo|simDraft|restorePrevious|remove|move|release|scout|setNote|pinFocus|draftProspect|signPriority|finishUdfa|closeWindow|openDraftRoom|simToMe|simAll|doMoveUp|declineOffers|acceptOffer|cancelBid|advanceMarket|submitOffer|startOffer|confirmReview|toggleFocus|commit|takeChair|retire|pick|finish|playWeek|reject|openReview|autoSort|onHire|onFire|applyCutsOnly|applyAndStart)\(/;
  const missing: string[] = [];
  let tagged = 0;
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/<(Button|button)\b/g)) {
      let i = m.index! + m[0].length;
      let depth = 0;
      for (; i < src.length; i++) {
        const c = src[i];
        if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (c === ">" && depth === 0 && src[i - 1] !== "=") break;
      }
      const tag = src.slice(m.index!, i + 1);
      if (/\bhref=/.test(tag)) continue;
      const click = /onClick=\{([\s\S]*)/.exec(tag)?.[1] ?? "";
      const named = /onClick=\{(\w+)\}/.exec(tag)?.[1];
      const writes = WRITE.test(click) || (!!named && WRITE.test(`${named}(`));
      if (!writes) continue;
      // Take over is the one action a read-only tab must keep.
      if (/takeOver/.test(click)) continue;
      const guarded = m[1] === "Button" ? /\bwrites\b/.test(tag) : /disabled=\{[^}]*(canWrite|readOnly)/.test(tag);
      if (guarded) tagged++;
      else missing.push(`${f.slice(v2.length + 1)}:${src.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(missing, [], `write buttons not disabled in a read-only tab:\n${missing.join("\n")}`);
  assert.ok(tagged >= 60, `found ${tagged} guarded write buttons`);
  ok(`m7: ${tagged} write buttons are disabled in a read-only tab`);
}

console.log("\nplaytest3Minor: all checks passed");
