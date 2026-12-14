/**
 * A restructure moves base into bonus and leaves the money on the deal
 * unchanged, so it must not move APY anywhere APY is read: demands
 * (`payRatio` through psychology's `contractApy`), compensatory picks
 * (`qualifyingUfaMoves`) and the ledger. `applyRestructure` grosses the raw
 * `signingBonus` up over the years already elapsed. A deal carries its
 * signing APY (`Contract.apy`); one without it falls back to the value left.
 *
 * Run: npx tsx lib/core/contractApy.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { applyRestructure, applyVoidYears } from "./offseason/contracts";
import { contractApy, stampApy } from "./contractApy";
import { makeContract } from "./generate";
import { Rng } from "./rng";
import { annualCapHit } from "./select";
import { qualifyingUfaMoves } from "./offseason/draft";
import { contractApy as psychApy } from "./psychology";
import { blankSeasonLine } from "./season/stats";
import { Contract, GameState, MAX_CONTRACT_SHARE, Player, salaryCap } from "./types";

function ok(label: string) { console.log("ok   ", label); }

function midDeal(season: number): Contract {
  // Year three of five: two years elapsed, $6M of the $10M bonus still to charge.
  return {
    years: 5,
    yearsRemaining: 3,
    baseSalary: [8_000_000, 9_000_000, 10_000_000],
    signingBonus: 10_000_000,
    bonusProrationYears: 5,
    signedSeason: season,
    guaranteedYears: 1,
  };
}

function setUp(seed: number): { st: GameState; p: Player; other: number } {
  const st = newGame({ seed });
  st.phase = "offseason-fa";
  const teamId = st.userTeamId;
  const p = st.players.find((x) => x.teamId === teamId && !x.retired && !x.prospect && x.contract && x.draftedRound === null)
    ?? st.players.find((x) => x.teamId === teamId && !x.retired && !x.prospect && x.contract)!;
  p.contract = midDeal(st.season);
  p.draftedRound = null;
  p.draftClassSeason = undefined as unknown as number;
  const other = st.teams.find((t) => t.id !== teamId)!.id;
  return { st, p, other };
}

// (1) Demands: psychology's APY is the value left, before and after.
{
  const { st, p } = setUp(61);
  const trueApy = Math.round((8_000_000 + 9_000_000 + 10_000_000 + 6_000_000) / 3);
  assert.equal(psychApy(p), trueApy);
  assert.equal(applyRestructure(st, st.userTeamId, p.id).ok, true);
  assert.ok(p.contract!.signingBonus > 16_000_000, "the raw field is grossed up over elapsed years");
  assert.equal(psychApy(p), trueApy, "a restructure is not a raise");
  // Void years spread the same bonus thinner; the money left does not change.
  assert.equal(applyVoidYears(st, st.userTeamId, p.id).ok, true);
  assert.ok((p.contract!.voidYears ?? 0) > 0);
  assert.ok(Math.abs(psychApy(p) - trueApy) <= 1, `void years are not a pay cut (${psychApy(p)} vs ${trueApy})`);
  ok("restructure and void years leave the demand APY unchanged");
}

// (2) Compensatory picks read the same value.
{
  const { st, p, other } = setUp(62);
  const line = blankSeasonLine(st.season, other);
  line.games = 16;
  p.stats = [...p.stats.filter((s) => s.season !== st.season), line];
  p.postseasonUsage = undefined;
  const before = qualifyingUfaMoves(st).find((m) => m.playerId === p.id);
  assert.ok(before, "a qualifying UFA move");
  assert.equal(applyRestructure(st, st.userTeamId, p.id).ok, true);
  const after = qualifyingUfaMoves(st).find((m) => m.playerId === p.id);
  assert.ok(after);
  assert.equal(after!.apy, before!.apy, "restructure does not inflate the comp-pick APY");
  assert.equal(after!.apy, Math.round(33_000_000 / 3), "the comp-pick APY is the value left on the deal");
  ok("compensatory-pick APY is the value left, restructure or not");
}

// (3) Playtest 3, m8: a max deal with four void years reads its signing APY
// in every season, the last one included. The value-left reading charged the
// whole void remainder to the final real year (22% → 28.3% of the cap).
{
  const st = newGame({ seed: 63 });
  st.phase = "offseason-fa";
  const teamId = st.userTeamId;
  const p = st.players.find((x) => x.teamId === teamId && !x.retired && !x.prospect && x.contract)!;
  const cap = salaryCap(st.season, st.season);
  const apy = Math.round(cap * MAX_CONTRACT_SHARE);
  p.contract = makeContract(new Rng(1), apy, 5, st.season, 2);
  assert.equal(contractApy(p.contract), apy, "a new deal reads its APY");
  assert.equal(applyVoidYears(st, teamId, p.id).ok, true);
  assert.equal(p.contract!.voidYears, 4);
  const seen: number[] = [];
  const charges: number[] = [];
  while (p.contract && p.contract.yearsRemaining > 0) {
    seen.push(contractApy(p.contract));
    charges.push(annualCapHit(p.contract));
    p.contract.yearsRemaining -= 1;
    p.contract.baseSalary = p.contract.baseSalary.slice(1);
  }
  assert.deepEqual(seen, [apy, apy, apy, apy, apy], "the APY never moves");
  assert.ok(Math.max(...charges) <= apy * 1.2, `no season charges more than 1.2x the APY (${charges.map((c) => (c / apy).toFixed(2))})`);
  ok("void years do not turn the final season into a raise");
}

// (4) A trade leaves the bonus behind but not the APY; an option year is new money.
{
  const c: Contract = { ...midDeal(2026) };
  assert.equal(contractApy(c), Math.round(33_000_000 / 3), "an unstamped deal falls back to the value left");
  const stamped = stampApy({ ...c, apy: undefined });
  assert.equal(stamped.apy, contractApy(c));
  const traded = { ...stamped, signingBonus: 0, bonusProrationYears: 0 };
  assert.equal(contractApy(traded), contractApy(c), "the receiving club reads the same APY");
  ok("APY is fixed through a trade");
}
