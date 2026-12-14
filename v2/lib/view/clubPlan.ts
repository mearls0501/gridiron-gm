import { positionOrders } from "../core/depthChart";
import { teamOutlook } from "../core/frontOffice";
import { projectedRoomAfterRookies, extensionStructure, officeExtensionTerms } from "../core/offseason/contracts";
import { bidCapHit, userBids } from "../core/offseason/freeAgency";
import { annualCapHit, isActiveRoster, teamCap, teamRoster } from "../core/select";
import { GameState, POSITION_MIN, POSITIONS, STARTERS } from "../core/types";
import { resignStepRows } from "./resignStep";

function starters(state: GameState, id: number) {
  const order = positionOrders(state);
  return POSITIONS.flatMap(pos => order(state.teams[id], pos).filter(isActiveRoster).slice(0, STARTERS[pos]));
}

export function clubPreview(state: GameState, id: number) {
  const first = starters(state, id);
  const qb = first.find(p => p.pos === "QB");
  const old = first.filter(p => p.age >= 30).length;
  const expiring = first.filter(p => p.contract?.yearsRemaining === 1).length;
  const cap = teamCap(state, id);
  const { posture } = teamOutlook(state, id);
  return { qb, old, expiring, space: cap.space, posture, wins: state.teams[id].seasonExpectedWins };
}

export function offseasonPlan(state: GameState) {
  const id = state.userTeamId;
  const walk = state.phase === "offseason-tag" ? resignStepRows(state) : [];
  const gone = new Set(walk.map(r => r.player.id));
  const first = new Set(starters(state, id).map(p => p.id));
  const atRisk = walk.filter(r => first.has(r.player.id));
  const staying = teamRoster(state, id).filter(p => isActiveRoster(p) && !gone.has(p.id));
  const gaps = POSITIONS.map(pos => ({
    pos, need: POSITION_MIN[pos] - staying.filter(p => p.pos === pos).length,
  })).filter(g => g.need > 0).sort((a,b) => b.need - a.need);
  const bids = state.phase === "offseason-fa" && !state.fa?.complete ? userBids(state) : [];
  const bidCost = bids.reduce((n,b) => n + bidCapHit(state,b), 0);
  const rookie = projectedRoomAfterRookies(state);
  // Reserve the rookie class first. Cover a short position before spending
  // on depth. The user still reviews and approves each deal separately.
  let budget = rookie.roomAfter;
  const remaining = new Map(gaps.map(g => [g.pos, g.need]));
  const recommendations = atRisk.map(({ player, offerable }) => {
    const { years, apy } = officeExtensionTerms(state, id, player);
    const hit = annualCapHit(extensionStructure(state, years, apy, false));
    const need = remaining.get(player.pos) ?? 0;
    const recommend = offerable && need > 0 && hit <= budget;
    if (recommend) {
      remaining.set(player.pos, need - 1);
      budget -= hit;
    }
    return { player, offerable, hit, recommend };
  });
  return { walk, atRisk, recommendations, budget, gaps, bids, bidCost, rookie, room: rookie.roomAfter - bidCost };
}
