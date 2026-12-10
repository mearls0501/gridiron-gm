/**
 * Mobile and flow pass (visual review 2026-12-09). View only: every helper
 * here reads the save, or plain numbers, and writes nothing.
 *
 * Covers: column priority for phone tables and the scroll cue; the shared
 * phase action (hub, This Week, Season Review) and where the postseason card
 * goes in the offseason; Season Review in the nav; routine ledger rows
 * folded into one line per season; the first hub's "Start here" steps
 * (since the glossary pass, a first-season checklist).
 *
 * Run: npx tsx lib/view/mobileFlow.test.ts
 */
import assert from "node:assert/strict";
import { hiddenColumns, MAX_HIDEABLE_COLUMN, scrollEdges } from "./tableColumns";
import { newGame } from "../core/newGame";
import { OFFSEASON_STEPS } from "../core/offseason";
import { phaseActionPlan, postseasonCardMode, seasonReviewInNav } from "./phaseAction";
import { groupLedgerRows, presentLedger, type LedgerRowView } from "./ledger";
import { firstHubSteps, SCOUTING_CALENDAR_HELP } from "./firstHub";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

// ---------------------------------------------------------------------------
// 1. Phone tables: priority columns and the scroll cue
// ---------------------------------------------------------------------------

test("untagged tables hide nothing", () => {
  assert.deepEqual(hiddenColumns(undefined), { phone: "", tablet: "" });
  assert.deepEqual(hiddenColumns(["key", "key", "key"]), { phone: "", tablet: "" });
});

test("sm hides on a phone only; lg hides on a phone and a tablet", () => {
  // Roster-like: Player, Pos, #, Age, OVR, POT, Cap, Yrs, Status, actions.
  const h = hiddenColumns(["key", "key", "sm", "sm", "key", "lg", "key", "lg", "sm", "key"]);
  assert.equal(h.phone, "3 4 6 8 9");
  assert.equal(h.tablet, "6 8");
});

test("the name column and the action column are never hidden by position", () => {
  const h = hiddenColumns(["lg", "sm", "key"]);
  assert.equal(h.phone, "2", "column 1 is the row's name and always shows");
  assert.ok(!h.phone.split(" ").includes("3"));
});

test("columns past the CSS rule range are left visible", () => {
  const cols = Array.from({ length: MAX_HIDEABLE_COLUMN + 3 }, () => "sm" as const);
  const nums = hiddenColumns(cols).phone.split(" ").map(Number);
  assert.equal(Math.max(...nums), MAX_HIDEABLE_COLUMN);
  assert.equal(nums.length, MAX_HIDEABLE_COLUMN - 1);
});

test("scroll cue: which edge has more columns behind it", () => {
  assert.deepEqual(scrollEdges(0, 390, 390), { left: false, right: false }, "fits: no cue");
  assert.deepEqual(scrollEdges(0, 900, 390), { left: false, right: true }, "at the start: right only");
  assert.deepEqual(scrollEdges(200, 900, 390), { left: true, right: true }, "in the middle: both");
  assert.deepEqual(scrollEdges(510, 900, 390), { left: true, right: false }, "at the end: left only");
  assert.deepEqual(scrollEdges(-12, 900, 390), { left: false, right: true }, "Safari overscroll clamps");
  assert.deepEqual(scrollEdges(509.6, 900, 390), { left: true, right: false }, "sub-pixel end counts as the end");
});

// ---------------------------------------------------------------------------
// 2-3. One phase action for every phase page; the postseason card steps aside
// ---------------------------------------------------------------------------

const base = newGame({ seed: 20261209 });

test("preseason: Start the Season, behind a confirm, no sim menu", () => {
  assert.equal(base.phase, "preseason");
  const plan = phaseActionPlan(base);
  assert.equal(plan.label, "Start the Season");
  assert.equal(plan.confirm, true);
  assert.equal(plan.simMenu, false);
  assert.equal(plan.startsSeason, false);
});

test("regular season: Play Week N straight away, with the sim menu", () => {
  const st = structuredClone(base);
  st.phase = "regular";
  st.week = 3;
  const plan = phaseActionPlan(st);
  assert.match(plan.label, /^(Play Week 3|Advance Week 3 \(Bye\))$/);
  assert.equal(plan.confirm, false);
  assert.equal(plan.simMenu, true);
});

test("every offseason step: its own Continue label, behind a confirm", () => {
  for (const phase of ["offseason-recap", "offseason-tag", "offseason-fa", "offseason-draft"] as const) {
    const st = structuredClone(base);
    st.phase = phase;
    const plan = phaseActionPlan(st);
    assert.equal(plan.label, OFFSEASON_STEPS[phase].action, phase);
    assert.equal(plan.confirm, true, phase);
    assert.equal(plan.simMenu, false, phase);
  }
  const recap = structuredClone(base);
  recap.phase = "offseason-recap";
  assert.equal(phaseActionPlan(recap).label, "Continue to the Franchise Tag");
});

test("the postseason card is full in season, one line at Season Review, gone after", () => {
  assert.equal(postseasonCardMode("regular"), "full");
  assert.equal(postseasonCardMode("playoffs"), "full");
  assert.equal(postseasonCardMode("offseason-recap"), "compact");
  for (const p of ["offseason-tag", "offseason-fa", "offseason-draft", "offseason-final", "preseason"] as const) {
    assert.equal(postseasonCardMode(p), "none", p);
  }
});

test("Season Review is in the nav only while it is the live phase", () => {
  assert.equal(seasonReviewInNav("offseason-recap"), true);
  assert.equal(seasonReviewInNav("offseason-tag"), false);
  assert.equal(seasonReviewInNav("regular"), false);
});

// ---------------------------------------------------------------------------
// 8. Decision ledger: routine gameday rows fold into one line per season
// ---------------------------------------------------------------------------

function row(key: string, campaign: number, when: string, by: "You" | "Game", routine: boolean): LedgerRowView {
  return {
    key, campaign, when, by, cause: by === "Game" ? "Gameday inactives" : null,
    group: routine ? "gameday" : "roster", text: key, note: null, players: [], routine,
  };
}

test("routine rows fold into one line per season, at the newest one's place", () => {
  // Newest first, as presentLedger returns them.
  const rows = [
    row("s2-wk3-scratch", 2027, "Week 3", "Game", true),
    row("s2-sign", 2027, "Week 2", "You", false),
    row("s2-wk2-scratch", 2027, "Week 2", "Game", true),
    row("s2-wk1-scratch", 2027, "Week 1", "Game", true),
    row("s1-trade", 2026, "Week 8", "You", false),
    row("s1-wk7-scratch", 2026, "Week 7", "Game", true),
    row("s1-wk6-scratch", 2026, "Week 6", "Game", true),
  ];
  const items = groupLedgerRows(rows);
  assert.deepEqual(items.map((i) => (i.kind === "row" ? i.row.key : i.key)), [
    "routine-2027", "s2-sign", "s1-trade", "routine-2026",
  ]);
  const g = items[0];
  assert.ok(g.kind === "routine");
  assert.equal(g.rows.length, 3);
  assert.equal(g.span, "Week 1 to Week 3");
  assert.match(g.label, /3 times/);
});

test("your own moves and non-routine game moves are never folded", () => {
  const rows = [row("a", 2026, "Week 1", "You", false), row("b", 2026, "Week 1", "Game", false)];
  assert.deepEqual(groupLedgerRows(rows).map((i) => i.kind), ["row", "row"]);
});

test("a season with one routine row keeps it as a plain row", () => {
  const items = groupLedgerRows([row("only", 2026, "Week 4", "Game", true)]);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "row");
});

test("presentLedger flags only the game's gameday rows as routine", () => {
  const st = structuredClone(base);
  st.ledger = [
    { s: st.season, ph: 1, w: 3, k: "inactives", a: 1, c: "gameday", p: [st.players[0].id] },
    { s: st.season, ph: 1, w: 3, k: "cut", p: [st.players[1].id] },
  ] as typeof st.ledger;
  const view = presentLedger(st, { season: "all", group: "all", by: "all" });
  const byText = new Map(view.rows.map((r) => [r.group, r.routine]));
  assert.equal(byText.get("gameday"), true);
  assert.equal(byText.get("roster"), false);
});

// ---------------------------------------------------------------------------
// 10. First hub: a short, non-urgent "Start here"
// ---------------------------------------------------------------------------

test("a new franchise's preseason hub lists where to look first", () => {
  const steps = firstHubSteps(base);
  assert.ok(steps);
  assert.ok(steps.length >= 3 && steps.length <= 5, "short");
  // The first-season checklist (lib/view/glossary.test.ts covers the ticks).
  assert.deepEqual(steps.slice(0, 2).map((s) => s.href), ["/depth-chart", "/finances"]);
  for (const s of steps) assert.ok(s.label && s.detail, "every step says what and why");
});

test("Start here leaves once a season is archived or the first season ends", () => {
  const later = structuredClone(base);
  later.history = [{ season: later.season } as (typeof later.history)[number]];
  assert.equal(firstHubSteps(later), null, "second preseason");
  const started = structuredClone(base);
  started.phase = "regular";
  assert.ok(firstHubSteps(started), "the checklist runs through the first regular season");
  const playoffs = structuredClone(base);
  playoffs.phase = "playoffs";
  assert.equal(firstHubSteps(playoffs), null, "playoffs");
});

test("the scouting calendar note is explained in plain words", () => {
  const text = SCOUTING_CALENDAR_HELP.join(" ");
  assert.match(text, /windows/);
  assert.match(text, /30 private visits/);
  assert.match(text, /two-study/);
  assert.match(text, /not urgent|None of it is urgent/);
});

console.log(`mobileFlow: ${passed} passed`);
