export type TailScope = "game" | "season";
export type TailStatus = "ok" | "TOO RARE" | "TOO COMMON" | "UNGATED";

export interface TailTarget {
  ratePerSeason: number;
  provenance: string;
}

export interface TailCategory {
  id: string;
  scope: TailScope;
  label: string;
  field: string;
  atLeast: number;
  target?: TailTarget;
  evidenceGap?: string;
  knownOpen?: string;
}

export interface TailRow {
  category: TailCategory;
  observed: number;
  expected: number | null;
  interval: { lo: number; hi: number } | null;
  status: TailStatus;
}

export interface TailEvaluation {
  seasons: number;
  rows: TailRow[];
  milestonesOff: number;
  gameMilestonesOff: number;
  seasonMilestonesOff: number;
  gatedCategories: number;
  ungatedCategories: number;
}

export interface TailPanelRun {
  seasons: number;
  observed: Record<string, number>;
}

const PROVENANCE = "docs/nfl-reference.md §5.2";
const GAME_EVIDENCE_GAP =
  "No primary-source per-season rate computation for this single-game threshold is documented in docs/nfl-reference.md.";
const SEASON_EVIDENCE_GAP =
  "No primary-source per-season rate computation for this season threshold is documented in docs/nfl-reference.md.";

const CANONICAL_TARGETS = new Map<string, TailTarget>([
  ["season:passYds:4500", { ratePerSeason: 4.29, provenance: PROVENANCE }],
  ["season:passYds:5000", { ratePerSeason: 0.86, provenance: PROVENANCE }],
  ["season:rushYds:1500", { ratePerSeason: 1.43, provenance: PROVENANCE }],
]);

function ungated(
  scope: TailScope,
  id: string,
  label: string,
  field: string,
  atLeast: number,
  knownOpen?: string,
): TailCategory {
  return {
    id,
    scope,
    label,
    field,
    atLeast,
    evidenceGap: scope === "game" ? GAME_EVIDENCE_GAP : SEASON_EVIDENCE_GAP,
    knownOpen,
  };
}

function sourced(
  id: string,
  label: string,
  field: string,
  atLeast: number,
  ratePerSeason: number,
): TailCategory {
  return {
    id,
    scope: "season",
    label,
    field,
    atLeast,
    target: { ratePerSeason, provenance: PROVENANCE },
  };
}

export const TAIL_CATEGORIES: TailCategory[] = [
  ungated("game", "game.pass-400", "400+ pass yds", "passYds", 400),
  ungated("game", "game.pass-450", "450+ pass yds", "passYds", 450),
  ungated("game", "game.pass-500", "500+ pass yds", "passYds", 500),
  ungated("game", "game.pass-550", "550+ pass yds", "passYds", 550),
  ungated("game", "game.pass-td-5", "5+ pass TD", "passTd", 5),
  ungated("game", "game.pass-td-6", "6+ pass TD", "passTd", 6),
  ungated("game", "game.pass-td-7", "7+ pass TD", "passTd", 7),

  ungated("game", "game.rush-150", "150+ rush yds", "rushYds", 150),
  ungated("game", "game.rush-200", "200+ rush yds", "rushYds", 200),
  ungated("game", "game.rush-250", "250+ rush yds", "rushYds", 250),
  ungated("game", "game.rush-300", "300+ rush yds", "rushYds", 300),
  ungated("game", "game.rush-td-4", "4+ rush TD", "rushTd", 4),
  ungated("game", "game.rush-td-5", "5+ rush TD", "rushTd", 5),

  ungated("game", "game.rec-150", "150+ rec yds", "recYds", 150),
  ungated("game", "game.rec-200", "200+ rec yds", "recYds", 200),
  ungated("game", "game.rec-250", "250+ rec yds", "recYds", 250),
  ungated("game", "game.rec-300", "300+ rec yds", "recYds", 300),
  ungated("game", "game.rec-td-4", "4+ rec TD", "recTd", 4),

  ungated("game", "game.sacks-3", "3+ sacks", "sacks", 3, "sack-temporal-concentration"),
  ungated("game", "game.sacks-4", "4+ sacks", "sacks", 4, "sack-temporal-concentration"),
  ungated("game", "game.sacks-5", "5+ sacks", "sacks", 5, "sack-temporal-concentration"),
  ungated("game", "game.sacks-6", "6+ sacks", "sacks", 6, "sack-temporal-concentration"),

  ungated("game", "game.ints-3", "3+ INT", "ints", 3),
  ungated("game", "game.tackles-15", "15+ tackles", "tackles", 15, "tackle-semantics"),
  ungated("game", "game.tackles-20", "20+ tackles", "tackles", 20, "tackle-semantics"),
  ungated("game", "game.fgm-5", "5+ FG made", "fgm", 5),
  ungated("game", "game.long-fg-60", "60+ yd FG", "longFg", 60, "field-goal-60-plus-frequency"),

  sourced("season.pass-4500", "4,500+ pass yds", "passYds", 4500, 4.29),
  sourced("season.pass-5000", "5,000+ pass yds", "passYds", 5000, 0.86),
  ungated("season", "season.pass-5500", "5,500+ pass yds", "passYds", 5500),
  ungated("season", "season.pass-td-40", "40+ pass TD", "passTd", 40),
  ungated("season", "season.pass-td-50", "50+ pass TD", "passTd", 50),

  sourced("season.rush-1500", "1,500+ rush yds", "rushYds", 1500, 1.43),
  ungated("season", "season.rush-1800", "1,800+ rush yds", "rushYds", 1800),
  ungated("season", "season.rush-2000", "2,000+ rush yds", "rushYds", 2000),
  ungated("season", "season.rush-td-20", "20+ rush TD", "rushTd", 20),

  ungated("season", "season.rec-1400", "1,400+ rec yds", "recYds", 1400),
  ungated("season", "season.rec-1700", "1,700+ rec yds", "recYds", 1700),
  ungated("season", "season.rec-1900", "1,900+ rec yds", "recYds", 1900),
  ungated("season", "season.rec-td-15", "15+ rec TD", "recTd", 15),

  ungated("season", "season.sacks-15", "15+ sacks", "sacks", 15, "sack-temporal-concentration"),
  ungated("season", "season.sacks-20", "20+ sacks", "sacks", 20, "sack-temporal-concentration"),
  ungated("season", "season.sacks-23", "23+ sacks", "sacks", 23, "sack-temporal-concentration"),

  ungated("season", "season.ints-10", "10+ INT", "ints", 10),
  ungated("season", "season.tackles-150", "150+ tackles", "tackles", 150, "tackle-semantics"),
  ungated("season", "season.tackles-180", "180+ tackles", "tackles", 180, "tackle-semantics"),
];

export const TAIL_KNOWN_OPEN = [
  {
    id: "sack-temporal-concentration",
    detail: "Sacks remain temporally over-concentrated in individual games; the rate is diagnostic-only until a primary-source threshold computation exists.",
  },
  {
    id: "field-goal-60-plus-frequency",
    detail: "The simulation's 60+ yard field-goal frequency remains visibly high; it is diagnostic-only until the real comparison is computed from a primary dataset.",
  },
  {
    id: "tackle-semantics",
    detail: "Tackle thresholds may not be comparable because the simulation and source data can differ on solo, assisted, and combined tackle semantics.",
  },
  {
    id: "season-star-persistence",
    detail: "The harness samples fresh one-season leagues. It diagnoses season distributions, not whether stars persist or progress across careers.",
  },
] as const;

function selector(category: TailCategory): string {
  return `${category.scope}:${category.field}:${category.atLeast}`;
}

export function validateCategories(categories: TailCategory[]): {
  gated: TailCategory[];
  ungated: TailCategory[];
} {
  const ids = new Set<string>();
  const selectors = new Map<string, TailCategory>();

  for (const category of categories) {
    if (ids.has(category.id)) throw new Error(`Duplicate tails category id: ${category.id}`);
    ids.add(category.id);

    const key = selector(category);
    const prior = selectors.get(key);
    if (prior) {
      const priorRate = prior.target?.ratePerSeason;
      const nextRate = category.target?.ratePerSeason;
      if (priorRate !== nextRate) {
        throw new Error(`Conflicting targets for ${key}: ${String(priorRate)} vs ${String(nextRate)}`);
      }
      throw new Error(`Duplicate tails category selector: ${key}`);
    }
    selectors.set(key, category);

    if (category.target) {
      const canonical = CANONICAL_TARGETS.get(key);
      if (
        !canonical ||
        canonical.ratePerSeason !== category.target.ratePerSeason ||
        canonical.provenance !== category.target.provenance
      ) {
        throw new Error(`Target for ${key} is not an exact canonical documented target`);
      }
      if (category.evidenceGap) throw new Error(`Gated category ${category.id} cannot also carry an evidence gap`);
    } else if (!category.evidenceGap?.trim()) {
      throw new Error(`Ungated category ${category.id} must state an evidence gap`);
    }
  }

  return {
    gated: categories.filter((category) => category.target !== undefined),
    ungated: categories.filter((category) => category.target === undefined),
  };
}

/** Central 95% equal-tailed interval for Poisson(lambda). */
export function poissonCentralInterval(lambda: number): { lo: number; hi: number } {
  if (lambda <= 0) return { lo: 0, hi: 0 };
  const p0 = Math.exp(-lambda);
  if (p0 === 0) {
    const z = 1.959963984540054;
    const sd = Math.sqrt(lambda);
    return {
      lo: Math.max(0, Math.ceil(lambda - z * sd - 0.5)),
      hi: Math.floor(lambda + z * sd + 0.5),
    };
  }

  let term = p0;
  let cdf = term;
  let k = 0;
  let lo = -1;
  let hi = -1;
  const kMax = Math.ceil(lambda + 12 * Math.sqrt(lambda) + 40);
  while (k <= kMax && (lo < 0 || hi < 0)) {
    if (lo < 0 && cdf >= 0.025) lo = k;
    if (hi < 0 && cdf >= 0.975) hi = k;
    k++;
    term *= lambda / k;
    cdf += term;
    if (cdf > 1) cdf = 1;
  }
  return { lo: lo < 0 ? 0 : lo, hi: hi < 0 ? k : hi };
}

export function evaluateTails(
  categories: TailCategory[],
  observed: Record<string, number>,
  seasons: number,
): TailEvaluation {
  const { gated, ungated } = validateCategories(categories);
  if (!Number.isFinite(seasons) || seasons <= 0) throw new Error("Tails evaluation requires a positive season count");

  const rows = categories.map<TailRow>((category) => {
    const count = observed[category.id] ?? 0;
    if (!Number.isFinite(count) || count < 0 || !Number.isInteger(count)) {
      throw new Error(`Invalid observed count for ${category.id}: ${String(count)}`);
    }
    if (!category.target) {
      return { category, observed: count, expected: null, interval: null, status: "UNGATED" };
    }
    const expected = category.target.ratePerSeason * seasons;
    const interval = poissonCentralInterval(expected);
    const status: TailStatus = count < interval.lo ? "TOO RARE" : count > interval.hi ? "TOO COMMON" : "ok";
    return { category, observed: count, expected, interval, status };
  });

  const off = rows.filter((row) => row.status === "TOO RARE" || row.status === "TOO COMMON");
  return {
    seasons,
    rows,
    milestonesOff: off.length,
    gameMilestonesOff: off.filter((row) => row.category.scope === "game").length,
    seasonMilestonesOff: off.filter((row) => row.category.scope === "season").length,
    gatedCategories: gated.length,
    ungatedCategories: ungated.length,
  };
}

export function evaluatePanel(categories: TailCategory[], runs: TailPanelRun[]): TailEvaluation {
  if (!runs.length) throw new Error("Tails panel requires at least one run");
  const observed: Record<string, number> = {};
  let seasons = 0;
  for (const [index, run] of runs.entries()) {
    if (!Number.isFinite(run.seasons) || run.seasons <= 0 || !Number.isInteger(run.seasons)) {
      throw new Error(`Tails panel run ${index + 1} needs a positive integer season count`);
    }
    seasons += run.seasons;
    for (const category of categories) {
      const count = run.observed[category.id];
      if (!Number.isFinite(count) || count < 0 || !Number.isInteger(count)) {
        throw new Error(`Invalid observed count for ${category.id} in tails panel run ${index + 1}: ${String(count)}`);
      }
      observed[category.id] = (observed[category.id] ?? 0) + count;
    }
  }
  return evaluateTails(categories, observed, seasons);
}

export function tailObservedMetric(categoryId: string): string {
  return `tails.category.${categoryId}.observed`;
}

export function evaluateMetricPanel(
  categories: TailCategory[],
  metricRuns: Record<string, number>[],
): TailEvaluation {
  return evaluatePanel(
    categories,
    metricRuns.map((metrics, index) => {
      const seasons = metrics["tails.seasons"];
      if (!Number.isFinite(seasons) || seasons <= 0) {
        throw new Error(`Tails metric run ${index + 1} is missing tails.seasons`);
      }
      const observed: Record<string, number> = {};
      for (const category of categories) {
        const key = tailObservedMetric(category.id);
        const count = metrics[key];
        if (!Number.isFinite(count)) {
          throw new Error(`Tails metric run ${index + 1} is missing ${key}`);
        }
        observed[category.id] = count;
      }
      return { seasons, observed };
    }),
  );
}

export type TailGateAggregation =
  | { ok: true; metrics: Record<string, number> }
  | { ok: false; error: string; metrics: Record<string, number> };

/** Convert child metrics into one pooled gate result without throwing. */
export function aggregateTailGateMetrics(
  categories: TailCategory[],
  metricRuns: Record<string, number>[],
): TailGateAggregation {
  try {
    const pooled = evaluateMetricPanel(categories, metricRuns);
    const metrics: Record<string, number> = {
      "tails.panelIntegrity": 1,
      "tails.seasons": pooled.seasons,
      "tails.gatedCategories": pooled.gatedCategories,
      "tails.ungatedCategories": pooled.ungatedCategories,
      "tails.milestonesOff": pooled.milestonesOff,
      "tails.gameMilestonesOff": pooled.gameMilestonesOff,
      "tails.seasonMilestonesOff": pooled.seasonMilestonesOff,
    };
    for (const row of pooled.rows) {
      metrics[tailObservedMetric(row.category.id)] = row.observed;
      if (row.expected !== null) {
        metrics[`tails.category.${row.category.id}.expected`] = Number(row.expected.toFixed(6));
      }
    }
    return { ok: true, metrics };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      metrics: { "tails.panelIntegrity": 0 },
    };
  }
}

export function matchesCategory(category: TailCategory, record: Record<string, number>): boolean {
  return (record[category.field] ?? 0) >= category.atLeast;
}
