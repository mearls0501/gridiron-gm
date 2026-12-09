import type { GameState, Player } from "./types";

/**
 * A per-club view of `state.players`, for the engine's hot loops only.
 *
 * Retirees stay in `state.players` (invariant 4), so by season 20 the array
 * holds ~9,000 players of whom ~2,100 are on a club. `rosterCount`,
 * `positionCount`, `teamCap` and friends each scanned all of it, thousands of
 * times a week. Inside `withRosterIndex` they read the club's bucket instead.
 *
 * Nothing here is saved or changes what the sim does:
 * - A bucket holds every player with that `teamId`, in `state.players`
 *   order. Callers keep their own full predicate, so a bucket only narrows
 *   WHICH players are looked at, never the order or the answer. The
 *   free-agent bucket (`null`) leaves out retirees: retirement is permanent,
 *   and every caller of it already skips them.
 * - Outside a scope nothing is indexed and every helper scans as before.
 *   UI actions, tests and harnesses that move players by hand never see a
 *   stale bucket.
 * - Inside a scope the index is dropped whenever `state.players` is replaced
 *   or grows, and every core write to a player's `teamId` calls
 *   `rosterMoved`, which drops the buckets. They are rebuilt on the next
 *   read. The id map only depends on the array, so it survives a move.
 * - Each outermost scope starts from nothing, so moves made between scopes
 *   (the user's own) are always seen.
 *
 * `setRosterIndexAudit(true)` checks every bucket against a full scan on
 * every read and throws on a difference. Tests and the determinism proof
 * run with it on.
 */

interface Index {
  epoch: number;
  players: Player[];
  len: number;
  /** Dropped by `rosterMoved`; rebuilt on the next read. */
  teams: Map<number | null, Player[]> | null;
  /** Ids never change, so this survives `rosterMoved`. */
  byId: Map<number, Player> | null;
}

let depth = 0;
let epoch = 0;
let audit = false;
let enabled = true;
const cache = new WeakMap<GameState, Index>();

/** Run `fn` with the roster index on. Nests; the outermost call starts fresh. */
export function withRosterIndex<T>(state: GameState, fn: () => T): T {
  if (depth === 0) epoch++;
  depth++;
  try {
    return fn();
  } finally {
    depth--;
    if (depth === 0) cache.delete(state);
  }
}

/** A player's `teamId` changed. Every core write calls this. */
export function rosterMoved(state: GameState): void {
  const idx = cache.get(state);
  if (idx) idx.teams = null;
}

/** Test/proof hook: verify every indexed read against a full scan. */
export function setRosterIndexAudit(on: boolean): void {
  audit = on;
}

/** Test/proof hook: off makes every scope a plain full scan, as before the index. */
export function setRosterIndexEnabled(on: boolean): void {
  enabled = on;
}

function current(state: GameState): Index | null {
  if (depth === 0 || !enabled) return null;
  const players = state.players;
  let idx = cache.get(state);
  if (!idx || idx.epoch !== epoch || idx.players !== players || idx.len !== players.length) {
    idx = { epoch, players, len: players.length, teams: null, byId: null };
    cache.set(state, idx);
  }
  return idx;
}

function teamsOf(idx: Index): Map<number | null, Player[]> {
  if (idx.teams) return idx.teams;
  const teams = new Map<number | null, Player[]>();
  for (const p of idx.players) {
    const k = p.teamId ?? null;
    if (k === null && p.retired) continue;
    const arr = teams.get(k);
    if (arr) arr.push(p);
    else teams.set(k, [p]);
  }
  idx.teams = teams;
  return teams;
}

const EMPTY: Player[] = [];

/**
 * Every player that may have `teamId === teamId`, in array order: the club's
 * bucket inside a scope, else the whole array. Callers must still test
 * `teamId` themselves, and callers of the `null` bucket must skip retirees.
 */
export function teamPool(state: GameState, teamId: number | null): readonly Player[] {
  const idx = current(state);
  if (!idx) return state.players;
  const bucket = teamsOf(idx).get(teamId) ?? EMPTY;
  if (audit) auditBucket(state, teamId, bucket);
  return bucket;
}

/** `state.players.find((p) => p.id === id)`, by map inside a scope. */
export function playerById(state: GameState, id: number): Player | undefined {
  const idx = current(state);
  if (!idx) return state.players.find((p) => p.id === id);
  if (!idx.byId) {
    const m = new Map<number, Player>();
    for (const p of idx.players) if (!m.has(p.id)) m.set(p.id, p);
    idx.byId = m;
  }
  const hit = idx.byId.get(id);
  if (audit && hit !== state.players.find((p) => p.id === id)) {
    throw new Error(`rosterIndex: stale id lookup for player ${id}`);
  }
  return hit;
}

function auditBucket(state: GameState, teamId: number | null, bucket: readonly Player[]): void {
  const want = state.players.filter((p) => (p.teamId ?? null) === teamId && !(teamId === null && p.retired));
  const ok = want.length === bucket.length && want.every((p, i) => bucket[i] === p);
  if (!ok) {
    throw new Error(
      `rosterIndex: stale bucket for team ${teamId} (indexed ${bucket.length}, actual ${want.length})`,
    );
  }
}
