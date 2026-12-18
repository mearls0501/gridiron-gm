import { appendToManualDepth, compareDepth, positionIsManual, reconcileDepthOrder } from "./generate";
import { GameState, Player, Position, Team } from "./types";

/**
 * Nominal depth order for reads, built from the stored chart the same way the
 * weekly refresh reconciles a hand-edited position (`refreshDepthCharts`, #197):
 * valid current-club/current-position members keep their stored order,
 * departed, retired, missing and duplicate ids drop out, and players the chart
 * has not seen follow the same manual or automatic placement as the desk. Prospects never hold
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
    const out = reconcileDepthOrder(rosters.get(key) ?? [], team.depthChart[pos] ?? [], appendToManualDepth(state, team, pos))
      .filter((p) => !p.prospect);
    orders.set(key, out);
    return out;
  };
}

/**
 * A player's slot with injury-driven demotion undone. The automatic sort
 * (`compareDepth`) drops a hurt player below every healthy teammate, and the
 * stored chart keeps him there until the first refresh after he heals. At a
 * position the refresh still sorts automatically, this is the better of his
 * nominal slot and the slot that sort would give him healthy against the
 * current room. A hand-ordered position never moves anyone for an injury, so
 * it reads as ordered. -1 when he holds no slot. Pure.
 */
export function healthyIndex(
  orders: ReturnType<typeof positionOrders>, team: Team, p: Player,
): number {
  const order = orders(team, p.pos);
  const nominal = order.findIndex((member) => member.id === p.id);
  if (nominal < 0 || positionIsManual(team, p.pos)) return nominal;
  const healthy: Player = { ...p, injuryWeeks: 0 };
  const ahead = order.filter((member) => member.id !== p.id && compareDepth(member, healthy) < 0).length;
  return Math.min(nominal, ahead);
}

/** One-off read of a single position's nominal order. */
export function nominalOrder(state: GameState, team: Team, pos: Position): Player[] {
  return positionOrders(state)(team, pos);
}
