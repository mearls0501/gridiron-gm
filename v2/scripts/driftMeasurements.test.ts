/**
 * Regression coverage for the long-horizon drift measurements.
 *
 * Run: npx tsx scripts/driftMeasurements.test.ts
 */
import assert from "node:assert/strict";
import baselines from "../docs/baselines.json";
import { newGame } from "../lib/core/newGame";
import { capHit, teamCap } from "../lib/core/select";
import { Contract } from "../lib/core/types";
import {
  DRIFT_TRADE_RANGE,
  agingDeclinePrevalence,
  hasNegotiatedContractCapBust,
  mean,
  payrollPct,
  tradeVolumeInRange,
  updatePeakAndMeasureFades,
} from "./driftMeasurements";

function oneYearContract(hit: number, season: number): Contract {
  return {
    years: 1,
    yearsRemaining: 1,
    baseSalary: [hit],
    signingBonus: 0,
    bonusProrationYears: 0,
    signedSeason: season,
    guaranteedYears: 1,
  };
}

// Payroll is a cap-accounting measurement, not a 53-man roster measurement.
// IR and practice-squad contracts remain committed and must stay in the snapshot.
{
  const st = newGame({ seed: 4101 });
  const teamId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const charged = st.players.filter((p) => p.teamId === teamId && p.contract).slice(0, 2);
  assert.equal(charged.length, 2);

  const before = payrollPct(st, teamId);
  charged[0].status = "ir";
  charged[1].status = "ps";
  const after = payrollPct(st, teamId);
  const canonical = teamCap(st, teamId);

  assert.equal(after, before, "IR/PS designations must not remove cap charges");
  assert.equal(after, (canonical.committed / canonical.cap) * 100);
  assert.ok(capHit(charged[0].contract) > 0);
  assert.ok(capHit(charged[1].contract) > 0);
}

// A current, matching one-year franchise-tag tender may exceed 28% because the
// sourced second/third-tag escalators are 120%/144%. It is not a negotiated
// contract cap bust. An ordinary contract over the same line still is.
{
  const st = newGame({ seed: 4102 });
  const teamId = st.teams.find((t) => t.id !== st.userTeamId)!.id;
  const [tagged, ordinary] = st.players.filter((p) => p.teamId === teamId && p.contract).slice(0, 2);
  assert.ok(tagged && ordinary);
  const cap = teamCap(st, teamId).cap;
  st.phase = "offseason-recap";
  tagged.contract = oneYearContract(Math.round(cap * 0.31), st.season - 1);
  tagged.status = "ps";
  ordinary.contract = oneYearContract(Math.round(cap * 0.25), st.season);
  ordinary.status = "ir";
  st.franchiseTags = [{
    // The tag is recorded before finalizeOffseason rolls the calendar. At the
    // next recap, this is the live tender that just played the current season.
    season: st.season - 1,
    teamId,
    playerId: tagged.id,
    consecutiveTags: 3,
  }];

  assert.equal(hasNegotiatedContractCapBust(st), false,
    "current cap-charged franchise-tag tender must be excluded");
  tagged.teamId = st.teams.find((team) => team.id !== teamId)!.id;
  assert.equal(hasNegotiatedContractCapBust(st), false,
    "a transferred live tag tender remains a tag tender");
  tagged.teamId = teamId;
  ordinary.contract = oneYearContract(Math.round(cap * 0.29), st.season);
  assert.equal(hasNegotiatedContractCapBust(st), true,
    "ordinary cap-charged IR contract >28% must still count");

  ordinary.contract = oneYearContract(Math.round(cap * 0.25), st.season);
  tagged.contract = oneYearContract(Math.round(cap * 0.31), st.season);
  assert.equal(hasNegotiatedContractCapBust(st), true,
    "a later one-year deal must not inherit a historical tag exception");
}

// Aging prevalence is longitudinal. These surviving 34-year-olds are better
// than the current 27-year-old cohort, but both have declined from their own
// previously observed peaks.
{
  const peaks = new Map<number, number>();
  updatePeakAndMeasureFades([
    { id: 1, age: 31, ovr: 96 },
    { id: 2, age: 31, ovr: 90 },
  ], peaks);

  const current = [
    { id: 1, age: 34, ovr: 90 },
    { id: 2, age: 34, ovr: 82 },
    { id: 3, age: 27, ovr: 70 },
  ];
  const fades = updatePeakAndMeasureFades(current, peaks);
  const oldMean = mean(current.filter((p) => p.age === 34).map((p) => p.ovr));
  const youngMean = mean(current.filter((p) => p.age === 27).map((p) => p.ovr));

  assert.ok(oldMean > youngMean, "cross-sectional cohort guard is survivor-biased here");
  assert.deepEqual(fades, [-6, -8]);
  assert.equal(agingDeclinePrevalence(fades), 1);
  assert.equal(mean(fades), -7, "mean-fade remains a separate assertion input");
}

// The source-backed annual trade band is 60-120 around the modern NFL mean 90.2.
{
  assert.deepEqual(DRIFT_TRADE_RANGE, { min: 60, max: 120, nfl: 90.2 });
  assert.deepEqual(baselines.metrics["drift.tradesPerSeason"], {
    min: 60,
    max: 120,
    nfl: 90.2,
    note: baselines.metrics["drift.tradesPerSeason"].note,
  });
  assert.equal(tradeVolumeInRange(60), true);
  assert.equal(tradeVolumeInRange(120), true);
  assert.equal(tradeVolumeInRange(59.99), false);
  assert.equal(tradeVolumeInRange(120.01), false);
}

console.log("drift measurements ok");
