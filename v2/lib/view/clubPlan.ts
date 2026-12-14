import { positionOrders } from "../core/depthChart";
import { teamOutlook } from "../core/frontOffice";
import { projectedRoomAfterRookies } from "../core/offseason/contracts";
import { bidCapHit, userBids } from "../core/offseason/freeAgency";
import { isActiveRoster, teamCap, teamRoster } from "../core/select";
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
  return { walk, atRisk, gaps, bids, bidCost, rookie, room: rookie.roomAfter - bidCost };
}
