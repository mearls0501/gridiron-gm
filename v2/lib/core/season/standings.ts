import { GameState, TeamRecord, Conference, PlayoffSeed } from "../types";
import { computeRecords, winPct } from "../select";
import { DIVISIONS, divisionName } from "../names";

/**
 * Standings and playoff seeding.
 *
 * Seeding is computed from actual game results every time it is asked for.
 * There is no cached standings table that can drift out of sync — the old build
 * seeded a zeroed table at the season rollover, never updated it, and every
 * tiebreak fell through to a coin flip.
 */

export interface SortedTeam {
  rec: TeamRecord;
  pct: number;
}

function headToHead(state: GameState, a: number, b: number, season: number): number {
  let aw = 0;
  let bw = 0;
  for (const g of state.games) {
    if (g.season !== season || !g.played || g.playoffRound !== null) continue;
    const involves =
      (g.homeId === a && g.awayId === b) || (g.homeId === b && g.awayId === a);
    if (!involves) continue;
    if (g.homeScore === g.awayScore) continue;
    const winner = g.homeScore > g.awayScore ? g.homeId : g.awayId;
    if (winner === a) aw++;
    else bw++;
  }
  return aw - bw;
}

function divPct(r: TeamRecord): number {
  const n = r.divW + r.divL + r.divT;
  return n === 0 ? 0 : (r.divW + r.divT * 0.5) / n;
}

function confPct(r: TeamRecord): number {
  const n = r.confW + r.confL + r.confT;
  return n === 0 ? 0 : (r.confW + r.confT * 0.5) / n;
}

/**
 * NFL-style tiebreakers, applied in order:
 * win pct -> head to head -> division record -> conference record -> point
 * differential -> points for -> team id (stable, never random).
 */
export function compareTeams(
  state: GameState, a: TeamRecord, b: TeamRecord, season: number, sameDivision: boolean
): number {
  return compareTeamsCore(state, a, b, season, sameDivision) || (a.teamId - b.teamId);
}

/**
 * The tiebreak chain WITHOUT the team-id fallback — returns 0 when two teams
 * are genuinely indistinguishable. Standings need a stable final answer, so
 * `compareTeams` appends the id. The draft order must not: sorting descending
 * meant team 0 lost every single tie for twenty years running, which is a real
 * (if small) structural penalty on one franchise.
 */
export function compareTeamsCore(
  state: GameState, a: TeamRecord, b: TeamRecord, season: number, sameDivision: boolean
): number {
  const pa = winPct(a);
  const pb = winPct(b);
  if (pa !== pb) return pb - pa;

  const h2h = headToHead(state, a.teamId, b.teamId, season);
  if (h2h !== 0) return -h2h;

  if (sameDivision) {
    const da = divPct(a);
    const db = divPct(b);
    if (da !== db) return db - da;
  }

  const ca = confPct(a);
  const cb = confPct(b);
  if (ca !== cb) return cb - ca;

  const diffA = a.pf - a.pa;
  const diffB = b.pf - b.pa;
  if (diffA !== diffB) return diffB - diffA;

  if (a.pf !== b.pf) return b.pf - a.pf;

  return 0;
}

/**
 * Deterministic, season-varying tiebreak. Never Math.random(), but it must not
 * be a constant either or the same franchise is punished every year.
 */
function coinToss(season: number, teamId: number): number {
  let h = (Math.imul(season, 2654435761) + Math.imul(teamId + 1, 40503)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return h >>> 0;
}

export function divisionStandings(
  state: GameState, division: string, season = state.season
): TeamRecord[] {
  const recs = computeRecords(state, season);
  const teams = state.teams.filter((t) => t.division === division);
  return teams
    .map((t) => recs.get(t.id)!)
    .sort((a, b) => compareTeams(state, a, b, season, true));
}

const PLACE = ["st", "nd", "rd", "th"];

/** "1st in Frontier East" from a place and a stored division key. */
export function divisionPlaceLabel(place: number, division: string): string {
  return `${place}${PLACE[Math.min(place - 1, 3)]} in ${divisionName(division)}`;
}

/**
 * Final division place for every club, from the full tiebreak chain.
 * Call this while the season's games are still on the save: head-to-head
 * reads those games, and a later recompute cannot see them.
 */
export function stampDivisionPlaces(state: GameState, standings: TeamRecord[], season: number): void {
  const byId = new Map(standings.map((r) => [r.teamId, r]));
  const seen = new Set<string>();
  for (const team of state.teams) {
    if (seen.has(team.division)) continue;
    seen.add(team.division);
    divisionStandings(state, team.division, season).forEach((r, i) => {
      const row = byId.get(r.teamId);
      if (row) row.divisionPlace = i + 1;
    });
  }
}

/**
 * Division place in the same order as `divisionStandings` / the playoff
 * seeds. `records` is the table to sort — live games, or a history snapshot
 * when that season's games are already gone. Point differential alone is not
 * the order. A row that already carries `divisionPlace` is not re-sorted:
 * head-to-head is gone once the games are.
 */
export function divisionRankLabelFrom(
  state: GameState, teamId: number, records: TeamRecord[], season: number,
): string | null {
  const team = state.teams[teamId];
  if (!team) return null;
  const stored = records.find((r) => r.teamId === teamId)?.divisionPlace;
  if (stored != null) return divisionPlaceLabel(stored, team.division);
  const peers = records.filter((r) => state.teams[r.teamId]?.division === team.division);
  peers.sort((a, b) => compareTeams(state, a, b, season, true));
  const rank = peers.findIndex((r) => r.teamId === teamId) + 1;
  if (rank <= 0) return null;
  return divisionPlaceLabel(rank, team.division);
}

export function divisionRankLabel(
  state: GameState, teamId: number, season = state.season,
): string | null {
  const team = state.teams[teamId];
  if (!team) return null;
  return divisionRankLabelFrom(state, teamId, divisionStandings(state, team.division, season), season);
}

export function conferenceStandings(
  state: GameState, conf: Conference, season = state.season
): TeamRecord[] {
  const recs = computeRecords(state, season);
  return state.teams
    .filter((t) => t.conference === conf)
    .map((t) => recs.get(t.id)!)
    .sort((a, b) => compareTeams(state, a, b, season, false));
}

export function leagueStandings(state: GameState, season = state.season): TeamRecord[] {
  const recs = computeRecords(state, season);
  return state.teams
    .map((t) => recs.get(t.id)!)
    .sort((a, b) => compareTeams(state, a, b, season, false));
}

/** True once anyone has a regular-season result. Week 0 (and week 1
 *  before kickoff) is all 0-0, so `computeSeeds` and division rank are
 *  just the team-id tiebreak — a made-up picture. Archived seasons
 *  read the stored table, so they still count. */
export function seasonHasResults(state: GameState, season = state.season): boolean {
  for (const r of computeRecords(state, season).values()) {
    if (r.w + r.l + r.t > 0) return true;
  }
  return false;
}

/**
 * Seven seeds per conference: four division winners ordered by record, then the
 * three best remaining teams.
 */
export function computeSeeds(state: GameState, season = state.season): PlayoffSeed[] {
  const out: PlayoffSeed[] = [];

  for (const conf of ["AFC", "NFC"] as Conference[]) {
    const divs = DIVISIONS.filter((d) => d.startsWith(conf));
    const winners: TeamRecord[] = [];
    const winnerIds = new Set<number>();

    for (const d of divs) {
      const s = divisionStandings(state, d, season);
      if (s.length > 0) {
        winners.push(s[0]);
        winnerIds.add(s[0].teamId);
      }
    }
    winners.sort((a, b) => compareTeams(state, a, b, season, false));

    const rest = conferenceStandings(state, conf, season).filter(
      (r) => !winnerIds.has(r.teamId)
    );
    const wildcards = rest.slice(0, 3);

    [...winners, ...wildcards].forEach((r, i) => {
      out.push({ teamId: r.teamId, seed: i + 1, conference: conf });
    });
  }

  return out;
}

/** Reverse standings order — worst team picks first. */
export function draftOrder(state: GameState, season: number): number[] {
  const champion = state.history.find((h) => h.season === season)?.championId ?? null;
  const runnerUp = state.history.find((h) => h.season === season)?.runnerUpId ?? null;

  const ordered = leagueStandings(state, season)
    .slice()
    .sort(
      (a, b) =>
        compareTeamsCore(state, b, a, season, false) || // ascending = worst first
        coinToss(season, a.teamId) - coinToss(season, b.teamId)
    );

  const ids = ordered.map((r) => r.teamId);

  // The Super Bowl participants always pick last, regardless of record.
  const withoutFinalists = ids.filter((id) => id !== champion && id !== runnerUp);
  if (runnerUp != null) withoutFinalists.push(runnerUp);
  if (champion != null) withoutFinalists.push(champion);
  return withoutFinalists;
}
