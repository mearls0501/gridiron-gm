import { contractYearSummary } from "../core/contractYear";
import { teamOutlook } from "../core/frontOffice";
import { projectedRoomAfterRookies, extensionStructure, officeExtensionTerms } from "../core/offseason/contracts";
import { bidCapHit, userBids } from "../core/offseason/freeAgency";
import { annualCapHit, isActiveRoster, teamCap, teamRoster } from "../core/select";
import { positionOrders } from "../core/depthChart";
import { presentedOvr } from "../core/ratings";
import { DEFENSE, GameState, OFFENSE, POSITION_MIN, POSITIONS, STARTERS } from "../core/types";
import { resignStepRows } from "./resignStep";

/** An owner target describes expectations. Rank the actual starting units
 * separately, using the same nominal depth order and displayed ratings. */
export function openingLineup(state: GameState, id: number) {
  const order = positionOrders(state);
  const positions = [...OFFENSE, ...DEFENSE];
  const clubs = state.teams.map(team => {
    const units = positions.map(pos => {
      const players = order(team,pos).filter(isActiveRoster).slice(0,STARTERS[pos]);
      const total = players.reduce((n,p) => n + presentedOvr(p.pos,p.ovr),0);
      return {pos,total,rookies:players.filter(p => !p.yearsPro).length};
    });
    const total = units.reduce((n,u) => n + u.total,0);
    return {units,total,rookies:units.reduce((n,u) => n + u.rookies,0)};
  });
  const club = clubs[id];
  const gaps = club.units.map(({pos,total},i) => {
    const mean = clubs.reduce((n,c) => n + c.units[i].total,0) / clubs.length;
    return {pos,delta:(total - mean) / STARTERS[pos]};
  }).sort((a,b) => a.delta-b.delta);
  return {
    rank: 1 + clubs.filter(c => c.total > club.total).length,
    average: club.total / positions.reduce((n,pos) => n + STARTERS[pos],0),
    rookies: club.rookies,
    weakest: gaps[0],
    strongest: gaps[gaps.length - 1],
  };
}

export function clubPreview(state: GameState, id: number) {
  const { starters: first, final, expiring } = contractYearSummary(state, id);
  const qb = first.find(p => p.pos === "QB");
  const old = first.filter(p => p.age >= 30).length;
  const cap = teamCap(state, id);
  const { posture } = teamOutlook(state, id);
  return { qb, old, expiring: expiring.length, finalYear: final.length, space: cap.space, posture, wins: state.teams[id].seasonExpectedWins };
}

export function offseasonPlan(state: GameState) {
  const id = state.userTeamId;
  const walk = state.phase === "offseason-tag" ? resignStepRows(state) : [];
  const gone = new Set(walk.map(r => r.player.id));
  const first = new Set(contractYearSummary(state, id).starters.map(p => p.id));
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
