import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { newGame } from "../lib/core/newGame";
import { startRegularSeason } from "../lib/core/season/engine";
import { advanceOffseason } from "../lib/core/offseason";
import { decodeSave, encodeSave } from "../lib/store/codec";
import { migrate } from "../lib/store/save";
import { normaliseBudget, staffBudget, STAFF_BUCKETS } from "../lib/core/staff";
const dir = process.argv[2]; mkdirSync(dir, { recursive: true });
const summaries = [];
for (const seed of [1344531619, 12345, 54321, 98765, 42]) {
  const s = newGame({ seed, userTeamId: 4 }); startRegularSeason(s);
  const weeks = Array.from({ length: 18 }, (_, i) => ({ week: i + 1,
    games: s.games.filter(g => g.week === i + 1).length,
    byes: s.teams.filter(t => !s.games.some(g => g.week === i + 1 && (g.homeId === t.id || g.awayId === t.id))).map(t => t.abbr) }));
  summaries.push({ seed, season: s.season, rngState: s.rngState, weeks });
  if (seed === 12345) { s.name = "Week 1 bye reproduction"; s.userTeamId = s.teams.find(t => t.abbr === "PIT")!.id; writeFileSync(join(dir, "week1.json"), JSON.stringify(encodeSave(s))); }
}
writeFileSync(join(dir, "schedule-before.json"), JSON.stringify(summaries, null, 2));
assert.ok(summaries.some(s => s.weeks[0].byes.length > 0));
const s = migrate(decodeSave(JSON.parse(readFileSync(process.env.GM_CLEVELAND_SAVE!, "utf8"))));
assert.equal(s.seed, 1344531619); assert.equal(s.phase, "offseason-tag");
advanceOffseason(s); advanceOffseason(s); assert.equal(s.phase, "offseason-draft");
s.name = "Delegated budget reproduction";
writeFileSync(join(dir, "draft-before.json"), JSON.stringify(encodeSave(s)));
const old = staffBudget(s.teams[s.userTeamId]), remainder = 100 - old.development;
const proposed = { ...old, development: 85 };
for (const k of STAFF_BUCKETS) if (k !== "development") proposed[k] = old[k] / remainder * 15;
writeFileSync(join(dir, "budget-expected.json"), JSON.stringify(normaliseBudget(proposed), null, 2));
console.log(JSON.stringify({ week1Byes: summaries.map(s => ({ seed:s.seed, byes:s.weeks[0].byes })), draft: { season:s.season,picks:s.draft!.picks.length,budget:s.teams[s.userTeamId].staff } }, null, 2));
