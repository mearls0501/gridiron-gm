/**
 * Provenance-safe tail-distribution analysis.
 *
 *   npx tsx scripts/tails.ts [seasons]
 *   npx tsx scripts/tails.ts [seasons] --panel 5
 *
 * Every legacy threshold remains visible, but only exact targets computed in
 * docs/nfl-reference.md affect tails.milestonesOff. Panel verdicts pool raw
 * category counts before evaluating Poisson intervals.
 */
import { newGame } from "../lib/core/newGame";
import { advance } from "../lib/core/season/engine";
import { GameState, Player } from "../lib/core/types";
import { emitAll, progress, seedFor } from "./metrics";
import {
  TAIL_CATEGORIES,
  TAIL_KNOWN_OPEN,
  evaluatePanel,
  matchesCategory,
  type TailCategory,
  type TailPanelRun,
} from "./tailsMeasurement";

const SEASONS = Number(process.argv[2] ?? 12);
const panelArg = process.argv.findIndex((arg) => arg === "--panel");
const PANEL = panelArg >= 0 ? Number(process.argv[panelArg + 1]) : 1;

if (!Number.isInteger(SEASONS) || SEASONS <= 0) throw new Error("seasons must be a positive integer");
if (!Number.isInteger(PANEL) || PANEL <= 0) throw new Error("--panel must be a positive integer");

interface Extremes {
  passYds: number;
  passTd: number;
  rushYds: number;
  rushTd: number;
  recYds: number;
  recTd: number;
  sacks: number;
  tackles: number;
  ints: number;
  longFg: number;
  sPassYds: number;
  sRushYds: number;
  sRecYds: number;
  sSacks: number;
  sTackles: number;
  sPassTd: number;
}

function emptyExtremes(): Extremes {
  return {
    passYds: 0,
    passTd: 0,
    rushYds: 0,
    rushTd: 0,
    recYds: 0,
    recTd: 0,
    sacks: 0,
    tackles: 0,
    ints: 0,
    longFg: 0,
    sPassYds: 0,
    sRushYds: 0,
    sRecYds: 0,
    sSacks: 0,
    sTackles: 0,
    sPassTd: 0,
  };
}

function playSeason(state: GameState): void {
  advance(state);
  let games = 0;
  while (state.phase === "regular" && games++ < 40) advance(state);
}

function incrementMatches(
  categories: TailCategory[],
  counts: Record<string, number>,
  record: Record<string, number>,
): void {
  for (const category of categories) {
    if (matchesCategory(category, record)) counts[category.id] = (counts[category.id] ?? 0) + 1;
  }
}

function collectRun(panelIndex: number, extremes: Extremes): TailPanelRun & { games: number } {
  const observed = Object.fromEntries(TAIL_CATEGORIES.map((category) => [category.id, 0]));
  const gameCategories = TAIL_CATEGORIES.filter((category) => category.scope === "game");
  const seasonCategories = TAIL_CATEGORIES.filter((category) => category.scope === "season");
  const panelBase = seedFor(918273) + panelIndex * 104729;
  let games = 0;

  for (let seasonIndex = 0; seasonIndex < SEASONS; seasonIndex++) {
    const state = newGame({ seed: panelBase + seasonIndex * 7919 });
    playSeason(state);

    for (const game of state.games) {
      if (!game.played || !game.boxScore || game.playoffRound !== null) continue;
      games++;
      for (const stats of game.boxScore.players) {
        const raw = stats as unknown as Record<string, number>;
        incrementMatches(gameCategories, observed, raw);
        extremes.passYds = Math.max(extremes.passYds, stats.passYds);
        extremes.passTd = Math.max(extremes.passTd, stats.passTd);
        extremes.rushYds = Math.max(extremes.rushYds, stats.rushYds);
        extremes.rushTd = Math.max(extremes.rushTd, stats.rushTd);
        extremes.recYds = Math.max(extremes.recYds, stats.recYds);
        extremes.recTd = Math.max(extremes.recTd, stats.recTd);
        extremes.sacks = Math.max(extremes.sacks, stats.sacks);
        extremes.tackles = Math.max(extremes.tackles, stats.tackles);
        extremes.ints = Math.max(extremes.ints, stats.ints);
        extremes.longFg = Math.max(extremes.longFg, stats.longFg);
      }
    }

    const season = state.season;
    for (const player of state.players as Player[]) {
      const line = player.stats.find((stats) => stats.season === season);
      if (!line) continue;
      incrementMatches(seasonCategories, observed, line as unknown as Record<string, number>);
      extremes.sPassYds = Math.max(extremes.sPassYds, line.passYds);
      extremes.sPassTd = Math.max(extremes.sPassTd, line.passTd);
      extremes.sRushYds = Math.max(extremes.sRushYds, line.rushYds);
      extremes.sRecYds = Math.max(extremes.sRecYds, line.recYds);
      extremes.sSacks = Math.max(extremes.sSacks, line.sacks);
      extremes.sTackles = Math.max(extremes.sTackles, line.tackles);
    }
    progress(
      `  panel ${panelIndex + 1}/${PANEL} season ${seasonIndex + 1}/${SEASONS} ` +
      `leagueSeason=${state.season} games=${games}`,
    );
  }

  return { seasons: SEASONS, observed, games };
}

function report(scope: "game" | "season", evaluation: ReturnType<typeof evaluatePanel>): void {
  const title = scope === "game" ? "SINGLE GAME" : "FULL SEASON";
  console.log(`\n${title} (${evaluation.seasons} pooled simulated seasons)`);
  console.log(
    `  ${"milestone".padEnd(18)} ${"observed".padStart(9)} ${"expected".padStart(10)}  status / evidence`,
  );
  for (const row of evaluation.rows.filter((item) => item.category.scope === scope)) {
    const expected = row.expected === null ? "—" : row.expected.toFixed(2);
    const interval = row.interval ? `95% [${row.interval.lo},${row.interval.hi}]` : row.category.evidenceGap;
    console.log(
      `  ${row.category.label.padEnd(18)} ${String(row.observed).padStart(9)} ${expected.padStart(10)}  ` +
      `${row.status} · ${interval}`,
    );
  }
}

const extremes = emptyExtremes();
const runs: TailPanelRun[] = [];
let gamesRun = 0;
for (let panelIndex = 0; panelIndex < PANEL; panelIndex++) {
  const run = collectRun(panelIndex, extremes);
  gamesRun += run.games;
  runs.push({ seasons: run.seasons, observed: run.observed });
}

const evaluation = evaluatePanel(TAIL_CATEGORIES, runs);
console.log(
  `\n=== Tail distribution: ${evaluation.seasons} pooled seasons, ${gamesRun} games; ` +
  `${evaluation.gatedCategories} gated / ${evaluation.ungatedCategories} ungated ===`,
);
report("game", evaluation);
report("season", evaluation);

console.log("\nKnown-open diagnostics (not hidden by provenance gating)");
for (const item of TAIL_KNOWN_OPEN) console.log(`  ${item.id}: ${item.detail}`);

console.log("\nBest single game seen (NFL record in brackets)");
console.log(`  passing   ${extremes.passYds} yds [554] · ${extremes.passTd} TD [7]`);
console.log(`  rushing   ${extremes.rushYds} yds [296] · ${extremes.rushTd} TD [6]`);
console.log(`  receiving ${extremes.recYds} yds [336] · ${extremes.recTd} TD [5]`);
console.log(
  `  defense   ${extremes.sacks} sacks [7] · ${extremes.tackles} tackles [~25] · ${extremes.ints} INT [4]`,
);
console.log(`  kicking   ${extremes.longFg} yd FG [66]`);

console.log("\nBest season seen (NFL record in brackets)");
console.log(`  passing   ${extremes.sPassYds} yds [5,477] · ${extremes.sPassTd} TD [55]`);
console.log(`  rushing   ${extremes.sRushYds} yds [2,105]`);
console.log(`  receiving ${extremes.sRecYds} yds [1,964]`);
console.log(`  defense   ${extremes.sSacks} sacks [22.5] · ${extremes.sTackles} tackles [~184]`);

console.log(
  `\n${evaluation.milestonesOff === 0 ? "SOURCED TAILS LOOK RIGHT" : `${evaluation.milestonesOff} sourced milestone frequencies are off`}`,
);

const metrics: Record<string, number> = {
  "tails.seasons": evaluation.seasons,
  "tails.gatedCategories": evaluation.gatedCategories,
  "tails.ungatedCategories": evaluation.ungatedCategories,
  "tails.milestonesOff": evaluation.milestonesOff,
  "tails.gameMilestonesOff": evaluation.gameMilestonesOff,
  "tails.seasonMilestonesOff": evaluation.seasonMilestonesOff,
  "tails.bestGamePassYds": extremes.passYds,
  "tails.bestGameRushYds": extremes.rushYds,
  "tails.bestGameRecYds": extremes.recYds,
  "tails.bestSeasonPassYds": extremes.sPassYds,
  "tails.bestSeasonRushYds": extremes.sRushYds,
  "tails.bestSeasonRecYds": extremes.sRecYds,
  "tails.bestSeasonSacks": extremes.sSacks,
};
for (const row of evaluation.rows) {
  metrics[`tails.category.${row.category.id}.observed`] = row.observed;
  if (row.expected !== null) {
    metrics[`tails.category.${row.category.id}.expected`] = Number(row.expected.toFixed(6));
  }
}
emitAll(metrics);
