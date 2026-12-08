import { seedFor } from "./metrics";

export const STATCHECK_FULL_SEASONS = 60;
export const STATCHECK_LEGACY_SEASONS = 5;
export const STATCHECK_AUDIT_SEED = 8675309;
const PANEL_MIX = 2654435761;

export type StatcheckMode = "smoke" | "full";

/** Same deterministic mixing used by metrics.seedFor, without reading process state. */
function panelSeed(fallback: number, panel: number): number {
  return ((fallback ^ Math.imul(panel, PANEL_MIX)) >>> 0) % 2147483647 || fallback;
}

/**
 * Full statcheck owns a fixed, independent panel. GG_SEED may select the fast
 * smoke sample, but it cannot rephase the full verdict.
 */
export function statcheckSeeds(mode: StatcheckMode, gatePanelSeed?: number): number[] {
  if (mode === "smoke") {
    if (gatePanelSeed !== undefined && Number.isFinite(gatePanelSeed) && gatePanelSeed > 0) {
      return [panelSeed(STATCHECK_AUDIT_SEED, gatePanelSeed)];
    }
    return [seedFor(STATCHECK_AUDIT_SEED)];
  }
  return Array.from({ length: STATCHECK_FULL_SEASONS }, (_, index) =>
    panelSeed(STATCHECK_AUDIT_SEED, index + 1),
  );
}

export interface LeaderboardPlayerLine {
  passYds: number;
  rushYds: number;
  rushAtt: number;
  recYds: number;
  targets: number;
  rec: number;
}

export interface TeamAttemptLine {
  passAtt: number;
  rushAtt: number;
}

export interface LeaderboardInput {
  players: LeaderboardPlayerLine[];
  teams: TeamAttemptLine[];
}

export interface LeaderboardMetrics {
  qb5PassYds: number;
  qb10PassYds: number;
  qb20PassYds: number;
  rb5RushYds: number;
  rb5RushAtt: number;
  rb5RushYpc: number;
  wr10RecYds: number;
  wr10Targets: number;
  wr10Receptions: number;
  wr10Ypt: number;
  meanTeamPassAtt: number;
  meanTeamRushAtt: number;
}

function atRank(
  players: readonly LeaderboardPlayerLine[],
  field: "passYds" | "rushYds" | "recYds",
  rank: number,
): LeaderboardPlayerLine | undefined {
  return [...players]
    .filter((player) => player[field] > 0)
    .sort((a, b) => b[field] - a[field])[rank - 1];
}

const ratio = (numerator: number, denominator: number): number =>
  denominator > 0 ? numerator / denominator : 0;
const mean = (values: readonly number[]): number =>
  values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

const STABLE_VERDICT_METRICS = [
  "statcheck.rb5RushYds", "statcheck.rb5RushAtt", "statcheck.rb5RushYpc",
  "statcheck.wr10RecYds", "statcheck.wr10Targets", "statcheck.wr10Receptions",
  "statcheck.wr10Ypt", "statcheck.meanTeamPassAtt", "statcheck.meanTeamRushAtt",
] as const;

function meanRecords(records: readonly Record<string, number>[]): Record<string, number> {
  const names = new Set(records.flatMap((record) => Object.keys(record)));
  return Object.fromEntries([...names].map((name) => [
    name,
    mean(records.map((record) => record[name])),
  ]));
}

/**
 * Preserve the old five-seed source for legacy metrics and QB controls while
 * replacing only the diagnosed noisy ranks and their decomposition with the
 * full independent panel.
 */
export function composeStatcheckVerdict(
  seasons: readonly Record<string, number>[],
  mode: StatcheckMode,
): Record<string, number> {
  const panel = meanRecords(seasons);
  if (mode === "smoke") return panel;
  const verdict = meanRecords(seasons.slice(0, STATCHECK_LEGACY_SEASONS));
  for (const name of STABLE_VERDICT_METRICS) {
    if (panel[name] !== undefined) verdict[name] = panel[name];
  }
  return verdict;
}

/** Measure each decomposition on the player selected by the yardage rank. */
export function leaderboardMetrics(input: LeaderboardInput): LeaderboardMetrics {
  const qb5 = atRank(input.players, "passYds", 5);
  const qb10 = atRank(input.players, "passYds", 10);
  const qb20 = atRank(input.players, "passYds", 20);
  const rb5 = atRank(input.players, "rushYds", 5);
  const wr10 = atRank(input.players, "recYds", 10);

  return {
    qb5PassYds: qb5?.passYds ?? 0,
    qb10PassYds: qb10?.passYds ?? 0,
    qb20PassYds: qb20?.passYds ?? 0,
    rb5RushYds: rb5?.rushYds ?? 0,
    rb5RushAtt: rb5?.rushAtt ?? 0,
    rb5RushYpc: rb5 ? ratio(rb5.rushYds, rb5.rushAtt) : 0,
    wr10RecYds: wr10?.recYds ?? 0,
    wr10Targets: wr10?.targets ?? 0,
    wr10Receptions: wr10?.rec ?? 0,
    wr10Ypt: wr10 ? ratio(wr10.recYds, wr10.targets) : 0,
    meanTeamPassAtt: mean(input.teams.map((team) => team.passAtt)),
    meanTeamRushAtt: mean(input.teams.map((team) => team.rushAtt)),
  };
}

export function aggregateLeaderboardMetrics(
  seasons: readonly LeaderboardMetrics[],
): LeaderboardMetrics {
  const names = Object.keys(seasons[0] ?? leaderboardMetrics({ players: [], teams: [] })) as
    (keyof LeaderboardMetrics)[];
  return Object.fromEntries(
    names.map((name) => [name, mean(seasons.map((season) => season[name]))]),
  ) as unknown as LeaderboardMetrics;
}
