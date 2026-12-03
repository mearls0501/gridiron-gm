/** Own the complete standard panel once, regardless of gate tier or outer seed. */
import { newGame } from "../lib/core/newGame";
import { advance } from "../lib/core/season/engine";
import { BYE_PANEL, BYE_SEASONS_PER_PANEL, ByeSeasonSample, byePanelSummary, captureByeRecord } from "./guardMeasurements";
import { emitAll, panelSeed, progress } from "./metrics";

const samples = BYE_PANEL.map(panel => {
  const seasons: ByeSeasonSample[] = [];
  for (let index = 0; index < BYE_SEASONS_PER_PANEL; index++) {
    const seed = panelSeed(5150, panel) + index * 977;
    const state = newGame({ seed });
    advance(state);
    let weeks = 0;
    while (state.phase === "regular" && weeks++ < 40) advance(state);
    const record = captureByeRecord(state);
    seasons.push(Object.freeze({ index, ...record }));
    progress(`  bye panel ${panel}/${BYE_PANEL.length} league ${index + 1}/${BYE_SEASONS_PER_PANEL} seed=${seed} wins=${record.wins}/${record.games} ties=${record.ties}`);
  }
  return Object.freeze({ panel, seasons });
});
const result = byePanelSummary(samples);
for (const r of result.rates) console.log(`  panel ${r.panel}: ${r.wins}/${r.games} = ${r.pct.toFixed(4)}%`);
console.log(`Post-bye five-seed mean: ${result.mean.toFixed(4)}% (pooled ${result.pooledPct.toFixed(4)}% is diagnostic)`);
emitAll({ "conditions.byeWinPct": result.mean, "byepanel.samples": samples.length,
  "byepanel.seasons": samples.reduce((n, s) => n + s.seasons.length, 0),
  "byepanel.games": result.games, "byepanel.wins": result.wins, "byepanel.ties": result.ties,
  "byepanel.pooledPct": result.pooledPct,
  "byepanel.minSample": Math.min(...result.rates.map(r => r.pct)),
  "byepanel.maxSample": Math.max(...result.rates.map(r => r.pct)) });
