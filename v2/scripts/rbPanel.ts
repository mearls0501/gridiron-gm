/** The RB guard always measures the same complete 100-seed panel, in either gate tier. */
import { newGame } from "../lib/core/newGame";
import { advance } from "../lib/core/season/engine";
import { QB20_PANEL, qb20PanelMean, captureRushingRank5, RB_PANEL, rushingPanelMean } from "./guardMeasurements";
import { emitAll, panelSeed, progress } from "./metrics";

// Reuse the 59 common seasons. The RB panel still measures IDs 1–100 only.
const qbSamples: { panel: number; yards: number }[] = [];
const samples = [0, ...RB_PANEL].flatMap((panel) => {
  const seed = panelSeed(8675309, panel);
  const state = newGame({ seed });
  advance(state);
  let weeks = 0;
  while (state.phase === "regular" && weeks++ < 40) advance(state);
  if (QB20_PANEL.includes(panel)) {
    if (state.phase !== "playoffs") throw new Error("QB20 requires a complete regular season");
    const ranked = state.players.map(p => p.stats.find(l => l.season === state.season)?.passYds ?? 0)
      .sort((a, b) => b - a);
    qbSamples.push({ panel, yards: ranked[19] });
    progress(`  QB20 panel ${panel} seed=${seed} yards=${ranked[19]}`);
  }
  if (panel === 0) return [];
  const yards = captureRushingRank5(state);
  progress(`  RB panel ${panel}/${RB_PANEL.length} seed=${seed} rank5=${yards}`);
  return [Object.freeze({ panel, yards })];
});
const mean = rushingPanelMean(samples);
console.log(`RB #5 ${RB_PANEL.length}-seed REG mean: ${mean.toFixed(2)} yards (individual seasons are diagnostic)`);
emitAll({ "statcheck.qb20PassYds": qb20PanelMean(qbSamples), "statcheck.rb5RushYds": mean, "rbpanel.samples": samples.length,
  "rbpanel.minSample": Math.min(...samples.map((s) => s.yards)),
  "rbpanel.maxSample": Math.max(...samples.map((s) => s.yards)) });
