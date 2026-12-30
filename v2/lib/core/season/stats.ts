import {
  Game, GameState, GAMES_PER_TEAM, Player, PlayerGameStat, Position, SeasonStatLine, TeamGameStats,
} from "../types";

/**
 * Season stat accumulation.
 *
 * Stats are added incrementally to the player's own season line the moment a
 * game is marked played, inside the same function call. There is no separate
 * "aggregate the season" job that deletes and rebuilds rows — that pattern is
 * what produced played-games-with-no-stats and half-wiped seasons.
 *
 * This module is also the single authority on the SHAPE of a stat row. The
 * three blank constructors below are the only places the field lists are
 * written down, which is what lets `lib/store/codec.ts` drop zero fields on
 * save and put them back on load without the two ever drifting apart.
 */

const STAT_KEYS = [
  "passAtt", "passCmp", "passYds", "passTd", "passInt", "sacked", "sackYds",
  "rushAtt", "rushYds", "rushTd", "fumbles", "fumblesLost",
  "targets", "rec", "recYds", "recTd",
  "tackles", "tfl", "sacks", "ints", "intYds", "passDef", "ff", "fr", "defTd", "safeties", "blk",
  "fgm", "fga", "xpm", "xpa",
  "punts", "puntYds", "puntsInside20",
  "kr", "krYds", "krTd", "pr", "prYds", "prTd",
  "twoPtAtt", "twoPtMade",
  "snaps",
] as const;

/** Season-long "longest" fields take a max, not a sum. */
const MAX_KEYS = ["passLong", "rushLong", "recLong", "puntLong", "krLong", "prLong", "longFg"] as const;

export function blankSeasonLine(season: number, teamId: number | null): SeasonStatLine {
  const line = { season, teamId, games: 0, gamesStarted: 0 } as SeasonStatLine;
  for (const k of STAT_KEYS) (line as unknown as Record<string, number>)[k] = 0;
  for (const k of MAX_KEYS) (line as unknown as Record<string, number>)[k] = 0;
  return line;
}

/**
 * A player's line for one game. Everything a season line carries except the
 * four fields that only make sense once the season is aggregated.
 */
export function blankPlayerGameStat(
  playerId: number, teamId: number, started: boolean
): PlayerGameStat {
  const line = { playerId, teamId, started } as unknown as Record<string, unknown>;
  for (const k of STAT_KEYS) line[k] = 0;
  for (const k of MAX_KEYS) line[k] = 0;
  return line as unknown as PlayerGameStat;
}

export function blankTeamGameStats(): TeamGameStats {
  return {
    points: 0, totalYards: 0, passYards: 0, rushYards: 0,
    firstDowns: 0, passFirstDowns: 0, rushFirstDowns: 0, penaltyFirstDowns: 0,
    turnovers: 0, giveaways: 0, takeaways: 0,
    plays: 0, possessions: 0,
    thirdDownAtt: 0, thirdDownConv: 0, fourthDownAtt: 0, fourthDownConv: 0,
    redZoneAtt: 0, redZoneTd: 0,
    sacksAllowed: 0, sackYardsAllowed: 0,
    penalties: 0, penaltyYards: 0,
    timeOfPossession: 0,
  };
}

export function seasonLine(p: Player, season: number, teamId: number | null): SeasonStatLine {
  let line = p.stats.find((s) => s.season === season);
  if (!line) {
    line = blankSeasonLine(season, teamId);
    p.stats.push(line);
  }
  if (teamId !== null) line.teamId = teamId;
  return line;
}

/** Count only the snaps and production recorded for this club, including
 * former players. A season line can combine games for two teams. */
export function clubLines(state: GameState, teamId: number, season: number) {
  const lines = new Map<number, SeasonStatLine>();
  const games = state.games.filter(g => g.season === season && g.played && !g.playoffRound
    && (g.homeId === teamId || g.awayId === teamId));
  if (!games.length || games.some(g => !g.boxScore)) {
    for (const p of state.players) {
      const line = p.stats.find(l => l.season === season && l.teamId === teamId);
      if (line) lines.set(p.id,line);
    }
    return lines;
  }
  for (const g of games) for (const row of g.boxScore!.players) {
    if (row.teamId !== teamId) continue;
    const line = lines.get(row.playerId) ?? blankSeasonLine(season,teamId);
    accumulateGame(line, row);
    lines.set(row.playerId,line);
  }
  return lines;
}

/** League totals remain one line per year. Never feed club splits back into simulation. */
export function byClub(p: Player, line: SeasonStatLine): SeasonStatLine[] {
  return p.clubStats?.[line.season] ?? [line];
}

/** Older saves have combined totals. Recover splits only from complete boxes. */
export function restoreClubStats(state: GameState): void {
  const games = state.games.filter(g => g.played && !g.playoffRound && g.season === state.season);
  if (!games.length || games.some(g => !g.boxScore)) return;
  const clubs = new Map<number, number>();
  const moved = new Set<number>();
  for (const g of games) for (const row of g.boxScore!.players) {
    if (clubs.has(row.playerId) && clubs.get(row.playerId) !== row.teamId) moved.add(row.playerId);
    clubs.set(row.playerId, row.teamId);
  }
  const rows = new Map<number, SeasonStatLine[]>();
  for (const g of games) for (const row of g.boxScore!.players) {
    if (!moved.has(row.playerId)) continue;
    const parts = rows.get(row.playerId) ?? [];
    addClubGame(parts, g.season, row);
    rows.set(row.playerId, parts);
  }
  for (const p of state.players) {
    const parts = rows.get(p.id);
    if (!parts || p.clubStats?.[state.season]) continue;
    const line = p.stats.find(l => l.season === state.season);
    if (line && parts.reduce((n,l) => n+l.games,0) === line.games)
      (p.clubStats ??= {})[state.season] = parts;
  }
}

function addClubGame(parts: SeasonStatLine[], year: number, gs: PlayerGameStat) {
  let part = parts.find(l => l.teamId === gs.teamId);
  if (!part) {
    part = blankSeasonLine(year, gs.teamId);
    parts.push(part);
  }
  accumulateGame(part, gs);
}

function foldGameStats(byId: Map<number, Player>, game: Game, live: boolean): void {
  for (const gs of game.boxScore!.players) {
    const player = byId.get(gs.playerId);
    if (!player) continue;
    const prior = player.stats.find(l => l.season === game.season);
    let parts = player.clubStats?.[game.season];
    if (!parts && prior?.games && prior.teamId !== gs.teamId) {
      parts = [{ ...prior }];
      (player.clubStats ??= {})[game.season] = parts;
    }
    if (parts) addClubGame(parts, game.season, gs);
    // Replaying old boxes cannot establish what number the player wore.
    if (live && player.number != null && player.teamId === gs.teamId)
      (player.worn ??= {})[gs.teamId] = [game.season, player.number];
    const line = seasonLine(player, game.season, gs.teamId);
    accumulateGame(line, gs);
  }
}

function accumulateGame(line: SeasonStatLine, row: PlayerGameStat): void {
  line.games++;
  if (row.started) line.gamesStarted++;
  for (const k of STAT_KEYS) line[k] += row[k] ?? 0;
  for (const k of MAX_KEYS) line[k] = Math.max(line[k], row[k] ?? 0);
}

function recordPostseasonUsage(state: GameState, game: Game): void {
  const byId = new Map(state.players.map((p) => [p.id, p]));
  for (const line of game.boxScore!.players) {
    const player = byId.get(line.playerId);
    if (!player) continue;
    player.postseasonUsage ??= [];
    let usage = player.postseasonUsage.find((s) => s.season === game.season);
    if (!usage) {
      usage = { season: game.season, teamId: line.teamId, snaps: 0 };
      player.postseasonUsage.push(usage);
    }
    usage.teamId = line.teamId;
    usage.snaps += line.snaps;
  }
}

/** Season and career totals are regular-season only; playoff boxes stay on the game. */
export function applyGameStats(state: GameState, game: Game): void {
  if (!game.boxScore) return;
  if (game.playoffRound !== null) {
    recordPostseasonUsage(state, game);
    return;
  }
  foldGameStats(new Map(state.players.map((p) => [p.id, p])), game, true);
}

/** Repair legacy combined totals only when the full regular-season evidence survives. */
export function rebuildRegularSeasonStats(state: GameState): void {
  const seasons = new Set(state.games
    .filter((g) => g.played && g.playoffRound !== null && g.boxScore)
    .map((g) => g.season));
  for (const season of seasons) {
    const games = state.games.filter((g) => g.season === season && g.playoffRound === null);
    if (games.length !== state.teams.length * GAMES_PER_TEAM / 2 ||
        games.some((g) => !g.played || !g.boxScore)) continue;
    const byId = new Map(state.players.map((p) => [p.id, p]));
    for (const p of state.players) {
      if (p.clubStats) delete p.clubStats[season];
      p.stats = p.stats.filter((s) => s.season !== season);
      if (p.postseasonUsage) p.postseasonUsage = p.postseasonUsage.filter((s) => s.season !== season);
    }
    for (const game of games) foldGameStats(byId, game, false);
    for (const game of state.games) {
      if (game.season === season && game.played && game.playoffRound !== null && game.boxScore) {
        recordPostseasonUsage(state, game);
      }
    }
    const history = state.history.find((h) => h.season === season);
    if (history) {
      for (const key of ["passYds", "rushYds", "recYds", "sacks"] as const) {
        history.leaders[key] = leaders(state, key, season, 1)[0]?.player.id ?? null;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Derived stats
// ---------------------------------------------------------------------------

export function passerRating(l: SeasonStatLine): number {
  if (l.passAtt === 0) return 0;
  const a = clampRating((l.passCmp / l.passAtt - 0.3) * 5);
  const b = clampRating((l.passYds / l.passAtt - 3) * 0.25);
  const c = clampRating((l.passTd / l.passAtt) * 20);
  const d = clampRating(2.375 - (l.passInt / l.passAtt) * 25);
  return Math.round(((a + b + c + d) / 6) * 100 * 10) / 10;
}

function clampRating(v: number): number {
  return Math.max(0, Math.min(2.375, v));
}

export function ypc(l: SeasonStatLine): number {
  return l.rushAtt === 0 ? 0 : Math.round((l.rushYds / l.rushAtt) * 10) / 10;
}

export function ypr(l: SeasonStatLine): number {
  return l.rec === 0 ? 0 : Math.round((l.recYds / l.rec) * 10) / 10;
}

export function cmpPct(l: SeasonStatLine): number {
  return l.passAtt === 0 ? 0 : Math.round((l.passCmp / l.passAtt) * 1000) / 10;
}

export function fgPct(l: SeasonStatLine): number {
  return l.fga === 0 ? 0 : Math.round((l.fgm / l.fga) * 1000) / 10;
}

/** Current-season line for a player, or a zeroed line if they haven't played. */
export function currentLine(p: Player, season: number): SeasonStatLine {
  return p.stats.find((s) => s.season === season) ?? blankSeasonLine(season, p.teamId);
}

/** Development and opportunity count playoff experience as well as regular-season snaps. */
export function playedSnaps(p: Player, season: number): number {
  return currentLine(p, season).snaps + (p.postseasonUsage?.find((s) => s.season === season)?.snaps ?? 0);
}

export function careerTotals(p: Player): SeasonStatLine {
  const total = blankSeasonLine(0, null);
  for (const s of p.stats) {
    total.games += s.games;
    total.gamesStarted += s.gamesStarted;
    for (const k of STAT_KEYS) {
      (total as unknown as Record<string, number>)[k] +=
        (s as unknown as Record<string, number>)[k] ?? 0;
    }
    for (const k of MAX_KEYS) {
      const rec = total as unknown as Record<string, number>;
      rec[k] = Math.max(rec[k] ?? 0, (s as unknown as Record<string, number>)[k] ?? 0);
    }
  }
  return total;
}

// ---------------------------------------------------------------------------
// League leaders
// ---------------------------------------------------------------------------

export type LeaderKey =
  | "passYds" | "passTd" | "rushYds" | "rushTd" | "recYds" | "recTd"
  | "sacks" | "ints" | "tackles";

/** WR/TE/RB — same skill group briefing.ts uses. Receiving boards only. */
export const RECEIVING_LEADER_POS: readonly Position[] = ["WR", "TE", "RB"];

export function isReceivingLeaderPos(pos: Position): boolean {
  return pos === "WR" || pos === "TE" || pos === "RB";
}

export interface LeaderRow {
  player: Player;
  value: number;
  line: SeasonStatLine;
}

export function leaders(
  state: GameState, key: LeaderKey, season = state.season, limit = 10
): LeaderRow[] {
  const receiving = key === "recYds" || key === "recTd";
  const rows: LeaderRow[] = [];
  for (const p of state.players) {
    if (p.prospect) continue;
    if (receiving && !isReceivingLeaderPos(p.pos)) continue;
    const line = p.stats.find((s) => s.season === season);
    if (!line) continue;
    const value = (line as unknown as Record<string, number>)[key] ?? 0;
    if (value <= 0) continue;
    rows.push({ player: p, value, line });
  }
  rows.sort((a, b) => b.value - a.value || a.player.id - b.player.id);
  return rows.slice(0, limit);
}

// ---------------------------------------------------------------------------
// More derived stats
// ---------------------------------------------------------------------------

/** Yards per attempt, the cleanest single measure of passing efficiency. */
export function yardsPerAttempt(l: SeasonStatLine): number {
  return l.passAtt === 0 ? 0 : Math.round((l.passYds / l.passAtt) * 10) / 10;
}

export function catchRate(l: SeasonStatLine): number {
  return l.targets === 0 ? 0 : Math.round((l.rec / l.targets) * 1000) / 10;
}

export function yardsFromScrimmage(l: SeasonStatLine): number {
  return l.rushYds + l.recYds;
}

export function allPurposeYards(l: SeasonStatLine): number {
  return l.rushYds + l.recYds + l.krYds + l.prYds;
}

export function totalTouchdowns(l: SeasonStatLine): number {
  return l.rushTd + l.recTd + l.krTd + l.prTd + l.defTd;
}

export function puntAverage(l: SeasonStatLine): number {
  return l.punts === 0 ? 0 : Math.round((l.puntYds / l.punts) * 10) / 10;
}

export function krAverage(l: SeasonStatLine): number {
  return l.kr === 0 ? 0 : Math.round((l.krYds / l.kr) * 10) / 10;
}

export function prAverage(l: SeasonStatLine): number {
  return l.pr === 0 ? 0 : Math.round((l.prYds / l.pr) * 10) / 10;
}

/** "MM:SS" from a seconds count, for time of possession. */
export function clockString(seconds: number): string {
  const total = Math.round(Math.max(0, seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
