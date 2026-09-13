import assert from "node:assert/strict";
import {
  TAIL_CATEGORIES,
  TAIL_KNOWN_OPEN,
  aggregateTailGateMetrics,
  evaluateMetricPanel,
  evaluatePanel,
  evaluateTails,
  validateCategories,
  type TailCategory,
} from "./tailsMeasurement";

function category(overrides: Partial<TailCategory> = {}): TailCategory {
  return {
    id: "season.pass-4500",
    scope: "season",
    label: "4,500+ pass yds",
    field: "passYds",
    atLeast: 4500,
    target: {
      ratePerSeason: 4.29,
      provenance: "docs/nfl-reference.md §5.2",
    },
    ...overrides,
  };
}

{
  const validation = validateCategories(TAIL_CATEGORIES);
  assert.equal(validation.gated.length, 3, "only exact §5.2 targets may gate");
  assert.deepEqual(
    validation.gated.map((c) => [c.id, c.target?.ratePerSeason, c.target?.provenance]),
    [
      ["season.pass-4500", 4.29, "docs/nfl-reference.md §5.2"],
      ["season.pass-5000", 0.86, "docs/nfl-reference.md §5.2"],
      ["season.rush-1500", 1.43, "docs/nfl-reference.md §5.2"],
    ],
    "inline conflicts must be reconciled to the canonical computation",
  );
  assert.equal(validation.ungated.length, 43, "all other 46 legacy verdict categories remain visible");
  assert.ok(
    validation.ungated.every((c) => c.evidenceGap && c.evidenceGap.length > 0),
    "every unsourced category must report why it is ungated",
  );
}

{
  const duplicate = category({
    id: "season.pass-4500-conflict",
    target: { ratePerSeason: 5, provenance: "docs/nfl-reference.md §5.2" },
  });
  assert.throws(
    () => validateCategories([category(), duplicate]),
    /conflicting targets.*season:passYds:4500/i,
    "duplicate selectors with conflicting NFL rates cannot pass validation",
  );
}

{
  assert.throws(
    () => validateCategories([category({ target: undefined, evidenceGap: undefined })]),
    /evidence gap/i,
    "an unsourced category cannot disappear without an explicit evidence gap",
  );
}

{
  const categories = [
    category(),
    category({
      id: "game.sacks-3",
      scope: "game",
      label: "3+ sacks",
      field: "sacks",
      atLeast: 3,
      target: undefined,
      evidenceGap: "No primary-source rate computation is documented.",
      knownOpen: "sack-temporal-concentration",
    }),
  ];
  const result = evaluateTails(categories, { "season.pass-4500": 7, "game.sacks-3": 11 }, 2);
  assert.deepEqual(
    result.rows.map((row) => ({
      id: row.category.id,
      observed: row.observed,
      expected: row.expected,
      status: row.status,
    })),
    [
      { id: "season.pass-4500", observed: 7, expected: 8.58, status: "ok" },
      { id: "game.sacks-3", observed: 11, expected: null, status: "UNGATED" },
    ],
    "every category emits its observed count and sourced categories emit expected counts",
  );
  assert.equal(result.gatedCategories, 1);
  assert.equal(result.ungatedCategories, 1);
  assert.equal(result.milestonesOff, 0);
}

{
  const sourced = category();
  const perSeed = [
    evaluateTails([sourced], { [sourced.id]: 0 }, 1).milestonesOff,
    evaluateTails([sourced], { [sourced.id]: 3 }, 1).milestonesOff,
  ];
  assert.equal(perSeed.reduce((sum, n) => sum + n, 0) / perSeed.length, 0.5);

  const pooled = evaluatePanel([sourced], [
    { seasons: 1, observed: { [sourced.id]: 0 } },
    { seasons: 1, observed: { [sourced.id]: 3 } },
  ]);
  assert.equal(pooled.seasons, 2);
  assert.equal(pooled.rows[0]?.observed, 3);
  assert.equal(pooled.rows[0]?.expected, 8.58);
  assert.equal(pooled.milestonesOff, 0, "panel verdict must use pooled counts, not mean per-seed misses");

  const fromMetrics = evaluateMetricPanel([sourced], [
    {
      "tails.seasons": 1,
      "tails.category.season.pass-4500.observed": 0,
      "tails.milestonesOff": 1,
    },
    {
      "tails.seasons": 1,
      "tails.category.season.pass-4500.observed": 3,
      "tails.milestonesOff": 0,
    },
  ]);
  assert.equal(fromMetrics.seasons, 2);
  assert.equal(fromMetrics.rows[0]?.observed, 3);
  assert.equal(fromMetrics.milestonesOff, 0, "gate metric aggregation must replace the opaque 0.5 mean");

  const validGatePanel = aggregateTailGateMetrics([sourced], [
    { "tails.seasons": 2, "tails.category.season.pass-4500.observed": 3 },
  ]);
  assert.equal(validGatePanel.ok, true);
  assert.equal(validGatePanel.metrics["tails.panelIntegrity"], 1);
  assert.equal(validGatePanel.metrics["tails.milestonesOff"], 0);

  const malformed = aggregateTailGateMetrics([sourced], [{ "tails.seasons": 1 }]);
  assert.equal(malformed.ok, false, "a malformed child result must become a structured gate failure");
  assert.equal(malformed.metrics["tails.panelIntegrity"], 0, "the baseline must see malformed pooling as red");
  if (!malformed.ok) {
    assert.match(malformed.error, /missing tails\.category\.season\.pass-4500\.observed/);
  }
  for (const malformedRuns of [
    [
      { "tails.seasons": 1, "tails.category.season.pass-4500.observed": -1 },
      { "tails.seasons": 1, "tails.category.season.pass-4500.observed": 4 },
    ],
    [{ "tails.seasons": 1, "tails.category.season.pass-4500.observed": 0.5 }],
    [{ "tails.seasons": 0.5, "tails.category.season.pass-4500.observed": 1 }],
  ]) {
    const invalid = aggregateTailGateMetrics([sourced], malformedRuns);
    assert.equal(invalid.ok, false, "invalid child values must fail before pooling can hide them");
    assert.equal(invalid.metrics["tails.panelIntegrity"], 0);
  }
}

{
  assert.deepEqual(
    TAIL_KNOWN_OPEN.map((item) => item.id),
    [
      "sack-temporal-concentration",
      "field-goal-60-plus-frequency",
      "tackle-semantics",
      "season-star-persistence",
    ],
    "measurement repair must keep real mechanism questions explicit",
  );
  assert.ok(TAIL_KNOWN_OPEN.every((item) => item.detail.length > 20));
}

console.log("TAILS MEASUREMENT TESTS PASSED");
