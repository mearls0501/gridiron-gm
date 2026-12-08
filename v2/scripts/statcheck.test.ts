/**
 * Measurement-design regression for statcheck.
 *
 * Run: npx tsx scripts/statcheck.test.ts
 */
import assert from "node:assert/strict";
import { baselineApplies, seedsForStep } from "./gate-panel";
import {
  STATCHECK_FULL_SEASONS,
  aggregateLeaderboardMetrics,
  composeStatcheckVerdict,
  leaderboardMetrics,
  statcheckSeeds,
} from "./statcheck-measurement";

{
  const fullA = statcheckSeeds("full", 1);
  const fullB = statcheckSeeds("full", 999_999);
  assert.equal(fullA.length, STATCHECK_FULL_SEASONS);
  assert.equal(new Set(fullA).size, STATCHECK_FULL_SEASONS, "full panel seeds are independent");
  assert.deepEqual(fullA, fullB, "the full verdict must not be rephased by the gate's parent panel");
  assert.notDeepEqual(statcheckSeeds("smoke", 1), statcheckSeeds("smoke", 2), "smoke honors the requested gate seed");
}

{
  const externalPanel = Array.from({ length: 60 }, (_, index) => index + 100);
  assert.deepEqual(
    seedsForStep("internal", externalPanel),
    [0],
    "a statcheck-owned panel runs once rather than once per gate seed",
  );
  assert.deepEqual(seedsForStep("gate", externalPanel), externalPanel);
  assert.equal(baselineApplies("fast", true), false, "smoke output does not judge full-panel bounds");
  assert.equal(baselineApplies("full", true), true);
}

{
  const metrics = leaderboardMetrics({
    players: [
      { passYds: 5000, rushYds: 0, rushAtt: 0, recYds: 0, targets: 0, rec: 0 },
      { passYds: 4500, rushYds: 0, rushAtt: 0, recYds: 0, targets: 0, rec: 0 },
      { passYds: 4200, rushYds: 0, rushAtt: 0, recYds: 0, targets: 0, rec: 0 },
      { passYds: 4100, rushYds: 0, rushAtt: 0, recYds: 0, targets: 0, rec: 0 },
      { passYds: 4000, rushYds: 1500, rushAtt: 300, recYds: 1500, targets: 160, rec: 110 },
      { passYds: 3900, rushYds: 1400, rushAtt: 280, recYds: 1400, targets: 155, rec: 105 },
      { passYds: 3800, rushYds: 1300, rushAtt: 260, recYds: 1300, targets: 150, rec: 100 },
      { passYds: 3700, rushYds: 1200, rushAtt: 240, recYds: 1200, targets: 145, rec: 95 },
      { passYds: 3600, rushYds: 1100, rushAtt: 220, recYds: 1150, targets: 140, rec: 92 },
      { passYds: 3500, rushYds: 1000, rushAtt: 200, recYds: 1100, targets: 125, rec: 80 },
      { passYds: 3400, rushYds: 900, rushAtt: 180, recYds: 1050, targets: 120, rec: 75 },
      { passYds: 3300, rushYds: 800, rushAtt: 160, recYds: 1000, targets: 115, rec: 70 },
      { passYds: 3200, rushYds: 700, rushAtt: 140, recYds: 950, targets: 110, rec: 65 },
      { passYds: 3100, rushYds: 600, rushAtt: 120, recYds: 900, targets: 100, rec: 60 },
      { passYds: 3000, rushYds: 500, rushAtt: 100, recYds: 850, targets: 95, rec: 55 },
      { passYds: 2900, rushYds: 400, rushAtt: 80, recYds: 800, targets: 90, rec: 50 },
      { passYds: 2800, rushYds: 300, rushAtt: 60, recYds: 750, targets: 85, rec: 45 },
      { passYds: 2700, rushYds: 200, rushAtt: 40, recYds: 700, targets: 80, rec: 40 },
      { passYds: 2600, rushYds: 100, rushAtt: 20, recYds: 650, targets: 75, rec: 35 },
      { passYds: 2500, rushYds: 50, rushAtt: 10, recYds: 600, targets: 70, rec: 30 },
    ],
    teams: [
      { passAtt: 600, rushAtt: 450 },
      { passAtt: 540, rushAtt: 470 },
    ],
  });

  assert.equal(metrics.qb5PassYds, 4000);
  assert.equal(metrics.qb10PassYds, 3500);
  assert.equal(metrics.qb20PassYds, 2500);
  assert.equal(metrics.rb5RushYds, 1100);
  assert.equal(metrics.rb5RushAtt, 220, "RB5 diagnostics follow the fifth-ranked yardage season");
  assert.equal(metrics.rb5RushYpc, 5);
  assert.equal(metrics.wr10RecYds, 900);
  assert.equal(metrics.wr10Targets, 100, "WR10 diagnostics follow the tenth-ranked yardage season");
  assert.equal(metrics.wr10Receptions, 60);
  assert.equal(metrics.wr10Ypt, 9);
  assert.equal(metrics.meanTeamPassAtt, 570);
  assert.equal(metrics.meanTeamRushAtt, 460);
}

{
  const aggregate = aggregateLeaderboardMetrics([
    leaderboardMetrics({
      players: [{ passYds: 10, rushYds: 20, rushAtt: 4, recYds: 30, targets: 5, rec: 3 }],
      teams: [{ passAtt: 40, rushAtt: 30 }],
    }),
    leaderboardMetrics({
      players: [{ passYds: 20, rushYds: 30, rushAtt: 5, recYds: 40, targets: 5, rec: 4 }],
      teams: [{ passAtt: 60, rushAtt: 40 }],
    }),
  ]);
  assert.equal(aggregate.qb5PassYds, 0, "missing ranks do not masquerade as rank-five seasons");
  assert.equal(aggregate.meanTeamPassAtt, 50);
  assert.equal(aggregate.meanTeamRushAtt, 35);
}

{
  const seasons = Array.from({ length: STATCHECK_FULL_SEASONS }, (_, index) => ({
    "statcheck.fieldMismatches": 0,
    "statcheck.qb5PassYds": index < 5 ? 4200 : 3900,
    "statcheck.rb5RushYds": index < 5 ? 1300 : 1200,
    "statcheck.meanTeamPassAtt": index < 5 ? 580 : 560,
  }));
  const verdict = composeStatcheckVerdict(seasons, "full");
  assert.equal(verdict["statcheck.qb5PassYds"], 4200, "QB control preserves the prior five-seed source");
  assert.equal(verdict["statcheck.rb5RushYds"], 1200 + (5 * 100) / STATCHECK_FULL_SEASONS);
  assert.equal(verdict["statcheck.meanTeamPassAtt"], 560 + (5 * 20) / STATCHECK_FULL_SEASONS);
}

console.log("ok    statcheck measurement — stable panel, decomposition, and gate ownership");
