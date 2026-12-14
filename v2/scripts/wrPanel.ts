/** The WR10 guard owns the same complete five-seed panel in either gate tier. */
import { newGame } from "../lib/core/newGame";
import { advance } from "../lib/core/season/engine";
import { captureReceivingRank10, receivingPanelMean, WR_PANEL } from "./guardMeasurements";
import { emitAll, panelSeed, progress } from "./metrics";

const samples = WR_PANEL.map(panel => {
  const seed = panelSeed(8675309, panel);
  const state = newGame({ seed });
  advance(state);
  let weeks = 0;
  while (state.phase === "regular" && weeks++ < 40) advance(state);
  const yards = captureReceivingRank10(state);
  progress(`  WR10 panel ${panel}/${WR_PANEL.length} seed=${seed} rank10=${yards}`);
  return Object.freeze({ panel, yards });
});
const mean = receivingPanelMean(samples);
console.log(`Receiving #10 five-seed REG mean: ${mean.toFixed(2)} yards (individual seasons are diagnostic)`);
emitAll({ "statcheck.wr10RecYds": mean, "wrpanel.samples": samples.length,
  "wrpanel.minSample": Math.min(...samples.map(s => s.yards)),
  "wrpanel.maxSample": Math.max(...samples.map(s => s.yards)) });
