/**
 * Job security in the decision inbox (playtest 2026-12-06, M3).
 *
 * The owner's bar went from 4.6 (one-and-done) to 8.1 (two-season rule)
 * between seasons and the club paced under it all year with no word in the
 * inbox. Asserts, on the owner model's own numbers:
 * - preseason: the new bar is named when it changes;
 * - in season: a pace that would fire is an urgent `job` item, a
 *   comfortable pace is no item;
 * - Season Review: the step that fires you says so before Continue;
 * - firing off, or the forced move already pending: no item;
 * - every read leaves the save and rngState untouched.
 *
 * Run: npx tsx lib/view/jobSecurity.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { ownerJobView, ownerJudgment } from "../core/owner";
import { blankRecord } from "../core/select";
import { buildActionItems } from "../core/season/briefing";
import { GameState } from "../core/types";
import { comingBar, jobSecurityRead, seasonReviewFiringWarning, winsToKeepChair } from "./jobSecurity";

function ok(label: string) { console.log("ok   ", label); }

const jobItems = (st: GameState) => buildActionItems(st).action.filter((a) => a.category === "job");

function plantYear(st: GameState, season: number, wins: number, expected: number): void {
  st.history.push({
    season,
    championId: st.userTeamId === 0 ? 1 : 0,
    runnerUpId: st.userTeamId === 1 ? 2 : 1,
    standings: st.teams.map((t) => {
      const w = t.id === st.userTeamId ? wins : 12;
      const r = blankRecord(t.id);
      r.w = w;
      r.l = 17 - w;
      r.expectedWins = t.id === st.userTeamId ? expected : 10;
      return r;
    }),
    awards: { mvp: null, opoy: null, dpoy: null, roy: null },
    leaders: { passYds: null, rushYds: null, recYds: null, sacks: null },
  });
}

function plantLive(st: GameState, wins: number, losses: number): void {
  const uid = st.userTeamId;
  const opp = st.teams.find((t) => t.id !== uid)!;
  let id = st.games.reduce((m, g) => Math.max(m, g.id), 0);
  const push = (h: number, a: number, week: number) => {
    id += 1;
    st.games.push({
      id, season: st.season, week, homeId: uid, awayId: opp.id, played: true,
      homeScore: h, awayScore: a, playoffRound: null, boxScore: null,
    });
  };
  for (let i = 0; i < wins; i++) push(24, 10, i + 1);
  for (let i = 0; i < losses; i++) push(10, 24, wins + i + 1);
}

/** Second season under a 0.41-patience owner after a 9-8 first year: the playtest club. */
function secondSeason(seed = 501): GameState {
  const st = newGame({ seed });
  st.settings = { ...(st.settings!), firingEnabled: true };
  const team = st.teams[st.userTeamId];
  team.owner!.patience = 0.41;
  team.gmHiredSeason = st.season - 1;
  team.seasonExpectedWins = 8;
  plantYear(st, st.season - 1, 9, 8);
  for (const p of st.players) delete p.psychology;
  return st;
}

// ---- The model's numbers: 4.6 one-and-done, 8.1 two-season -------------------
{
  assert.equal(ownerJudgment(0.41, [9], [8], true).bar.toFixed(1), "4.6");
  assert.equal(ownerJudgment(0.41, [9, 0], [8, 8], true).bar.toFixed(1), "8.1");
  const st = secondSeason();
  const c = comingBar(st, st.userTeamId)!;
  assert.equal(c.bar.toFixed(1), "8.1");
  assert.equal(c.seasons, 2);
  assert.equal(c.prior, 9);
  // 0.6x + 3.6 > 8.06 → x ≥ 8; a winning season is 9; +3 is 12.
  assert.equal(winsToKeepChair(c), 8);
  ok("coming bar 8.1 and 8 wins keep the chair, from ownerJudgment");
}

// ---- Preseason: the new bar is named ----------------------------------------
{
  const st = secondSeason();
  st.phase = "preseason";
  st.week = 0;
  const before = JSON.stringify(st);
  const job = ownerJobView(st, st.userTeamId)!;
  assert.equal(job.bar.toFixed(1), "4.6", "the card still reads last season's one-and-done bar");
  const items = jobItems(st);
  assert.equal(items.length, 1, "preseason names the bar change");
  assert.match(items[0].label, /rises to 8\.1/);
  assert.match(items[0].detail, /from 4\.6 to 8\.1/);
  assert.match(items[0].detail, /8 wins keeps the chair/);
  assert.equal(items[0].urgent, false);
  assert.equal(items[0].href, "/staff");
  assert.equal(JSON.stringify(st), before, "the read writes nothing");
  ok("preseason: bar 4.6 → 8.1 is an inbox item");
}

// ---- In season: at risk vs comfortable ----------------------------------------
{
  const st = secondSeason();
  st.phase = "regular";
  st.week = 12;
  plantLive(st, 3, 8);
  const rng = st.rngState;
  const items = jobItems(st);
  assert.equal(items.length, 1, "a pace under the bar is an item");
  assert.equal(items[0].urgent, true, "a pace that would fire is urgent");
  assert.match(items[0].label, /would fire you at this pace/);
  assert.match(items[0].detail, /bar of 8\.1/);
  assert.equal(buildActionItems(st).action[0].category, "job", "urgent items sort first");
  assert.equal(st.rngState, rng);
  ok("3-8: urgent job-security item with the 8.1 bar");
}
{
  const st = secondSeason();
  st.phase = "regular";
  st.week = 9;
  plantLive(st, 4, 4);
  assert.equal(jobSecurityRead(st)?.label, "Job Security: HOT SEAT");
  ok("4-4: the inbox names the hot seat");
}
{
  const st = secondSeason();
  st.phase = "regular";
  st.week = 12;
  plantLive(st, 9, 2);
  assert.deepEqual(jobItems(st), [], "a comfortable pace is no item");
  ok("9-2: no job-security item");
}
{
  const st = secondSeason();
  st.phase = "regular";
  st.week = 4;
  plantLive(st, 0, 3);
  const items = jobItems(st);
  assert.equal(items.length, 1);
  assert.equal(items[0].urgent, false, "an early sample is a warning, not a verdict");
  assert.match(items[0].label, /pacing under/);
  ok("0-3: early, non-urgent warning");
}
{
  const st = secondSeason();
  st.phase = "regular";
  st.week = 6;
  plantLive(st, 3, 2);
  const [item] = jobItems(st);
  assert.match(item.label, /early season outlook/);
  assert.match(item.detail, /10.2 wins/);
  ok("3-2: early verdict does not imply a below-target pace");
}
{
  const st = newGame({ seed: 502 });
  st.settings = { ...(st.settings!), firingEnabled: true };
  st.teams[st.userTeamId].gmHiredSeason = st.season;
  st.phase = "preseason";
  assert.deepEqual(jobItems(st), [], "first season, nothing archived: no bar change, no item");
  ok("first preseason: no item");
}

// ---- Season Review: the warning before the step that fires ----------------------
{
  const st = secondSeason();
  st.phase = "offseason-recap";
  plantLive(st, 6, 11);
  const job = ownerJobView(st, st.userTeamId)!;
  assert.equal(job.wouldFire, true, "6-11 after 9-8 fires under the 8.1 bar");
  const items = jobItems(st);
  assert.equal(items.length, 1);
  assert.equal(items[0].urgent, true);
  assert.match(items[0].label, /fire you at Season Review/);
  const warn = seasonReviewFiringWarning(st);
  assert.ok(warn && /Continuing fires you/.test(warn), "the continue step warns");

  st.settings = { ...(st.settings!), firingEnabled: false };
  assert.deepEqual(jobItems(st), [], "firing off: no item");
  assert.equal(seasonReviewFiringWarning(st), null);
  st.settings = { ...(st.settings!), firingEnabled: true };
  st.forcedMove = { fromTeamId: st.userTeamId, season: st.season, openChairs: [] };
  assert.equal(jobSecurityRead(st), null, "already fired: the forced move speaks");
  ok("Season Review: urgent item and continue warning; none with firing off or already fired");
}
{
  const st = secondSeason();
  st.phase = "offseason-recap";
  plantLive(st, 10, 7);
  assert.equal(seasonReviewFiringWarning(st), null, "a winning season keeps the chair");
  assert.deepEqual(jobItems(st), []);
  ok("Season Review 10-7: no warning");
}

console.log("jobSecurity: all ok");
