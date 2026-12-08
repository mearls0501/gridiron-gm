/**
 * Stat integrity + realism.
 *
 * `--smoke` runs one deterministic season for the fast gate. The default and
 * `--full` run the fixed 60-season panel used for leaderboard verdicts. The
 * full panel owns its seeds so an outer gate panel cannot multiply or rephase
 * it. No simulation constants or RNG behavior live here.
 */
import { newGame } from "../lib/core/newGame";
import { advance } from "../lib/core/season/engine";
import { GameState, Player } from "../lib/core/types";
import { emitAll, progress } from "./metrics";
import {
  LeaderboardMetrics,
  aggregateLeaderboardMetrics,
  composeStatcheckVerdict,
  leaderboardMetrics,
  statcheckSeeds,
} from "./statcheck-measurement";

const mode = process.argv.includes("--smoke") ? "smoke" : "full";
const requestedGateSeed = Number(process.env.GG_SEED);
const seeds = statcheckSeeds(mode, requestedGateSeed);

const KEYS = ["passAtt", "passCmp", "passYds", "passTd", "passInt", "rushAtt", "rushYds", "rushTd",
  "targets", "rec", "recYds", "recTd", "tackles", "sacks", "ints", "fgm", "fga", "xpm", "xpa", "punts"] as const;

type Metrics = Record<string, number>;

function simulateSeason(seed: number): GameState {
  const state = newGame({ seed });
  advance(state);
  let weeks = 0;
  while (state.phase === "regular" && weeks++ < 40) advance(state);
  return state;
}

function measureSeason(state: GameState): Metrics {
  const summed = new Map<number, Record<string, number>>();
  const gamesPlayed = new Map<number, number>();
  for (const game of state.games) {
    if (!game.played || !game.boxScore) continue;
    for (const playerStats of game.boxScore.players) {
      let accumulator = summed.get(playerStats.playerId);
      if (!accumulator) {
        accumulator = {};
        for (const key of KEYS) accumulator[key] = 0;
        summed.set(playerStats.playerId, accumulator);
      }
      for (const key of KEYS) {
        accumulator[key] += (playerStats as unknown as Record<string, number>)[key] ?? 0;
      }
      gamesPlayed.set(playerStats.playerId, (gamesPlayed.get(playerStats.playerId) ?? 0) + 1);
    }
  }

  let fieldMismatches = 0;
  let gameCounterDrift = 0;
  let playersWithStats = 0;
  for (const player of state.players) {
    const seasonLine = player.stats.find((stats) => stats.season === state.season);
    const accumulator = summed.get(player.id);
    if (!accumulator) continue;
    if (!seasonLine) {
      fieldMismatches++;
      continue;
    }
    playersWithStats++;
    for (const key of KEYS) {
      if ((seasonLine as unknown as Record<string, number>)[key] !== accumulator[key]) {
        fieldMismatches++;
      }
    }
    if (seasonLine.games !== gamesPlayed.get(player.id)) gameCounterDrift++;
  }

  const line = (player: Player) => player.stats.find((stats) => stats.season === state.season)!;
  const players = state.players.filter((player) =>
    player.stats.some((stats) => stats.season === state.season),
  );
  const top = (key: string, count = 3) => players
    .filter((player) => (line(player) as unknown as Record<string, number>)[key] > 0)
    .sort((a, b) =>
      (line(b) as unknown as Record<string, number>)[key] -
      (line(a) as unknown as Record<string, number>)[key],
    )
    .slice(0, count);
  const lead = (key: string) => {
    const player = top(key, 1)[0];
    return player ? ((line(player) as unknown as Record<string, number>)[key] ?? 0) : 0;
  };
  const countOver = (key: string, threshold: number) => players.filter((player) =>
    ((line(player) as unknown as Record<string, number>)[key] ?? 0) >= threshold,
  ).length;

  let maxGamePassYds = 0;
  let maxGameRushYds = 0;
  let maxGameRecYds = 0;
  let maxGameSacks = 0;
  let implausibleLines = 0;
  const scores: number[] = [];
  const teamAttempts = new Map<number, { passAtt: number; rushAtt: number }>();
  for (const game of state.games) {
    if (!game.played || !game.boxScore) continue;
    scores.push(game.homeScore, game.awayScore);
    for (const playerStats of game.boxScore.players) {
      maxGamePassYds = Math.max(maxGamePassYds, playerStats.passYds);
      maxGameRushYds = Math.max(maxGameRushYds, playerStats.rushYds);
      maxGameRecYds = Math.max(maxGameRecYds, playerStats.recYds);
      maxGameSacks = Math.max(maxGameSacks, playerStats.sacks);
      if (playerStats.passYds > 600 || playerStats.rushYds > 350 ||
          playerStats.recYds > 350 || playerStats.sacks > 7) {
        implausibleLines++;
      }
      const attempts = teamAttempts.get(playerStats.teamId) ?? { passAtt: 0, rushAtt: 0 };
      attempts.passAtt += playerStats.passAtt;
      attempts.rushAtt += playerStats.rushAtt;
      teamAttempts.set(playerStats.teamId, attempts);
    }
  }

  const board = leaderboardMetrics({
    players: players.map((player) => ({
      passYds: line(player).passYds,
      rushYds: line(player).rushYds,
      rushAtt: line(player).rushAtt,
      recYds: line(player).recYds,
      targets: line(player).targets,
      rec: line(player).rec,
    })),
    teams: [...teamAttempts.values()],
  });
  const meanScore = scores.reduce((sum, score) => sum + score, 0) / scores.length;

  return {
    "statcheck.fieldMismatches": fieldMismatches,
    "statcheck.gameCounterDrift": gameCounterDrift,
    "statcheck.implausibleLines": implausibleLines,
    "statcheck.playersWithStats": playersWithStats,
    "statcheck.maxGamePassYds": maxGamePassYds,
    "statcheck.maxGameRushYds": maxGameRushYds,
    "statcheck.maxGameRecYds": maxGameRecYds,
    "statcheck.maxGameSacks": maxGameSacks,
    "statcheck.leadPassYds": lead("passYds"),
    "statcheck.leadRushYds": lead("rushYds"),
    "statcheck.leadRecYds": lead("recYds"),
    "statcheck.leadSacks": lead("sacks"),
    "statcheck.leadTackles": lead("tackles"),
    "statcheck.meanTeamScore": meanScore,
    "statcheck.shutouts": scores.filter((score) => score === 0).length,
    "statcheck.fortyPlusGames": scores.filter((score) => score >= 40).length,
    "statcheck.qb5PassYds": board.qb5PassYds,
    "statcheck.qb10PassYds": board.qb10PassYds,
    "statcheck.qb20PassYds": board.qb20PassYds,
    "statcheck.rb5RushYds": board.rb5RushYds,
    "statcheck.rb5RushAtt": board.rb5RushAtt,
    "statcheck.rb5RushYpc": board.rb5RushYpc,
    "statcheck.wr10RecYds": board.wr10RecYds,
    "statcheck.wr10Targets": board.wr10Targets,
    "statcheck.wr10Receptions": board.wr10Receptions,
    "statcheck.wr10Ypt": board.wr10Ypt,
    "statcheck.meanTeamPassAtt": board.meanTeamPassAtt,
    "statcheck.meanTeamRushAtt": board.meanTeamRushAtt,
    "statcheck.rushers1700": countOver("rushYds", 1700),
    "statcheck.passers4800": countOver("passYds", 4800),
  };
}

const seasonMetrics: Metrics[] = [];
for (const [index, seed] of seeds.entries()) {
  if (seeds.length > 1) progress(`[statcheck] season ${index + 1}/${seeds.length}`);
  seasonMetrics.push(measureSeason(simulateSeason(seed)));
}
// The first five entries are exactly the old full-gate seed sample. Preserve
// that source for every existing metric except the two diagnosed noisy ranks.
// QB ranks therefore act as controls for this measurement-only repair. The
// stable panel owns RB5, receiving #10, their decomposition, and team volume.
const measured = composeStatcheckVerdict(seasonMetrics, mode);

const board = aggregateLeaderboardMetrics(seasonMetrics.map((metrics) => ({
  qb5PassYds: metrics["statcheck.qb5PassYds"],
  qb10PassYds: metrics["statcheck.qb10PassYds"],
  qb20PassYds: metrics["statcheck.qb20PassYds"],
  rb5RushYds: metrics["statcheck.rb5RushYds"],
  rb5RushAtt: metrics["statcheck.rb5RushAtt"],
  rb5RushYpc: metrics["statcheck.rb5RushYpc"],
  wr10RecYds: metrics["statcheck.wr10RecYds"],
  wr10Targets: metrics["statcheck.wr10Targets"],
  wr10Receptions: metrics["statcheck.wr10Receptions"],
  wr10Ypt: metrics["statcheck.wr10Ypt"],
  meanTeamPassAtt: metrics["statcheck.meanTeamPassAtt"],
  meanTeamRushAtt: metrics["statcheck.meanTeamRushAtt"],
} satisfies LeaderboardMetrics)));

console.log(`\n[statcheck ${mode}] ${seeds.length} deterministic season${seeds.length === 1 ? "" : "s"}`);
console.log(`  persistence audit: ${measured["statcheck.fieldMismatches"]} field mismatches, ${measured["statcheck.gameCounterDrift"]} game-counter drift`);
console.log(`  QB leaderboard (preserved control): #5 ${measured["statcheck.qb5PassYds"].toFixed(2)} · #10 ${measured["statcheck.qb10PassYds"].toFixed(2)} · #20 ${measured["statcheck.qb20PassYds"].toFixed(2)}`);
console.log(`  RB #5: ${board.rb5RushYds.toFixed(2)} yds · ${board.rb5RushAtt.toFixed(2)} carries · ${board.rb5RushYpc.toFixed(3)} YPC`);
console.log(`  receiving #10: ${board.wr10RecYds.toFixed(2)} yds · ${board.wr10Targets.toFixed(2)} targets · ${board.wr10Receptions.toFixed(2)} rec · ${board.wr10Ypt.toFixed(3)} YPT`);
console.log(`  team volume: ${board.meanTeamPassAtt.toFixed(2)} pass attempts · ${board.meanTeamRushAtt.toFixed(2)} rush attempts`);

emitAll(measured);
