import { reconcileDepthOrder } from "./generate";
import { GameState, Player, Position, Team } from "./types";

/**
 * Nominal depth order for reads, built from the stored chart the same way the
 * weekly refresh reconciles a hand-edited position (`refreshDepthCharts`, #197):
 * valid current-club/current-position members keep their stored order,
 * departed, retired, missing and duplicate ids drop out, and players the chart
 * has not heard about yet slot in by health then rating. Prospects never hold
 * a role.
 *
 * Unlike `depthList`, untouched positions are not re-sorted here: an injury or
 * holdout since the last refresh does not rewrite a listed player's nominal
 * role. Callers project availability separately. Never writes the save, so it
 * cannot move the parent RNG. The lookup caches per (team, position) and
 * belongs to one read or evaluation; build a new one after a roster change.
 */
export function positionOrders(state: GameState): (team: Team, pos: Position) => Player[] {
  const rosters = new Map<string, Player[]>();
  for (const p of state.players) {
    if (p.teamId === null || p.retired) continue;
    const key = `${p.teamId}:${p.pos}`;
    let roster = rosters.get(key);
    if (!roster) rosters.set(key, (roster = []));
    roster.push(p);
  }
  const orders = new Map<string, Player[]>();
  return (team, pos) => {
    const key = `${team.id}:${pos}`;
    const cached = orders.get(key);
    if (cached) return cached;
    const out = reconcileDepthOrder(rosters.get(key) ?? [], team.depthChart[pos] ?? [])
      .filter((p) => !p.prospect);
    orders.set(key, out);
    return out;
  };
}

/** One-off read of a single position's nominal order. */
export function nominalOrder(state: GameState, team: Team, pos: Position): Player[] {
  return positionOrders(state)(team, pos);
}
