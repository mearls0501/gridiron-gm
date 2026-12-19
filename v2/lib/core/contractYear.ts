import { positionOrders } from "./depthChart";
import { transactionContract } from "./offseason/contracts";
import { isActiveRoster, teamRoster } from "./select";
import { GameState, POSITIONS, STARTERS } from "./types";

/** Use the same league year and nominal depth chart on all three desks. */
export function contractYearSummary(state: GameState, id: number) {
  const order = positionOrders(state);
  const starters = POSITIONS.flatMap(pos =>
    order(state.teams[id], pos).filter(isActiveRoster).slice(0, STARTERS[pos]));
  const final = teamRoster(state, id).filter(p => transactionContract(state, p)?.yearsRemaining === 1);
  const ids = new Set(final.map(p => p.id));
  return { starters, final, expiring: starters.filter(p => ids.has(p.id)) };
}
