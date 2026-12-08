import { capHit, teamCap } from "../lib/core/select";
import { GameState, Player } from "../lib/core/types";

/** Source-backed annual league trade band; nfl-reference.md §1.1. */
export const DRIFT_TRADE_RANGE = { min: 60, max: 120, nfl: 90.2 } as const;

export function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

/** Payroll is every cap charge on the club, including IR/PS and dead cap. */
export function payrollPct(state: GameState, teamId: number): number {
  const summary = teamCap(state, teamId);
  return (summary.committed / summary.cap) * 100;
}

function isCurrentFranchiseTagTender(state: GameState, player: Player): boolean {
  if (player.teamId === null || !player.contract) return false;
  if (player.contract.years !== 1 || player.contract.yearsRemaining !== 1) return false;
  // A tag is recorded in the offseason before finalizeOffseason advances the
  // calendar. At the following recap, the tender that just played therefore
  // has the prior season on its tag record.
  const tagSeason = state.phase === "offseason-recap" ? state.season - 1 : state.season;
  return !!state.franchiseTags?.some((tag) =>
    tag.season === tagSeason &&
    player.contract?.signedSeason === tag.season &&
    tag.teamId === player.teamId &&
    tag.playerId === player.id
  );
}

/** Highest cap share among negotiated contracts, excluding valid live tag tenders. */
export function topNegotiatedContractCapPct(state: GameState): number {
  const cap = teamCap(state, state.userTeamId).cap;
  const hits = state.players
    .filter((player) =>
      !player.retired && !player.prospect && player.teamId !== null && !!player.contract
    )
    .filter((player) => !isCurrentFranchiseTagTender(state, player))
    .map((player) => capHit(player.contract));
  return (Math.max(0, ...hits) / cap) * 100;
}

export function hasNegotiatedContractCapBust(state: GameState): boolean {
  return topNegotiatedContractCapPct(state) > 28;
}

export interface AgingPlayer {
  id: number;
  age: number;
  ovr: number;
}

/** Record each player's observed peak and return 33+ fades from that own-player peak. */
export function updatePeakAndMeasureFades(
  players: AgingPlayer[],
  peaks: Map<number, number>
): number[] {
  for (const player of players) {
    peaks.set(player.id, Math.max(peaks.get(player.id) ?? player.ovr, player.ovr));
  }
  return players
    .filter((player) => player.age >= 33 && peaks.has(player.id))
    .map((player) => player.ovr - peaks.get(player.id)!);
}

export function agingDeclinePrevalence(fades: number[]): number {
  return fades.length ? fades.filter((fade) => fade < 0).length / fades.length : 0;
}

export function tradeVolumeInRange(tradesPerSeason: number): boolean {
  return tradesPerSeason >= DRIFT_TRADE_RANGE.min && tradesPerSeason <= DRIFT_TRADE_RANGE.max;
}
