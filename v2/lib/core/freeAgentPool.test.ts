/**
 * Playtest 3 (m10): the free-agent pool grew to about 1,150 in season by
 * season six, because a camp body could sit out year after year. A man who
 * sat out the whole league year now retires at the real rate for that
 * (nflverse weekly rosters 2017–2025, `docs/nfl-reference.md` §4 "Free-agent
 * pool"); a man cut during the season keeps the old curve for one more camp.
 *
 * Run: npx tsx lib/core/freeAgentPool.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { affordableBids } from "./offseason/freeAgency";
import { Rng } from "./rng";
import { freeAgents } from "./select";
import { blankSeasonLine } from "./season/stats";
import {
  retireChanceAtRecap, retirementChance, ROOKIE_WINDOW_SEASONS, runProgression, satOutNeverReturns, satOutSeason, unsignedAttrition,
} from "./offseason/progression";

function ok(label: string) { console.log("ok   ", label); }

const st = newGame({ seed: 77 });
const season = st.season;
const fa = freeAgents(st)[0];
assert.ok(fa, "a generated free agent");

// (1) The real bands: 1 − (back next year + rest × ever back), by age.
assert.equal(satOutNeverReturns(24), 0.907);
assert.equal(satOutNeverReturns(27), 0.939);
assert.equal(satOutNeverReturns(30), 0.971);
assert.equal(satOutNeverReturns(34), 0.979);
ok("sat-out retirement bands are the nflverse return rates");

// (2) Who sat out: no line this season, not waived during it.
fa.stats = fa.stats.filter((s) => s.season !== season);
fa.postseasonUsage = undefined;
fa.waivedSeason = season - 1; // a camp cut before this season
assert.equal(satOutSeason(fa, season), true, "a camp cut who never signed sat the season out");
fa.waivedSeason = season;
assert.equal(satOutSeason(fa, season), false, "cut during the season: he was on a club");
fa.waivedSeason = undefined;
fa.stats.push(blankSeasonLine(season, 3));
assert.equal(satOutSeason(fa, season), false, "played for somebody");
fa.stats = fa.stats.filter((s) => s.season !== season);
assert.equal(satOutSeason(fa, season), true, "an expired deal nobody re-signed");
const signed = st.players.find((p) => p.teamId !== null && !p.retired && !p.prospect)!;
assert.equal(satOutSeason(signed, season), false, "a man under contract is not in the pool");
ok("sat out = no regular-season or playoff line and not waived during the year");

// (3) The chance: at least the band for a sat-out man, unchanged for everyone else.
fa.age = 24;
assert.ok(retireChanceAtRecap(fa, season) >= 0.907);
assert.equal(retireChanceAtRecap(signed, season), retirementChance(signed) + unsignedAttrition(signed));
fa.waivedSeason = season;
assert.equal(retireChanceAtRecap(fa, season), retirementChance(fa) + unsignedAttrition(fa));
ok("only a man who sat out the year takes the sat-out rate");

// (4) One draw per player either way: the parent stream moves the same.
{
  const a = newGame({ seed: 78 });
  const b = newGame({ seed: 78 });
  for (const p of b.players) if (p.teamId === null) p.waivedSeason = b.season; // nobody sat out
  const ra = new Rng(a.rngState);
  const rb = new Rng(b.rngState);
  runProgression(a, ra);
  runProgression(b, rb);
  assert.equal(ra.state, rb.state, "the recap draws the same count");
  ok("the sat-out rule does not move the RNG draw count");
}

// (5) Round 2: a drafted man inside his four-year rookie window keeps the
//     old curve; he is the one most likely to be signed again.
{
  const st2 = newGame({ seed: 79 });
  const y = st2.season;
  const fa2 = freeAgents(st2)[0];
  fa2.stats = []; fa2.postseasonUsage = undefined; fa2.waivedSeason = y - 1;
  fa2.draftedRound = 5; fa2.draftClassSeason = y - 1;
  assert.equal(satOutSeason(fa2, y), false, "a drafted man in year 1 is not drained");
  fa2.draftClassSeason = y - ROOKIE_WINDOW_SEASONS;
  assert.equal(satOutSeason(fa2, y), true, "past his rookie window he is");
  fa2.draftedRound = null;
  fa2.draftClassSeason = y - 1;
  assert.equal(satOutSeason(fa2, y), true, "an undrafted man is drained in any year");
  ok("the rookie window exemption covers drafted men only");
}

{
  const ranked = Array.from({length: 32}, (_,id) => ({p:{...fa, id}}));
  const offers = affordableBids(ranked, p => p.id < 13 ? null : {
    playerId: p.id, teamId: 1, apy: 2e6, years: 1, totalValue: 2e6, signingBonus: 0,
  });
  assert.deepEqual(offers.map(b => b.playerId), Array.from({length:12}, (_,i) => i + 13));
  assert.deepEqual(affordableBids(ranked, () => null), []);
  ok("shortlist reaches affordable players below the first twelve");
}
