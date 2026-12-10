/**
 * Outlier coherence.
 *
 * A simulation can produce the right NUMBER of 200-yard receiving games and
 * still be wrong, if the players having them are random. Before coverage
 * assignments existed, a 70-OVR receiver caught 19 balls from a 66-OVR
 * quarterback for 245 yards — the correct frequency, attached to nobody.
 *
 * This asks a different question: when a big game happens, is there a REASON?
 * Every outlier is checked against the things that actually explain one in real
 * football — the player is good, the opponent is bad, the game script demanded
 * volume, or the conditions were ideal.
 *
 *   npx tsx scripts/coherence.ts [seasons]
 */
import { newGame } from "../lib/core/newGame";
import { advance } from "../lib/core/season/engine";
import { GameState, Player } from "../lib/core/types";
import { Rng } from "../lib/core/rng";
import { simulateGame } from "../lib/core/sim/game";
import { autoSortDepthChart } from "../lib/core/generate";
import { refreshOvr } from "../lib/core/ratings";
import { setPlayedShadow, zeroPlayedShadow } from "../lib/core/coaches";
import { emitAll, progress, seedFor } from "./metrics";
import { lockedBand } from "./guardMeasurements";

const SEASONS = Number(process.argv[2] ?? 5);

interface Case {
  kind: "receiving" | "rushing" | "passing";
  value: number;
  reasons: string[];
  /**
   * Reasons that are about TALENT — this player is good, or the opponent is
   * weak. Volume and game script are context, not explanation: "he threw it 50
   * times while losing" does not explain why a mediocre receiver dominated a
   * top secondary.
   */
  quality: string[];
  detail: string;
}

const cases: Case[] = [];

for (let s = 0; s < SEASONS; s++) {
  const st: GameState = newGame({ seed: seedFor(24680) + s * 1013 });
  advance(st);
  let g = 0;
  while (st.phase === "regular" && g++ < 40) advance(st);

  const byId = new Map(st.players.map((p) => [p.id, p]));

  // League-wide baselines for "is this player good" and "is that unit bad".
  const posAvg = new Map<string, number>();
  const posSd = new Map<string, number>();
  for (const pos of ["QB", "RB", "WR", "TE", "CB", "S", "EDGE", "DT", "LB"]) {
    const vals = st.players
      .filter((p) => p.pos === pos && p.teamId !== null && !p.prospect)
      .map((p) => p.ovr);
    const mean = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length));
    posAvg.set(pos, mean);
    posSd.set(pos, sd || 1);
  }
  const z = (p: Player) => (p.ovr - (posAvg.get(p.pos) ?? 65)) / (posSd.get(p.pos) ?? 1);

  /** Average coverage rating of a defence's top corners and safeties. */
  const secondary = (teamId: number) => {
    const dbs = st.players
      .filter((p) => p.teamId === teamId && (p.pos === "CB" || p.pos === "S") && !p.prospect)
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, 5);
    return dbs.reduce((a, p) => a + p.attrs.cov, 0) / Math.max(1, dbs.length);
  };
  const front = (teamId: number) => {
    const ps = st.players
      .filter((p) => p.teamId === teamId && (p.pos === "DT" || p.pos === "EDGE" || p.pos === "LB") && !p.prospect)
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, 7);
    return ps.reduce((a, p) => a + (p.attrs.tkl + p.attrs.pur) / 2, 0) / Math.max(1, ps.length);
  };

  const allSecondary = st.teams.map((t) => secondary(t.id));
  const secMean = allSecondary.reduce((a, b) => a + b, 0) / allSecondary.length;
  const allFront = st.teams.map((t) => front(t.id));
  const frontMean = allFront.reduce((a, b) => a + b, 0) / allFront.length;

  for (const gm of st.games) {
    if (!gm.played || !gm.boxScore || gm.playoffRound !== null) continue;

    for (const ps of gm.boxScore.players) {
      const p = byId.get(ps.playerId);
      if (!p) continue;
      const oppId = ps.teamId === gm.homeId ? gm.awayId : gm.homeId;
      const ownScore = ps.teamId === gm.homeId ? gm.homeScore : gm.awayScore;
      const oppScore = ps.teamId === gm.homeId ? gm.awayScore : gm.homeScore;
      const trailed = oppScore - ownScore >= 7;
      const w = gm.conditions?.weather;
      const goodConditions = !w || w.dome || (w.temp >= 45 && w.wind < 12 && w.precip === "none");

      const teamPassAtt = gm.boxScore.players
        .filter((x) => x.teamId === ps.teamId)
        .reduce((a, x) => a + x.passAtt, 0);
      const teamRushAtt = gm.boxScore.players
        .filter((x) => x.teamId === ps.teamId)
        .reduce((a, x) => a + x.rushAtt, 0);

      const qb = gm.boxScore.players
        .filter((x) => x.teamId === ps.teamId && x.passAtt > 0)
        .sort((a, b) => b.passAtt - a.passAtt)[0];
      const qbP = qb ? byId.get(qb.playerId) : undefined;

      // --- 200+ receiving -------------------------------------------------
      if (ps.recYds >= 200) {
        const reasons: string[] = [];
        if (z(p) >= 0.6) reasons.push("elite receiver");
        if (qbP && z(qbP) >= 0.4) reasons.push("good QB");
        if (secondary(oppId) <= secMean - 2.5) reasons.push("weak secondary");
        if (teamPassAtt >= 40) reasons.push("high volume");
        if (trailed) reasons.push("trailing");
        if (goodConditions) reasons.push("clean conditions");
        cases.push({
          kind: "receiving", value: ps.recYds, reasons,
          quality: reasons.filter((r) => r === "elite receiver" || r === "weak secondary" || r === "good QB"),
          detail: `${p.lastName} (${p.pos} ${p.ovr}) ${ps.recYds} yds on ${ps.rec}/${ps.targets}` +
            ` · QB ${qbP?.ovr ?? "?"} · opp DB cov ${secondary(oppId).toFixed(0)} (lg ${secMean.toFixed(0)})` +
            ` · ${teamPassAtt} att`,
        });
      }

      // --- 150+ rushing ---------------------------------------------------
      if (ps.rushYds >= 150 && p.pos === "RB") {
        const reasons: string[] = [];
        if (z(p) >= 0.6) reasons.push("elite back");
        if (front(oppId) <= frontMean - 2.5) reasons.push("weak front seven");
        if (teamRushAtt >= 30) reasons.push("high volume");
        if (ownScore - oppScore >= 7) reasons.push("leading");
        if (w && !w.dome && (w.wind >= 18 || w.precip !== "none" || w.temp <= 30)) {
          reasons.push("run-friendly weather");
        }
        cases.push({
          kind: "rushing", value: ps.rushYds, reasons,
          quality: reasons.filter((r) => r === "elite back" || r === "weak front seven"),
          detail: `${p.lastName} (RB ${p.ovr}) ${ps.rushYds} yds on ${ps.rushAtt} car` +
            ` · opp front ${front(oppId).toFixed(0)} (lg ${frontMean.toFixed(0)})` +
            ` · ${teamRushAtt} team carries`,
        });
      }

      // --- 400+ passing ---------------------------------------------------
      if (ps.passYds >= 400) {
        const reasons: string[] = [];
        if (z(p) >= 0.5) reasons.push("elite QB");
        if (secondary(oppId) <= secMean - 2.5) reasons.push("weak secondary");
        if (ps.passAtt >= 42) reasons.push("high volume");
        if (trailed) reasons.push("trailing");
        if (goodConditions) reasons.push("clean conditions");
        cases.push({
          kind: "passing", value: ps.passYds, reasons,
          quality: reasons.filter((r) => r === "elite QB" || r === "weak secondary"),
          detail: `${p.lastName} (QB ${p.ovr}) ${ps.passYds} yds on ${ps.passCmp}/${ps.passAtt}` +
            ` · opp DB cov ${secondary(oppId).toFixed(0)} (lg ${secMean.toFixed(0)})`,
        });
      }
    }
  }
  progress(`  season ${st.season} (${s + 1}/${SEASONS}) outliers=${cases.length}`);
}

function report(kind: Case["kind"], label: string): { pct: number; n: number; explained: number } {
  const list = cases.filter((c) => c.kind === kind);
  if (list.length === 0) {
    console.log(`\n${label}: none occurred`);
    return { pct: 100, n: 0, explained: 0 };
  }
  // A talent reason AND a second factor of any kind.
  const explained = list.filter((c) => c.quality.length >= 1 && c.reasons.length >= 2);
  const pct = (explained.length / list.length) * 100;

  console.log(`\n${label} — ${list.length} games, ${pct.toFixed(0)}% explicable`);
  const unexplained = list.filter((c) => !(c.quality.length >= 1 && c.reasons.length >= 2))
    .sort((a, b) => b.value - a.value);
  if (unexplained.length > 0) {
    console.log(`  unexplained (no talent reason):`);
    for (const c of unexplained.slice(0, 4)) {
      console.log(`    ${c.detail}   [${c.reasons.join(", ") || "nothing"}]`);
    }
  }
  const best = list.slice().sort((a, b) => b.value - a.value)[0];
  console.log(`  biggest: ${best.detail}`);
  console.log(`           reasons: ${best.reasons.join(", ") || "NONE"}`);
  return { pct, n: list.length, explained: explained.length };
}

console.log(`\n=== Outlier coherence across ${SEASONS} seasons ===`);
const rec = report("receiving", "200+ receiving yards");
const rush = report("rushing", "150+ rushing yards");
const pass = report("passing", "400+ passing yards");

const explainedN = rec.explained + rush.explained + pass.explained;
const outlierN = rec.n + rush.n + pass.n;
const weighted =
  (rec.pct * rec.n + rush.pct * rush.n + pass.pct * pass.n) /
  Math.max(1, outlierN);

// ---------------------------------------------------------------------------
// Does shadow coverage actually erase a number one receiver?
// ---------------------------------------------------------------------------
{
  const base = newGame({ seed: seedFor(8899) });

  /**
   * A controlled matchup, not a sampled one.
   *
   * This test used to pin the CORNER at a given coverage rating and let the
   * receiver be whoever the league happened to generate. Three seeds then read
   * +8.3, -9.6 and +3.4 on the same code — a standard deviation of about nine
   * against a guard demanding at least four. The guard passed or failed
   * essentially at random, which is the `leverage` failure all over again: a
   * broken measurement is worse than none, because it manufactures confidence.
   *
   * 240 games was never the problem. The variance was entirely in WHICH WR1
   * and which supporting cast got drawn. So both sides of the matchup are now
   * pinned, and the whole thing is averaged over several different offences so
   * one club's quarterback or line cannot carry the result.
   */
  const OPPONENTS = [0, 2, 3, 4];
  const N = 120;

  const trial = (label: string, cbCov: number, shadow: number) => {
    let sum1 = 0;
    let sum2 = 0;
    let tgt1 = 0;

    for (const offId of OPPONENTS) {
      const st = JSON.parse(JSON.stringify(base)) as GameState;

      // The defence: one corner of the given quality, everyone else ordinary.
      const cbs = st.players
        .filter((p) => p.teamId === 1 && p.pos === "CB" && !p.prospect)
        .sort((a, b) => b.ovr - a.ovr);
      if (cbs[0]) cbs[0].attrs.cov = cbCov;
      for (const c of cbs.slice(1)) c.attrs.cov = 55;
      // Mutating an attribute without recomputing OVR left the manipulation
      // invisible to everything that reads `p.ovr` — including the depth chart
      // sort, which is what decides who CB1 is and therefore who does the
      // shadowing. Both trials read ovr 71 with cov set to 45 and 95.
      for (const c of cbs) refreshOvr(c);
      // Both trials write the dial assignCoverage reads. With a DC named, that
      // is his shadowTendency. Writing Team.coach leaves that draw in the game.
      if (shadow === 0) zeroPlayedShadow(st.teams[1]);
      else setPlayedShadow(st.teams[1]);

      // The offence: a fixed number one and a fixed number two, so the thing
      // being measured is the coverage and not the receiver.
      const wrs = st.players
        .filter((p) => p.teamId === offId && p.pos === "WR" && !p.prospect)
        .sort((a, b) => b.ovr - a.ovr);
      const pin = (p: (typeof wrs)[number] | undefined, rte: number, cth: number, spd: number) => {
        if (!p) return;
        p.attrs.rte = rte; p.attrs.cth = cth; p.attrs.spd = spd; p.attrs.agi = spd - 4;
      };
      pin(wrs[0], 88, 86, 90);
      pin(wrs[1], 72, 72, 78);
      for (const w of wrs.slice(2)) pin(w, 62, 62, 74);
      for (const w of wrs) refreshOvr(w);

      for (const t of st.teams) autoSortDepthChart(st, t);

      const wr1 = st.teams[offId].depthChart.WR[0];
      const wr2 = st.teams[offId].depthChart.WR[1];
      for (let i = 0; i < N; i++) {
        const rng = new Rng(4242 + i * 7919);
        const r = simulateGame(st, {
          id: 1, season: st.season, week: 1, homeId: offId, awayId: 1,
          played: false, homeScore: 0, awayScore: 0, playoffRound: null, boxScore: null,
        }, rng);
        for (const ps of r.box.players) {
          if (ps.playerId === wr1) { sum1 += ps.recYds; tgt1 += ps.targets; }
          if (ps.playerId === wr2) sum2 += ps.recYds;
        }
      }
    }

    const games = N * OPPONENTS.length;
    const ypt = tgt1 > 0 ? sum1 / tgt1 : 0;
    console.log(
      `  ${label.padEnd(38)} WR1 ${(sum1 / games).toFixed(1)} yds ` +
      `on ${(tgt1 / games).toFixed(1)} tgt  =  ${ypt.toFixed(2)} yds/target`
    );
    return { wr1: sum1 / games, wr2: sum2 / games, ypt };
  };

  console.log(`\n=== does a shutdown corner erase a number one receiver? ===`);
  // 55, not 45. The baseline has to differ from the elite case in ONE
  // variable: whether a shutdown corner exists. Setting CB1 to 45 while the
  // backups sat at 55 meant the sides-mode shuffle handed the receiver a WORSE
  // average matchup in the baseline than in the elite trial, which is why an
  // elite corner playing sides appeared to help the receiver by 14 yards.
  const weak = trial("no shutdown corner (all cov 55), sides", 55, 0);
  const eliteSides = trial("elite CB1 (cov 95), plays sides", 95, 0);
  const eliteShadow = trial("elite CB1 (cov 95), shadows WR1", 95, 1);

  /**
   * Gated on yards per TARGET, not yards per game.
   *
   * Yards per game was the wrong measurement and it took four attempts to see
   * why. It carries three sources of variance stacked on top of the one being
   * measured: how often the offence throws at all, how the game script moves
   * that around, and how the passer distributes targets. The coverage matchup
   * is the smallest term in it. Three seeds on identical code read +8.3, -9.6
   * and +3.5 against a guard demanding at least 4 — a standard deviation near
   * nine, so the guard passed or failed at random.
   *
   * Yards per target divides the volume back out. What remains is the thing the
   * design actually claims: when this receiver IS thrown at, does a shutdown
   * corner glued to him make it go worse. That is a matchup question and it is
   * answered per target, not per Sunday.
   *
   * The per-game figures are still printed, because a human reading this wants
   * to know whether the effect is big enough to notice.
   */
  const sidesDrop = weak.ypt - eliteSides.ypt;
  const shadowDrop = weak.ypt - eliteShadow.ypt;
  console.log(`  elite corner playing sides costs WR1  ${sidesDrop.toFixed(2)} yds/target`);
  console.log(`  the same corner shadowing costs him   ${shadowDrop.toFixed(2)} yds/target`);
  emitAll({
    "coherence.eliteCbSidesDrop": sidesDrop,
    "coherence.eliteCbShadowDrop": shadowDrop,
  });
  console.log(
    shadowDrop > sidesDrop
      ? "  shadowing is worse for the receiver than side coverage"
      : "  *** shadowing does not distinguish itself from side coverage ***"
  );
}

console.log(`\noverall: ${weighted.toFixed(1)}% of outlier games have at least two explaining factors (${explainedN}/${outlierN})`);
/**
 * The 85% bar is a PANEL bar. The gate pools this harness's counts across the
 * seed panel (sum of explained over sum of outliers, scripts/gate.ts) and
 * grades that pool against `coherence.outlierExplainedPct` min 85 in
 * docs/baselines.json. One seed is ~150 outlier games, so its rate carries a
 * binomial sd near 2.7 points at 87%, and on unchanged code single seeds have
 * read 82.0-93.4 (docs/gate-fail-ddc62bd-seed2-coherence.md; 84.76 on 5f2bdc7
 * seed 1). Holding each seed to 85 failed the gate on a reshuffle.
 *
 * Each seed still has to clear a loose floor, so a run that is broken on its
 * own cannot hide inside a healthy pool. 75 sits 7 points under the lowest
 * single seed ever recorded (82.0) and about 4.4 binomial sd under the 5-seed
 * pool (87.0), while a run whose outliers are not tied to talent reads far
 * lower (see the PR for the perturbation run).
 */
const PER_SEED_FLOOR = 75;
const PANEL_TARGET = lockedBand("coherence.outlierExplainedPct").lo;
console.log(
  weighted >= PANEL_TARGET ? "COHERENT"
    : weighted >= PER_SEED_FLOOR ? `below the ${PANEL_TARGET}% panel bar on this seed alone; the gate grades the pooled panel`
    : `BELOW PER-SEED FLOOR (${PER_SEED_FLOOR}%)`,
);
emitAll({
  "coherence.outlierExplainedPct": weighted,
  "coherence.outlierExplainedN": explainedN,
  "coherence.outlierN": outlierN,
});
process.exit(weighted >= PER_SEED_FLOOR ? 0 : 1);
