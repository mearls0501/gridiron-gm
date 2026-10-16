import { autoSortDepthChart } from "../core/generate";
import { reconcileRoster } from "../core/offseason/contracts";
import { playerName } from "../core/ratings";
import { Rng } from "../core/rng";
import { capHit, formatMoney, rosterCount, teamCap } from "../core/select";
import { GameState, rosterLimit } from "../core/types";

/** Run the actual repair on a private copy so declining a proposal changes nothing. */
export function planRosterRepair(state: GameState) {
  const proposed = JSON.parse(JSON.stringify(state)) as GameState;
  const teamId = state.userTeamId;
  const rng = new Rng(proposed.rngState);
  reconcileRoster(proposed, teamId, rng);
  proposed.rngState = rng.state;
  if (!proposed.teams[teamId].depthChartManual) autoSortDepthChart(proposed, proposed.teams[teamId]);
  const before = new Map(state.players.map((p) => [p.id, p]));
  const changes: string[] = [];
  for (const p of proposed.players) {
    const old = before.get(p.id);
    if (old?.teamId === teamId && p.teamId !== teamId) {
      changes.push(`Waive ${playerName(p)} (${p.pos}); contract stays on waivers until resolved.`);
    } else if (p.teamId === teamId && old?.teamId !== teamId) {
      changes.push(`Sign ${playerName(p)} (${p.pos}): ${p.contract?.yearsRemaining ?? 0} years, ${formatMoney(capHit(p.contract))} cap hit.`);
    } else if (p.teamId === teamId && JSON.stringify(old?.contract) !== JSON.stringify(p.contract)) {
      changes.push(`Change ${playerName(p)} (${p.pos}) contract: ${formatMoney(capHit(old?.contract ?? null))} → ${formatMoney(capHit(p.contract))} cap hit; ${p.contract?.yearsRemaining ?? 0} years remaining.`);
    }
  }
  return {
    state: proposed, changes,
    summary: `${rosterCount(proposed, teamId)}/${rosterLimit(proposed.phase)} active · ${formatMoney(teamCap(proposed, teamId).space)} cap space`,
  };
}
