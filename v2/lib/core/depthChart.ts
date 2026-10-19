import { GameState, Player, Position, Team } from "./types";

/**
 * Read-only roster order: retain valid stored members in manual order, then
 * append unlisted members in roster order, just as the depth-chart desk does.
 * Injuries, holdouts, IR and PS do not rewrite a player's nominal role here.
 * Callers project availability separately. Never writes or sorts the save.
 * The lookup belongs to one read/evaluation, not a mutable-state lifetime.
 */
export function positionOrders(state: GameState): (team: Team, pos: Position) => Player[] {
  const rosters = new Map<string, Map<number, Player>>();
  for (const p of state.players) {
    if (p.teamId === null || p.retired || p.prospect) continue;
    const key = `${p.teamId}:${p.pos}`;
    let roster = rosters.get(key);
    if (!roster) rosters.set(key, roster = new Map());
    roster.set(p.id, p);
  }
  const orders = new Map<string, Player[]>();
  return (team, pos) => {
    const key = `${team.id}:${pos}`;
    const cached = orders.get(key);
    if (cached) return cached;
    const remaining = new Map(rosters.get(key));
    const out: Player[] = [];
    for (const id of team.depthChart[pos] ?? []) {
      const p = remaining.get(id);
      if (p) { out.push(p); remaining.delete(id); }
    }
    out.push(...remaining.values());
    orders.set(key, out);
    return out;
  };
}

export function orderedFor(state: GameState, team: Team, pos: Position): Player[] {
  return positionOrders(state)(team, pos);
}
