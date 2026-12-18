import { refreshDepthCharts } from "./generate";
import { Rng } from "./rng";
import { generateSchedule } from "./schedule";
import { applyGameStats, blankSeasonLine } from "./season/stats";
import { simulateGame } from "./sim/game";
import type { GameState } from "./types";

/**
 * Only run on confirmation, never when switching previews or loading a save.
 * Play one isolated season. Replace rookie slots with unsigned veterans of
 * the same position, then anonymous stand-ins for any remaining vacancies.
 * Only the previous season lines follow real veterans into the new save.
 */
export function* simulatePriorSeason(state: GameState) {
  const rng = new Rng(state.seed ^ 79372);
  const past = structuredClone(state);
  past.season--;
  past.phase = "regular";
  past.userTeamId = -1;
  if (past.settings) delete past.settings.difficulty;
  const free = rng.shuffle(past.players.filter(p => p.teamId === null && !p.prospect && p.yearsPro > 0));
  past.players = past.players.filter(p => p.teamId !== null).map(p => {
    if (p.yearsPro) return p;
    const index = free.findIndex(v => v.pos === p.pos);
    if (index === -1) return { ...p, id: past.nextPlayerId++ };
    const [replacement] = free.splice(index, 1);
    replacement.teamId = p.teamId;
    return replacement;
  });
  for (const p of past.players) {
    p.age--;
    p.yearsPro = Math.max(0, p.yearsPro - 1);
  }
  refreshDepthCharts(past, true);
  for (const game of generateSchedule(past, rng)) {
    if (game.week !== past.week) {
      past.week = game.week;
      yield past.week;
    }
    const result = simulateGame(past, game, rng);
    game.boxScore = result.box;
    game.played = true;
    game.homeScore = result.homeScore;
    game.awayScore = result.awayScore;
    applyGameStats(past, game);
  }
  const previous = new Map(past.players.map(p => [p.id, p]));
  for (const p of state.players) {
    if (p.prospect || !p.yearsPro) continue;
    const veteran = previous.get(p.id);
    p.priorSeason = veteran?.stats[0] ?? blankSeasonLine(past.season, veteran?.teamId ?? null);
  }
}
