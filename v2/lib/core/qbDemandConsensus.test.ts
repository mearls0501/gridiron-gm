/**
 * The displayed consensus prices quarterback demand.
 *
 * CPU clubs only pay the QB premium to a man who would beat their starter
 * (`startsHere` in `cpuBoardValue`, no floor for QBs). The media board used
 * to give every QB the full sqrt(POSITION_VALUE.QB) premium, so the
 * consensus top 32 held ~5 QBs while the CPU took ~2.7 in round one, and a
 * consensus top-5 QB routinely slid past pick 15. `qbDemandFactor` sums the
 * CPU's own startsHere shape over all 32 clubs from public numbers and
 * scales the premium by demand / QB_DEMAND_TARGET.
 *
 *   1. Over a fixed seed set, sliders (displayed top 5 still on the board
 *      at pick 15) and QBs in the consensus top 32 stay inside the measured
 *      bounds, and below the demand-blind board on the same drafts.
 *   2. A QB no club would start ranks far below the same QB many clubs want.
 *   3. Display only: outside the scouting-reports module, only `draftBoard`
 *      (the draft room's list) reads consensus value in core code.
 *
 * Run: npx tsx lib/core/qbDemandConsensus.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { newGame } from "./newGame";
import { Rng } from "./rng";
import { POSITION_VALUE } from "./ratings";
import { consensusScore } from "./scouting";
import {
  QB_DEMAND_TARGET,
  consensusGrade,
  consensusValue,
  gradeContext,
  qbDemandFactor,
  qbIncumbents,
} from "./scouting-reports";
import { initDraft, runFullDraft } from "./offseason/draft";
import { GameState, Player } from "./types";

function ok(label: string) {
  console.log("ok   ", label);
}

function classPool(state: GameState, season: number): Player[] {
  return state.players.filter((p) => !p.retired && p.draftClassSeason === season);
}

assert.equal(QB_DEMAND_TARGET, 12);

// 1. Sliders and QB share across seeded drafts.
{
  const SEEDS = 16;
  const now = { sliders: 0, qbSliders: 0, qb32: 0 };
  const blind = { sliders: 0, qbSliders: 0, qb32: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    const st = newGame({ seed, userTeamId: 0 });
    const season = st.season;
    const pool = classPool(st, season);
    const ctx = gradeContext(st, pool);
    const inc = ctx.qbIncumbents;
    const shown = pool.slice().sort((a, b) => ctx.market.get(a.id)! - ctx.market.get(b.id)!);
    // The board before this change: same value, no demand factor.
    const blindValue = (p: Player) =>
      consensusValue(st, p, inc) / (p.pos === "QB" ? qbDemandFactor(st, p, inc.get(season)!) : 1);
    const blindOrder = pool.slice().sort((a, b) => blindValue(b) - blindValue(a) || a.id - b.id);

    const rng = new Rng(st.rngState);
    st.draft = initDraft(st, rng);
    runFullDraft(st, rng);
    // A drafted prospect keeps his slot: the starter list excludes his class.
    assert.deepEqual(gradeContext(st, classPool(st, season)).market, ctx.market, `seed ${seed} re-ranked on draft night`);

    for (const [acc, order] of [[now, shown], [blind, blindOrder]] as const) {
      for (const p of order.slice(0, 5)) {
        if (p.draftedPick == null || p.draftedPick >= 15) {
          acc.sliders++;
          if (p.pos === "QB") acc.qbSliders++;
        }
      }
      acc.qb32 += order.slice(0, 32).filter((p) => p.pos === "QB").length;
    }
  }
  const per = (n: number) => n / SEEDS;
  // Measured on these seeds: 0.25 / 0.19 / 1.94 (blind 0.81 / 0.81 / 4.44).
  // Over 82 seeds: 0.50 / 0.27 / 2.21 (blind 0.84 / 0.66 / 5.15).
  // Playtest 3 (m6): the CPU board and this board now share the succession
  // read and the board credits QB growth, so QBs go earlier and a non-QB in
  // the top 5 is passed over a little more: 0.50 / 0.19 / 2.38 on these seeds
  // (blind 0.81 / 0.56 / 4.44). Across 12 seeds × 12 seasons see
  // nfl-reference §2.6b.
  assert.ok(per(now.sliders) <= 0.5, `sliders per draft ${per(now.sliders)}`);
  assert.ok(per(now.qbSliders) <= 0.35, `QB sliders per draft ${per(now.qbSliders)}`);
  assert.ok(per(now.qb32) >= 1.25 && per(now.qb32) <= 3, `QBs in consensus top 32 ${per(now.qb32)}`);
  assert.ok(now.sliders < blind.sliders, "demand did not reduce sliders");
  assert.ok(now.qbSliders < blind.qbSliders, "demand did not reduce QB sliders");
  assert.ok(now.qb32 < blind.qb32, "demand did not thin QBs in the top 32");
  ok(`sliders ${per(now.sliders)} (blind ${per(blind.sliders)}), QB sliders ${per(now.qbSliders)} ` +
    `(blind ${per(blind.qbSliders)}), QBs in top 32 ${per(now.qb32)} (blind ${per(blind.qb32)})`);
}

// 2. Nobody would start him vs. many clubs would.
{
  const st = newGame({ seed: 42, userTeamId: 0 });
  const season = st.season;
  const pool = classPool(st, season);
  const qb = pool
    .filter((p) => p.pos === "QB")
    .sort((a, b) => consensusScore(st, b) - consensusScore(st, a))[0];
  const c = consensusScore(st, qb);

  const none = st.teams.map(() => 99);
  const all = st.teams.map(() => 40);
  assert.equal(qbDemandFactor(st, qb, none), 1 / Math.sqrt(POSITION_VALUE.QB));
  assert.equal(qbDemandFactor(st, qb, all), 1);
  // Half the league ≥ 6 points worse than him: 16 full starts ≥ T.
  const half = st.teams.map((_, i) => (i % 2 ? 99 : c - 6));
  assert.equal(qbDemandFactor(st, qb, half), 1);

  // Through the live board: set every club's QB room above or below him.
  const starters = st.players.filter((p) => p.pos === "QB" && !p.prospect && !p.retired && p.teamId != null);
  const saved = starters.map((p) => p.ovr);
  const slotWith = (ovr: number) => {
    for (const p of starters) p.ovr = ovr;
    const s = consensusGrade(st, qb, gradeContext(st, pool)).slot;
    starters.forEach((p, i) => (p.ovr = saved[i]));
    return s;
  };
  const wanted = slotWith(40);
  const unwanted = slotWith(99);
  assert.ok(qbIncumbents(st, season).every((o) => o < 99), "fixture restored");
  assert.ok(unwanted >= wanted * 2 && unwanted - wanted >= 15,
    `an unwanted QB is #${unwanted}, a wanted one #${wanted}`);
  ok(`the top QB grades #${wanted} when every club would start him and #${unwanted} when none would`);
}

// 3. CPU decisions never read consensus value.
{
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) files.push(path);
    }
  };
  walk(__dirname);
  const readers: string[] = [];
  for (const f of files) {
    if (f.endsWith("scouting-reports.ts")) continue;
    const src = readFileSync(f, "utf8");
    if (/consensusValues?\(|qbDemandFactor\(/.test(src)) readers.push(f.slice(__dirname.length + 1));
  }
  assert.deepEqual(readers, ["offseason/draft.ts"], `consensus value readers: ${readers.join(", ")}`);
  const draftSrc = readFileSync(join(__dirname, "offseason/draft.ts"), "utf8");
  const body = draftSrc.slice(draftSrc.indexOf("export function draftBoard("));
  const end = body.indexOf("\nexport function ", 1);
  const uses = draftSrc.match(/consensusValues?\(/g)?.length ?? 0;
  const inBoard = body.slice(0, end).match(/consensusValues?\(/g)?.length ?? 0;
  assert.equal(uses, inBoard, "consensus value is read outside draftBoard in draft.ts");
  ok("consensus value is display-only: draftBoard is its only core reader");
}

console.log("qb demand consensus ok");
