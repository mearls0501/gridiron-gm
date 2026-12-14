/**
 * Playtest 3 label fixes. Read-only view helpers plus the one housekeeping
 * hook that keeps ledger names; nothing here moves sim state or RNG.
 *
 *   m11  one year rule (`leagueYear`) for every screen that names a season
 *        or a league year; the ledger, the cap and the header agree.
 *   m4   the ledger labels a traded pick as the trade desk does.
 *   m3   a ledger row keeps the name of a player housekeeping prunes.
 *
 * Run: npx tsx lib/view/leagueYear.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { campaignOf, keepLedgerNames, LEDGER_PHASES, pickCode } from "../core/ledger";
import { pruneNeverPlayed } from "../core/housekeeping";
import { GameState, LedgerEntry, Phase } from "../core/types";
import { capLeagueYear, chargeSchedule } from "./contractProposal";
import { draftPickDeskLabel } from "./tradeBoard";
import { describeLedgerEntry, ledgerStamp, pickText, presentLedger } from "./ledger";
import { leagueYear, newsWhen, phaseHeading, standingsCaption, tradeOfferWhen } from "./leagueYear";
import { pushLog } from "../core/news";
import { advance } from "../core/season/engine";
import { advanceOffseason } from "../core/offseason";
import { runOffseasonContinue } from "../store/offseasonContinue";
import { LOG_PHASE_OFFSEASON_BUILD, LogEntry } from "../core/types";
import { describeBackup } from "../../components/backupLabel";

let passed = 0;
function ok(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const PHASES: Phase[] = [
  "preseason", "regular", "playoffs", "offseason-recap",
  "offseason-tag", "offseason-fa", "offseason-draft", "offseason-final",
];

// ---------------------------------------------------------------------------
// m11: one year rule
// ---------------------------------------------------------------------------

ok("leagueYear: the season in play and at Season Review; the coming year from the tag window to cutdown", () => {
  const want: Record<Phase, number> = {
    preseason: 2028, regular: 2028, playoffs: 2028, "offseason-recap": 2028,
    "offseason-tag": 2029, "offseason-fa": 2029, "offseason-draft": 2029, "offseason-final": 2029,
  };
  for (const phase of PHASES) assert.equal(leagueYear({ season: 2028, phase }), want[phase], phase);
});

ok("the header, the cap meter and the ledger name the same year in every phase", () => {
  for (const phase of PHASES) {
    const s = { season: 2028, phase };
    const year = leagueYear(s);
    assert.equal(capLeagueYear(s), year, `capLeagueYear ${phase}`);
    assert.ok(phaseHeading(2028, phase).startsWith(`${year} `), `phaseHeading ${phase}`);
    const ph = LEDGER_PHASES.indexOf(phase);
    assert.ok(ph >= 0, `ledger phase ${phase}`);
    assert.equal(campaignOf({ s: 2028, ph }), year, `campaignOf ${phase}`);
  }
});

ok("playtest 3 m11: at 2028 Roster Cutdown the header, the Salary Cap card and the restructure table all read 2029", () => {
  const state = newGame({ seed: 20261211 });
  state.season = 2028;
  state.phase = "offseason-final";
  assert.equal(phaseHeading(state.season, state.phase), "2029 Roster Cutdown");
  assert.equal(phaseHeading(state.season, state.phase, " · "), "2029 · Roster Cutdown");
  assert.equal(`${leagueYear(state)} league year`, "2029 league year");
  const deal = state.players.find((p) => p.teamId === state.userTeamId && (p.contract?.yearsRemaining ?? 0) >= 2)!;
  assert.ok(deal, "a multi-year deal on the user's club");
  assert.equal(chargeSchedule(deal.contract, state)[0].season, 2029, "first schedule row");
});

ok("Season Review stays on the season just played", () => {
  assert.equal(phaseHeading(2028, "offseason-recap"), "2028 Season Review");
  assert.equal(phaseHeading(2028, "regular"), "2028 Regular Season");
  assert.equal(phaseHeading(2029, "preseason"), "2029 Preseason");
});

ok("save summaries and backups read like the header", () => {
  assert.equal(describeBackup({ season: 2028, phase: "offseason-fa", week: 22, updatedAt: null } as never), "2029 Free Agency");
  assert.equal(describeBackup({ season: 2028, phase: "regular", week: 5, updatedAt: null } as never), "2028 Regular Season, week 5");
});

ok("standings caption: counts weeks in season, final once it is over, empty before a game", () => {
  assert.equal(standingsCaption({ season: 2028, phase: "regular", week: 9 }), "2028 season · through week 9");
  assert.equal(standingsCaption({ season: 2028, phase: "playoffs", week: 20 }), "2028 season · final");
  assert.equal(standingsCaption({ season: 2028, phase: "offseason-final", week: 22 }), "2028 season · final");
  assert.equal(standingsCaption({ season: 2029, phase: "preseason", week: 0 }), "2029 season · no games yet");
});

ok("trade offers: week in season, preseason, and no stale closing-season year in the offseason", () => {
  assert.equal(tradeOfferWhen(2028, 6), "2028 · Week 6");
  assert.equal(tradeOfferWhen(2029, 0), "2029 Preseason");
  assert.equal(tradeOfferWhen(2028, 22), "Offseason");
});

ok("ledger stamps use the row's league year: a 2028 free-agency move reads 2029", () => {
  const fa: LedgerEntry = { s: 2028, w: 0, ph: LEDGER_PHASES.indexOf("offseason-fa"), k: "sign" };
  assert.equal(ledgerStamp(fa), "2029 · Offseason · Free Agency");
  const wk: LedgerEntry = { s: 2028, w: 9, ph: LEDGER_PHASES.indexOf("regular"), k: "sign" };
  assert.equal(ledgerStamp(wk), "2028 · Week 9");
});

// ---------------------------------------------------------------------------
// m4: a traded pick reads the same in the ledger and on the trade desk
// ---------------------------------------------------------------------------

ok("playtest 3 m4: the ledger labels a received pick as the trade desk does", () => {
  const state = newGame({ seed: 20261211 });
  const min = state.teams.findIndex((t) => t.abbr === "MIN");
  const orig = min >= 0 ? min : 23;
  for (const [season, round] of [[2026, 6], [2028, 2], [2027, 7]] as const) {
    const desk = draftPickDeskLabel(state, { kind: "pick", season, round, originalTeamId: orig });
    const code = pickCode(`${season}:${round}:${orig}`, false);
    assert.equal(pickText(state, code), desk, `${season} R${round}`);
    assert.equal(pickText(state, -code), desk, "a sent pick reads the same");
  }
  const abbr = state.teams[orig].abbr;
  const row: LedgerEntry = {
    s: 2026, w: 9, ph: LEDGER_PHASES.indexOf("regular"), k: "trade", c: "offer", t: orig,
    n: [pickCode(`2026:6:${orig}`, false), pickCode(`2028:2:${orig}`, false)],
  };
  // The playtest's MIN deal: the desk said "2027 Draft R6" and "2029 Draft R2".
  assert.match(describeLedgerEntry(state, row), new RegExp(`received 2027 Draft R6 \\(${abbr}\\), 2029 Draft R2 \\(${abbr}\\)$`));
});

// ---------------------------------------------------------------------------
// m3: ledger names survive housekeeping
// ---------------------------------------------------------------------------

function retireNeverPlayed(state: GameState, teamId: number) {
  const p = state.players.find((x) => x.teamId === teamId && !x.prospect && x.stats.length === 0
    && !(x.postseasonUsage?.length) && x.careerAwards.length === 0)!;
  assert.ok(p, "a player with no stat lines");
  p.retired = true;
  p.teamId = null;
  p.contract = null;
  return p;
}

ok("playtest 3 m3: a pruned retiree keeps his name and position on every ledger row that names him", () => {
  const state = newGame({ seed: 20261211 });
  const p = retireNeverPlayed(state, state.userTeamId);
  const kept = state.players.find((x) => x.teamId === state.userTeamId && !x.prospect && x.id !== p.id)!;
  const reg = LEDGER_PHASES.indexOf("regular");
  state.ledger = [
    { s: state.season, w: 2, ph: reg, k: "cut", p: [p.id] },
    { s: state.season, w: 2, ph: reg, k: "ps", a: 1, c: "waivers", p: [p.id] },
    { s: state.season, w: 0, ph: LEDGER_PHASES.indexOf("offseason-recap"), k: "retire", a: 1, c: "retire", p: [p.id, kept.id] },
  ];
  const before = state.players.length;
  pruneNeverPlayed(state);
  assert.equal(state.players.some((x) => x.id === p.id), false, "pruning still removes him");
  assert.ok(state.players.length < before);
  const name = `${p.firstName} ${p.lastName} (${p.pos})`;
  const lines = state.ledger.map((e) => describeLedgerEntry(state, e));
  assert.equal(lines[0], `Released ${name}`);
  assert.equal(lines[1], `Cleared waivers and stashed on your practice squad: ${name}`);
  assert.equal(lines[2], `Retired: ${name}, ${kept.firstName} ${kept.lastName} (${kept.pos})`);
  for (const l of lines) assert.doesNotMatch(l, /no longer on file|#\d/);
  // Only the pruned player is snapshotted, once per row.
  assert.deepEqual(state.ledger[2].gone, [[p.id, `${p.firstName} ${p.lastName}`, p.pos]]);
  // A second rollover changes nothing.
  const snap = JSON.stringify(state.ledger);
  pruneNeverPlayed(state);
  assert.equal(JSON.stringify(state.ledger), snap);
  // The ledger screen reads the same line.
  assert.ok(presentLedger(state, { season: "all", group: "all", by: "all" }).rows.some((r) => r.text === `Released ${name}`));
});

ok("keepLedgerNames writes nothing when no row names the player, and nothing without a ledger", () => {
  const state = newGame({ seed: 20261211 });
  const p = retireNeverPlayed(state, 5);
  state.ledger = [{ s: state.season, w: 1, ph: 1, k: "budget", n: [25, 25, 25, 25] }];
  keepLedgerNames(state, [p]);
  assert.equal(state.ledger[0].gone, undefined);
  delete state.ledger;
  pruneNeverPlayed(state);
  assert.equal(state.ledger, undefined, "no ledger is created");
});

ok("an older save whose player was already pruned reads plainly, without an internal id", () => {
  const state = newGame({ seed: 20261211 });
  const row: LedgerEntry = { s: 2026, w: 2, ph: 1, k: "cut", p: [9_999_999] };
  state.ledger = [row];
  assert.equal(describeLedgerEntry(state, row), "Released a player no longer on file");
});

// ---------------------------------------------------------------------------
// News-feed dates follow the same rule (offseason rows used to read "2028 W22")
// ---------------------------------------------------------------------------

ok("a news row written in each phase is dated by the league-year rule", () => {
  const state = newGame({ seed: 20261214 });
  state.season = 2028;
  const want: Record<Phase, string> = {
    preseason: "2028 W0", regular: "2028 W5", playoffs: "2028 W20",
    "offseason-recap": "2028 Season Review", "offseason-tag": "2029 Franchise Tag",
    "offseason-fa": "2029 Free Agency", "offseason-draft": "2029 Draft", "offseason-final": "2029 Roster Cutdown",
  };
  for (const phase of PHASES) {
    state.phase = phase;
    state.week = phase === "preseason" ? 0 : phase === "regular" ? 5 : phase === "playoffs" ? 20 : 22;
    const e: LogEntry = { season: state.season, week: state.week, kind: "transaction", text: phase };
    pushLog(state, e);
    assert.equal(newsWhen(e), want[phase], phase);
    assert.ok(newsWhen(e).startsWith(`${leagueYear(state)} `), `${phase}: the header's year`);
    assert.equal("ph" in e, phase.startsWith("offseason"), `${phase}: only offseason rows are stamped`);
  }
});

ok("results keep their season; older rows fall back plainly", () => {
  assert.equal(newsWhen({ season: 2028, week: 22, kind: "result", ph: 5 }), "2028 W22");
  assert.equal(newsWhen({ season: 2028, week: 22, kind: "transaction", ph: LOG_PHASE_OFFSEASON_BUILD }), "2029 Offseason");
  assert.equal(newsWhen({ season: 2028, week: 22, kind: "transaction" }), "2028 W22", "an unplaced row reads as before");
});

ok("a played offseason: every row from the tag window to cutdown names the coming year", () => {
  const state = newGame({ seed: 20261214 });
  const season = state.season;
  let g = 0;
  while (state.phase !== "offseason-recap" && g++ < 40) advance(state);
  const championship = state.log.length;
  let o = 0;
  while (state.phase !== "preseason" && o++ < 30) {
    if (state.phase === "offseason-fa" || state.phase === "offseason-draft") runOffseasonContinue(state);
    else advanceOffseason(state);
  }
  assert.equal(state.season, season + 1);
  const rows = state.log.slice(championship).filter((e) => e.season === season);
  assert.ok(rows.length > 100, `offseason rows: ${rows.length}`);
  const dates = new Set(rows.map(newsWhen));
  for (const e of rows) {
    assert.equal(typeof e.ph, "number", `stamped: ${e.text}`);
    const label = newsWhen(e);
    assert.ok(label === `${season} Season Review` || label.startsWith(`${season + 1} `), `${label}: ${e.text}`);
    assert.doesNotMatch(label, / W\d+$/, e.text);
  }
  for (const d of [`${season} Season Review`, `${season + 1} Franchise Tag`, `${season + 1} Free Agency`, `${season + 1} Draft`, `${season + 1} Roster Cutdown`]) {
    assert.ok(dates.has(d), `${d} appears (${[...dates].join(", ")})`);
  }
});

console.log(`\nleagueYear: ${passed} passed`);
