import { GameState, Player } from "../core/types";
import { retiredSeasonOf } from "../core/hallOfFame";

/**
 * A retired player is not a free agent. `teamId` is null for both, so every
 * view that branches on `teamId === null` must ask this first. Read-only.
 */
export function isRetiredPlayer(p: Player): boolean {
  return p.retired && !p.prospect;
}

export interface RetiredSummary {
  /** Recap year he retired (stored, else his last played season). */
  retiredSeason: number | null;
  /** Club on his most recent season line. */
  lastTeamId: number | null;
  seasons: number;
  games: number;
  gamesStarted: number;
}

export function retiredSummary(p: Player): RetiredSummary | null {
  if (!isRetiredPlayer(p)) return null;
  const lines = p.stats.slice().sort((a, b) => a.season - b.season);
  const lastWithClub = lines.filter((l) => l.teamId !== null && l.games > 0).at(-1)
    ?? lines.filter((l) => l.teamId !== null).at(-1);
  return {
    retiredSeason: retiredSeasonOf(p),
    lastTeamId: lastWithClub?.teamId ?? null,
    seasons: new Set(lines.filter((l) => l.games > 0).map((l) => l.season)).size,
    games: lines.reduce((n, l) => n + l.games, 0),
    gamesStarted: lines.reduce((n, l) => n + l.gamesStarted, 0),
  };
}

/** "Retired after 2028 · last club NO" — the player-page subtitle. */
export function retiredLine(state: GameState, p: Player): string {
  const s = retiredSummary(p);
  if (!s) return "";
  const club = s.lastTeamId !== null ? state.teams[s.lastTeamId] : null;
  const when = s.retiredSeason !== null ? `Retired after ${s.retiredSeason}` : "Retired";
  return club ? `${when} · last club ${club.abbr}` : when;
}
