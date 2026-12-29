/**
 * Displayed draft consensus is the market the CPU actually drafts on.
 *
 * Playtest M8: the media board ranked the legacy `scoutedOvr*` band (a
 * separate, noisier roll) while CPU clubs anchor to `consensusScore`.
 * `makePick` wiped the legacy band, so a man printed "#2" before the pick
 * and "#129" after it, and a consensus top-5 regularly slid out of round one.
 *
 *   1. A drafted prospect keeps the consensus slot he had on draft night.
 *   2. The public band is centred on `consensusScore`, and the legacy band
 *      cannot move the consensus order or the draft list.
 *   3. A future class's consensus is the live board's consensus at promotion.
 *   4. The specialist discount is what keeps K/P out of the top 64.
 *   5. None of this draws from the parent stream.
 *
 * Run: npx tsx lib/core/draftConsensus.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { Rng } from "./rng";
import { consensusScore, publicIntel } from "./scouting";
import {
  SPECIALIST_BOARD_DISCOUNT,
  boardGrade,
  consensusGrade,
  consensusValue,
  gradeContext,
} from "./scouting-reports";
import { draftBoard, initDraft, runFullDraft } from "./offseason/draft";
import { futureClassRows, promoteDraftClass } from "./futureClass";
import { GameState, Player } from "./types";

function ok(label: string) {
  console.log("ok   ", label);
}

function classPool(state: GameState, season: number): Player[] {
  return state.players.filter((p) => !p.retired && p.draftClassSeason === season);
}

function marketSlots(state: GameState, pool: Player[]): Map<number, number> {
  const ctx = gradeContext(state, pool);
  return new Map(pool.map((p) => [p.id, consensusGrade(state, p, ctx).slot]));
}

// 1 + 5. Draft night does not re-rank the men it picks.
{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const season = st.season;
  const before = marketSlots(st, classPool(st, season));
  const rngBefore = st.rngState;
  const rng = new Rng(st.rngState);
  st.draft = initDraft(st, rng);
  runFullDraft(st, rng);
  const after = marketSlots(st, classPool(st, season));
  const drafted = st.players.filter((p) => p.draftClassSeason === season && p.draftedPick != null);
  assert.ok(drafted.length >= 215, `draft made ${drafted.length} picks`);
  for (const p of drafted) {
    assert.equal(after.get(p.id), before.get(p.id),
      `${p.firstName} ${p.lastName} was #${before.get(p.id)} on draft night and #${after.get(p.id)} once picked`);
  }
  // The consensus top five is the market's top five: nobody slides out of
  // round one on this seed.
  const top5 = [...before.entries()].sort((a, b) => a[1] - b[1]).slice(0, 5).map(([id]) => id);
  for (const id of top5) {
    const p = st.players.find((x) => x.id === id)!;
    assert.ok(p.draftedPick != null && p.draftedPick <= 32,
      `consensus #${before.get(id)} went at pick ${p.draftedPick ?? "undrafted"}`);
  }
  // Grading reads hashes only. The parent stream belongs to the draft.
  const probe = newGame({ seed: 42, userTeamId: 0 });
  const s0 = probe.rngState;
  marketSlots(probe, classPool(probe, probe.season));
  assert.equal(probe.rngState, s0, "grading must not draw");
  assert.equal(probe.rngState, rngBefore);
  ok("a drafted prospect keeps his consensus slot; the top five go in round one");
}

// 2. The public band is the CPU's anchor, and the legacy band is not read.
{
  const st = newGame({ seed: 7, userTeamId: 3 });
  const pool = classPool(st, st.season).filter((p) => p.prospect);
  for (const p of pool) {
    const pub = publicIntel(st, p);
    const c = Math.round(consensusScore(st, p));
    assert.equal(pub.ovrLow, Math.max(30, c - 6), `${p.id} low`);
    assert.equal(pub.ovrHigh, Math.min(99, c + 6), `${p.id} high`);
  }
  // Within a position, consensus order is consensusScore order. The only
  // other input is the public potential read, so a clear consensusScore gap
  // (4+) almost never flips. Pairs that both sit on the below-replacement
  // floor tie and are skipped.
  const byPos = new Map<string, Player[]>();
  for (const p of pool) byPos.set(p.pos, [...(byPos.get(p.pos) ?? []), p]);
  let pairs = 0, agree = 0;
  for (const group of byPos.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i], b = group[j];
        const dc = consensusScore(st, a) - consensusScore(st, b);
        const dv = consensusValue(st, a) - consensusValue(st, b);
        if (Math.abs(dc) < 4 || dv === 0) continue;
        pairs++;
        if (Math.sign(dv) === Math.sign(dc)) agree++;
      }
    }
  }
  assert.ok(pairs > 1000 && agree / pairs > 0.97, `consensus order follows consensusScore in ${agree}/${pairs} pairs`);

  st.draft = initDraft(st, new Rng(st.rngState));
  const slots = marketSlots(st, pool);
  const list = draftBoard(st).map((p) => p.id);
  for (const p of pool) {
    p.scoutedOvrLow = 40;
    p.scoutedOvrHigh = 99 - (p.id % 50);
  }
  assert.deepEqual(marketSlots(st, pool), slots, "legacy band moved the consensus order");
  assert.deepEqual(draftBoard(st).map((p) => p.id), list, "legacy band moved the draft list");
  const shown = list.slice(0, 40).map((id) => slots.get(id)!);
  assert.deepEqual(shown, shown.slice().sort((a, b) => a - b), "draft list is not in consensus order");
  ok("public band is consensusScore ± 6; the legacy band moves nothing");
}

// 3. Promotion does not move a class's consensus.
{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const next = st.season + 1;
  const future = futureClassRows(st, next);
  assert.ok(future.length > 200);
  st.season = next;
  promoteDraftClass(st, new Rng(st.rngState));
  const live = classPool(st, next);
  assert.ok(live.length > future.length, "camp bodies arrive with the class");
  const liveSlots = marketSlots(st, live);
  const futureOrder = future.map((r) => r.id);
  const liveOrder = futureOrder.slice().sort((a, b) => liveSlots.get(a)! - liveSlots.get(b)!);
  assert.deepEqual(liveOrder, futureOrder, "promotion reordered the class");
  // Camp bodies join the class at promotion (they were never on the future
  // board), so a name can only move down by the camp bodies graded above him.
  // No re-grade: same value, same slot among the names that were there.
  const campSlots = live.filter((p) => p.pipeline?.camp).map((p) => liveSlots.get(p.id)!);
  let maxShift = 0;
  for (const r of future) {
    const liveSlot = liveSlots.get(r.id)!;
    const campAbove = campSlots.filter((s) => s < liveSlot).length;
    assert.equal(liveSlot - campAbove, r.slot,
      `${r.name} was #${r.slot} as a future class and #${liveSlot} live (${campAbove} camp bodies above)`);
    if (r.slot <= 32) maxShift = Math.max(maxShift, liveSlot - r.slot);
  }
  assert.ok(maxShift <= 2, `a future first-rounder moved ${maxShift} slots at promotion`);
  ok(`future-class consensus and the live board agree at promotion (first-round shift ≤ ${maxShift})`);
}

// 4. The kicker guard holds because of the discount, not by luck.
{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const pool = classPool(st, st.season).filter((p) => p.prospect);
  const best = () => {
    const ctx = gradeContext(st, pool);
    let m = Infinity, b = Infinity;
    for (const p of pool) {
      if (p.pos !== "K" && p.pos !== "P") continue;
      m = Math.min(m, consensusGrade(st, p, ctx).slot);
      b = Math.min(b, boardGrade(st, p, ctx).slot);
    }
    return Math.min(m, b);
  };
  assert.ok(best() > 64, `specialist inside the top 64 with the discount: #${best()}`);
  const saved = { ...SPECIALIST_BOARD_DISCOUNT };
  SPECIALIST_BOARD_DISCOUNT.K = 1;
  SPECIALIST_BOARD_DISCOUNT.P = 1;
  const undiscounted = best();
  Object.assign(SPECIALIST_BOARD_DISCOUNT, saved);
  assert.ok(undiscounted <= 64, `seed 42 no longer exercises the discount (#${undiscounted} without it)`);
  ok(`specialist discount keeps K/P out of the top 64 (#${best()} with it, #${undiscounted} without)`);
}

console.log("draft consensus ok");

// The playable economy has a separate specialist replacement market.
// Check actual selections, independent of the public board's discount.
{
  const st = newGame({ seed: 42, userTeamId: 0, economyVersion: 2 });
  const rng = new Rng(st.rngState);
  st.draft = initDraft(st, rng);
  runFullDraft(st, rng);
  const picked = classPool(st, st.season).filter(p => p.draftedPick != null);
  const specialists = picked.filter(p => p.pos === "K" || p.pos === "P");
  assert.ok(picked.length >= 224 && specialists.length > 0);
  assert.ok(specialists.every(p => p.draftedPick! > 96));
  assert.equal(new Set(picked.map(p => p.id)).size, picked.length);
  ok("specialists can win late selections without consuming premium picks");
}
