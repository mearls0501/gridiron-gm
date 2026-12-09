/**
 * A restructure moves base into bonus and leaves the money on the deal
 * unchanged, so it must not move APY anywhere APY is read: demands
 * (`payRatio` through psychology's `contractApy`), compensatory picks
 * (`qualifyingUfaMoves`) and the ledger. `applyRestructure` grosses the raw
 * `signingBonus` up over the years already elapsed; APY reads the value left.
 *
 * Run: npx tsx lib/core/contractApy.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { applyRestructure, applyVoidYears } from "./offseason/contracts";
import { qualifyingUfaMoves } from "./offseason/draft";
import { contractApy as psychApy } from "./psychology";
import { blankSeasonLine } from "./season/stats";
import { Contract, GameState, Player } from "./types";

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
