import { canFocus } from "./staff";
import { recordLedger } from "./ledger";
import {
  GAMEDAY_ACTIVE_LIMIT, GAMEDAY_ACTIVE_LIMIT_EIGHT_OL, GAMEDAY_OL_FOR_EXTRA,
  GameState, GAMES_PER_TEAM, REGULAR_SEASON_WEEKS, POSITION_GROUP, Player, ROTATION, STARTERS, Team,
} from "./types";
import { isHoldoutInactive } from "./psychology";
import { computeRecords, isActiveRoster, rosterCount } from "./select";
import { RosterMoveResult } from "./rosterStatus";
import { playerById, teamPool } from "./rosterIndex";

export function isSat(team: Team, playerId: number): boolean {
  const list = team.inactives;
  return !!list && list.includes(playerId);
}

export function isGamedayOl(p: Player): boolean {
  return POSITION_GROUP[p.pos] === "OL";
}

export function olOnActive53(state: GameState, teamId: number): number {
  let n = 0;
  for (const p of teamPool(state, teamId)) {
    if (p.teamId === teamId && !p.retired && !p.prospect && isActiveRoster(p) && isGamedayOl(p)) n++;
  }
  return n;
}

export function gamedayActiveCap(state: GameState, teamId: number): number {
  return olOnActive53(state, teamId) >= GAMEDAY_OL_FOR_EXTRA
    ? GAMEDAY_ACTIVE_LIMIT_EIGHT_OL
    : GAMEDAY_ACTIVE_LIMIT;
}

export function inactiveRequirement(state: GameState, teamId: number): number {
  return Math.max(0, rosterCount(state, teamId) - gamedayActiveCap(state, teamId));
}

/** Injured-on-53 already miss the game and count toward the sit requirement. */
export function injuredOnActive53(state: GameState, teamId: number): Player[] {
  return teamPool(state, teamId).filter(
    (p) =>
      p.teamId === teamId && !p.retired && !p.prospect && isActiveRoster(p) && p.injuryWeeks > 0
  );
}

export function holdoutsOnActive53(state: GameState, teamId: number): Player[] {
  return teamPool(state, teamId).filter(
    (p) =>
      p.teamId === teamId && !p.retired && !p.prospect && isActiveRoster(p) && isHoldoutInactive(state, p)
  );
}

/** Force-sit live holdouts. They stay on the 53 and count toward the 47/48. */
export function sitHoldouts(state: GameState, teamId: number): void {
  const team = state.teams[teamId];
  if (!team) return;
  for (const p of holdoutsOnActive53(state, teamId)) {
    if (isSat(team, p.id)) continue;
    if (!team.inactives) team.inactives = [];
    team.inactives.push(p.id);
    if (!state.seasonCounters) state.seasonCounters = {};
    state.seasonCounters.holdoutGamesMissed = (state.seasonCounters.holdoutGamesMissed ?? 0) + 1;
  }
}

export function creditedInactives(state: GameState, teamId: number): number {
  const ids = new Set<number>();
  for (const p of injuredOnActive53(state, teamId)) ids.add(p.id);
  for (const id of state.teams[teamId].inactives ?? []) ids.add(id);
  return ids.size;
}

export function stillNeedToSit(state: GameState, teamId: number): number {
  return Math.max(0, inactiveRequirement(state, teamId) - creditedInactives(state, teamId));
}

export function gamedayInactiveView(state: GameState, teamId: number) {
  const ol = olOnActive53(state, teamId);
  const eightOl = ol >= GAMEDAY_OL_FOR_EXTRA;
  return {
    cap: gamedayActiveCap(state, teamId),
    need: inactiveRequirement(state, teamId),
    injured: injuredOnActive53(state, teamId).length,
    sat: (state.teams[teamId].inactives ?? []).length,
    credited: creditedInactives(state, teamId),
    stillNeed: stillNeedToSit(state, teamId),
    ol,
    eightOl,
  };
}

function healthyActiveAtPos(
  state: GameState, teamId: number, pos: Player["pos"], extraSat?: number
): Player[] {
  const team = state.teams[teamId];
  return teamPool(state, teamId).filter(
    (p) =>
      p.teamId === teamId &&
      p.pos === pos &&
      !p.retired &&
      !p.prospect &&
      isActiveRoster(p) &&
      p.injuryWeeks <= 0 &&
      !isSat(team, p.id) &&
      p.id !== extraSat
  );
}

export function canSit(state: GameState, p: Player): boolean {
  if (p.teamId === null || p.retired || p.prospect || !isActiveRoster(p)) return false;
  if (isSat(state.teams[p.teamId], p.id)) return false;
  if (p.injuryWeeks > 0) return true;
  return healthyActiveAtPos(state, p.teamId, p.pos, p.id).length > 0;
}

export function sitPlayer(state: GameState, playerId: number): RosterMoveResult {
  const p = playerById(state, playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.teamId === null || p.retired || p.prospect) {
    return { ok: false, reason: "Player is not on a roster." };
  }
  if (!isActiveRoster(p)) return { ok: false, reason: "Player is not on the active roster." };
  const team = state.teams[p.teamId];
  if (isSat(team, p.id)) return { ok: false, reason: "Already inactive this week." };
  if (p.injuryWeeks <= 0 && healthyActiveAtPos(state, p.teamId, p.pos, p.id).length === 0) {
    return { ok: false, reason: `Sitting ${p.firstName} ${p.lastName} would leave no healthy active ${p.pos} to play.` };
  }
  if (!team.inactives) team.inactives = [];
  team.inactives.push(p.id);
  return { ok: true };
}

export function activateFromInactive(state: GameState, playerId: number): RosterMoveResult {
  const p = playerById(state, playerId);
  if (!p || p.teamId === null) return { ok: false, reason: "No such player" };
  const team = state.teams[p.teamId];
  if (!isSat(team, p.id)) return { ok: false, reason: "Player is not inactive." };
  team.inactives = team.inactives!.filter((id) => id !== p.id);
  if (team.inactives.length === 0) delete team.inactives;
  return { ok: true };
}

export function clearInactives(state: GameState): void {
  for (const t of state.teams) {
    if (t.inactives) delete t.inactives;
  }
}

/** Healthy actives Play Week would scratch, deepest and lowest-rated first. */
export function scratchCandidates(state: GameState, teamId: number): Player[] {
  const team = state.teams[teamId];
  const chartRank = (p: Player): number => {
    const chart = team.depthChart[p.pos] ?? [];
    const i = chart.indexOf(p.id);
    return i < 0 ? 99 : i;
  };
  const candidates: Player[] = [];
  for (const p of teamPool(state, teamId)) {
    if (p.teamId !== teamId || p.retired || p.prospect || !isActiveRoster(p)) continue;
    if (p.injuryWeeks > 0) continue;
    if (isSat(team, p.id)) continue;
    if (!canSit(state, p)) continue;
    if (state.economyVersion === 2 && teamId !== state.userTeamId &&
        healthyActiveAtPos(state,teamId,p.pos,p.id).length < STARTERS[p.pos]) continue;
    candidates.push(p);
  }
  candidates.sort((a, b) => {
    const aDeep = chartRank(a) >= ROTATION[a.pos] ? 1 : 0;
    const bDeep = chartRank(b) >= ROTATION[b.pos] ? 1 : 0;
    if (aDeep !== bDeep) return bDeep - aDeep;
    if (state.economyVersion === 2 && teamId !== state.userTeamId && aDeep) {
      // Rotate the last reserve jerseys. A close competition should not
      // scratch the same young lineman for an entire season.
      const priority = (p:Player) => p.ovr + ((p.id+state.week)%3===0 ? 4 : 0)
        + (team.devFocus?.includes(p.id) && canFocus(p) ? 5 : 0) + (p.yearsPro < 2 ? 2 : 0);
      if (priority(a)!==priority(b)) return priority(a)-priority(b);
    }
    if (a.ovr !== b.ovr) return a.ovr - b.ovr;
    return a.id - b.id;
  });
  return candidates;
}

function nextCpuScratch(state: GameState, teamId: number): Player | undefined {
  return scratchCandidates(state, teamId)[0];
}

// A replacement can earn another start. A bye preserves the trial, but
// injury relief, holdouts and resting starters never start one.
function tryReplacement(state: GameState, team: Team, qb: Player, next: Player): boolean {
  if (qb.yearsPro < 1) return false;
  if (next.ovr < qb.ovr - 12 || isHoldoutInactive(state, next)) return false;
  const recent = state.games.filter(g => g.season === state.season && g.played && !g.playoffRound &&
    (g.homeId === team.id || g.awayId === team.id)).sort((a,b) => b.week - a.week).slice(0, 3);
  const trial = team.qbTrial;
  const last = recent[0];
  if (trial?.season === state.season && trial.week === last?.week &&
      trial.incumbent === qb.id && trial.replacement === next.id && last.boxScore?.inactives?.includes(qb.id)) {
    const line = last.boxScore.players.find(p => p.teamId === team.id && p.playerId === next.id);
    const won = last.homeId === team.id ? last.homeScore > last.awayScore : last.awayScore > last.homeScore;
    return !!line?.started && line.passAtt >= 15 && line.passInt <= line.passTd &&
      line.passYds >= (won ? 5.5 : 7) * line.passAtt;
  }
  if (state.week === REGULAR_SEASON_WEEKS) return false;
  if (recent.length < 3) return false;
  let attempts = 0, yards = 0, touchdowns = 0, picks = 0, losses = 0;
  for (const g of recent) {
    const line = g.boxScore?.players.find(p => p.teamId === team.id && p.playerId === qb.id);
    if (!line?.started || line.passAtt < 15) return false;
    attempts += line.passAtt;
    yards += line.passYds;
    touchdowns += line.passTd;
    picks += line.passInt;
    if (g.homeId === team.id ? g.homeScore < g.awayScore : g.awayScore < g.homeScore) losses++;
  }
  return losses >= 2 && attempts >= 75 && yards < 6.5 * attempts && picks >= 2 && picks >= touchdowns;
}

// Protect a veteran in a dead rubber. A tie in the standings is never
// treated as settled. A healthy alternative must still be able to dress.
function considerQbScratch(state: GameState, team: Team): void {
  if (state.phase !== "regular" || state.week < 5 ||
      team.id === state.userTeamId) return;
  const id = team.depthChart.QB?.[0];
  if (id === undefined) return;
  const qb = playerById(state, id);
  if (!qb || qb.teamId !== team.id || qb.pos !== "QB" || qb.injuryWeeks || !canSit(state, qb)) return;
  const options = healthyActiveAtPos(state, team.id, "QB", qb.id);
  const next = team.depthChart.QB.map(id => options.find(p => p.id === id)).find(p => p);
  if (next && tryReplacement(state, team, qb, next) && sitPlayer(state, qb.id).ok) {
    team.qbTrial = { season: state.season, week: state.week, incumbent: qb.id, replacement: next.id };
    return;
  }
  if (state.week < REGULAR_SEASON_WEEKS - 1) return;
  const line = qb.stats.find(l => l.season === state.season);
  if (!line || line.passAtt < 150) return;

  const records = computeRecords(state);
  const wins = (t: Team) => {
    const r = records.get(t.id)!;
    return r.w + r.t / 2;
  };
  const remaining = (t: Team) => {
    const r = records.get(t.id)!;
    return GAMES_PER_TEAM - r.w - r.l - r.t;
  };
  const rivals = state.teams.filter(t => t.conference === team.conference && t.id !== team.id);
  const lockedBye = remaining(team) === 1 && rivals.every(t => wins(t) + remaining(t) < wins(team));
  const ahead = rivals.filter(t => wins(t) > wins(team) + remaining(team));
  // At most four of the clubs ahead can leave the wild-card race as division winners.
  const eliminated = ahead.some(t => t.division === team.division) &&
    ahead.length - new Set(ahead.map(t => t.division)).size >= 3;
  const protect = qb.age >= 34 || (qb.age >= 32 && line.games < GAMES_PER_TEAM - remaining(team));
  if (lockedBye || (eliminated && protect)) sitPlayer(state, qb.id);
}

/** Sit remaining extras so the club is at the 47/48 gameday cap. */
export function fillGamedayInactives(state: GameState, teamId: number): void {
  if (state.phase !== "regular" && state.phase !== "playoffs") return;
  const before = teamId === state.userTeamId ? new Set(state.teams[teamId]?.inactives ?? []) : null;
  sitHoldouts(state, teamId);
  considerQbScratch(state, state.teams[teamId]);
  while (stillNeedToSit(state, teamId) > 0) {
    const pick = nextCpuScratch(state, teamId);
    if (!pick) break;
    const res = sitPlayer(state, pick.id);
    if (!res.ok) break;
  }
  // The user's scratches the game chose: one ledger row per kickoff.
  if (before) {
    const sat = (state.teams[teamId].inactives ?? []).filter((id) => !before.has(id));
    if (sat.length) recordLedger(state, { k: "inactives", a: 1, c: "gameday", p: sat });
  }
}

export function declareGamedayInactives(state: GameState, teamIds: Iterable<number>): void {
  for (const id of teamIds) fillGamedayInactives(state, id);
}
