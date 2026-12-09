/**
 * Glossary and first-season guide. View only: nothing here touches the save.
 *
 * Covers: every term has a short definition in a known group; no real-league
 * trademark slips into the copy; the numbers in the copy match the rule
 * constants they describe; every `<Term k="...">` in the UI names a real
 * entry; search; the popover stays on a 390px screen; and the "Start here"
 * checklist's steps, ticks and visibility.
 *
 * Run: npx tsx lib/view/glossary.test.ts
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { GLOSSARY, GLOSSARY_GROUPS, GLOSSARY_KEYS, glossaryRows, searchGlossary, type GlossaryEntry } from "./glossary";
import { popoverPosition, POPOVER_GUTTER } from "./termPopover";
import { firstHubSteps, guideStepForPath, hasPlayedAWeek, inFirstSeason, showStartHere } from "./firstHub";
import { parseGuideSeen } from "./guideProgress";
import { newGame } from "../core/newGame";
import {
  CAMP_ROSTER_LIMIT, IR_MIN_GAMES, IR_RETURN_DESIGNATIONS, PRACTICE_SQUAD_LIMIT, PS_ELEVATIONS_PER_PLAYER,
  ROSTER_LIMIT, SALARY_CAP_BASE, CAP_GROWTH, TRADE_DEADLINE_WEEK,
} from "../core/types";
import { CAP_CARRYOVER_MAX_SHARE } from "../core/select";
import { HOLDOUT_AUTO_REPORT_WEEKS } from "../core/psychology";
import { MAX_VOID_YEARS } from "../core/offseason/contracts";
import { COMP_PICKS_PER_CLUB } from "../core/offseason/draft";
import { FA_ROUNDS } from "../core/offseason/freeAgency";
import { PRIVATE_VISIT_CAP } from "../core/scouting";
import { FOCUS_CAP } from "../core/scoutStaff";
import { STAFF_POINTS } from "../core/staff";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const entries = GLOSSARY as Record<string, GlossaryEntry>;
const def = (k: keyof typeof GLOSSARY) => GLOSSARY[k].definition;
const WORDS: Record<number, string> = { 3: "three", 4: "four", 12: "12", 30: "Thirty" };

// ---------------------------------------------------------------------------
// 1. Every entry is complete and short
// ---------------------------------------------------------------------------

test("every term has a name, a known group and a 1-3 sentence definition", () => {
  assert.ok(GLOSSARY_KEYS.length >= 30, `a real glossary (${GLOSSARY_KEYS.length})`);
  for (const k of GLOSSARY_KEYS) {
    const e = entries[k];
    assert.ok(e.term.trim(), `${k}: term`);
    assert.ok((GLOSSARY_GROUPS as readonly string[]).includes(e.group), `${k}: group`);
    assert.ok(e.definition.trim().length >= 40, `${k}: definition`);
    assert.ok(e.definition.length <= 400, `${k}: short (${e.definition.length})`);
    const sentences = e.definition.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(Boolean);
    assert.ok(sentences.length >= 1 && sentences.length <= 3, `${k}: ${sentences.length} sentences`);
    assert.match(e.definition, /[.!?]$/, `${k}: ends a sentence`);
  }
});

test("the jargon testers meet is all defined", () => {
  for (const k of [
    "capHold", "practiceSquad", "franchiseTag", "holdout", "tradeRequest", "restructure", "voidYears",
    "deadMoney", "carryover", "scoutingCalendar", "depthChart", "injuredReserve", "gamedayInactives",
    "compensatoryPick", "cutdown", "rookieBill", "rosterLimit", "elevation", "waivers",
  ]) {
    assert.ok(k in GLOSSARY, k);
  }
});

test("term names are unique", () => {
  const names = glossaryRows().map((r) => r.term.toLowerCase());
  assert.equal(new Set(names).size, names.length);
});

// ---------------------------------------------------------------------------
// 2. No real-league trademarks
// ---------------------------------------------------------------------------

const BANNED = [
  /\bNFL\b/i, /National Football League/i, /Super Bowl/i, /Pro Bowl/i, /\bAFC\b/, /\bNFC\b/,
  /\bNFLPA\b/i, /Lombardi/i, /Monday Night Football/i,
];

test("no banned real-league term appears in any entry", () => {
  for (const k of GLOSSARY_KEYS) {
    const e = entries[k];
    const text = [e.term, e.definition, ...(e.aliases ?? [])].join(" ");
    for (const re of BANNED) assert.ok(!re.test(text), `${k} mentions ${re}`);
  }
});

// ---------------------------------------------------------------------------
// 3. The numbers in the copy are the numbers in the rules
// ---------------------------------------------------------------------------

test("roster numbers match the rule constants", () => {
  assert.match(def("rosterLimit"), new RegExp(`\\b${ROSTER_LIMIT}\\b`));
  assert.match(def("rosterLimit"), new RegExp(`\\b${CAMP_ROSTER_LIMIT}\\b`));
  assert.match(def("practiceSquad"), new RegExp(`\\b${PRACTICE_SQUAD_LIMIT}\\b`));
  assert.match(def("elevation"), new RegExp(`\\b${PS_ELEVATIONS_PER_PLAYER} times a season`));
  assert.match(def("injuredReserve"), new RegExp(`at least ${IR_MIN_GAMES} games`));
  assert.match(def("injuredReserve"), new RegExp(`miss ${IR_MIN_GAMES} games`));
  assert.match(def("injuredReserve"), new RegExp(`${IR_RETURN_DESIGNATIONS} return designations`));
  assert.match(def("tradeDeadline"), new RegExp(`Week ${TRADE_DEADLINE_WEEK}\\b`));
});

test("cap and contract numbers match the rule constants", () => {
  assert.match(def("salaryCap"), new RegExp(`\\$${SALARY_CAP_BASE / 1_000_000}M`));
  assert.match(def("salaryCap"), new RegExp(`${Math.round(CAP_GROWTH * 100)}% a year`));
  assert.match(def("carryover"), new RegExp(`${Math.round(CAP_CARRYOVER_MAX_SHARE * 100)}% of the cap`));
  assert.match(def("voidYears"), new RegExp(`Up to ${WORDS[MAX_VOID_YEARS]} dummy years`));
  assert.match(def("holdout"), new RegExp(`after ${HOLDOUT_AUTO_REPORT_WEEKS} regular-season weeks`));
  assert.match(def("freeAgency"), new RegExp(`${WORDS[FA_ROUNDS]} waves`));
  assert.match(def("compensatoryPick"), new RegExp(`Up to ${COMP_PICKS_PER_CLUB} per club`));
});

test("scouting and staff numbers match the rule constants", () => {
  assert.match(def("privateVisits"), new RegExp(`^${WORDS[PRIVATE_VISIT_CAP]} a cycle`));
  assert.match(def("focusList"), new RegExp(`Up to ${FOCUS_CAP} prospects`));
  assert.match(def("staffBudget"), new RegExp(`^${STAFF_POINTS} points`));
});

// ---------------------------------------------------------------------------
// 4. Every <Term k="..."> in the UI names a real entry
// ---------------------------------------------------------------------------

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

test("every Term key used in app/ and components/ exists", () => {
  const root = join(__dirname, "..", "..");
  const used = new Map<string, string>();
  for (const file of [...sourceFiles(join(root, "app")), ...sourceFiles(join(root, "components"))]) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/<Term\b[^>]*?\bk=["']([^"']+)["']/g)) used.set(m[1], file);
  }
  assert.ok(used.size >= 20, `Term is applied across the key screens (${used.size} keys)`);
  for (const [k, file] of used) assert.ok(k in GLOSSARY, `${file} uses unknown glossary key "${k}"`);
});

// ---------------------------------------------------------------------------
// 5. Search
// ---------------------------------------------------------------------------

test("an empty search lists every term, alphabetically", () => {
  const all = searchGlossary("  ");
  assert.equal(all.length, GLOSSARY_KEYS.length);
  const names = all.map((r) => r.term);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
});

test("search matches terms and aliases first, then definitions", () => {
  assert.equal(searchGlossary("dead money")[0].key, "deadMoney");
  assert.equal(searchGlossary("IR")[0].key, "injuredReserve");
  assert.equal(searchGlossary("comp pick")[0].key, "compensatoryPick");
  const tag = searchGlossary("TAG").map((r) => r.key);
  assert.equal(tag[0], "franchiseTag");
  assert.ok(tag.includes("restructure"), "a definition mention still matches");
  assert.ok(tag.indexOf("tagExtension") < tag.indexOf("restructure"), "named hits lead");
  assert.equal(searchGlossary("zzzz-no-such-term").length, 0);
});

// ---------------------------------------------------------------------------
// 6. Popover placement on a phone
// ---------------------------------------------------------------------------

test("the popover stays inside a 390px screen with a 16px gutter", () => {
  const vp = { width: 390, height: 844 };
  for (const left of [0, 120, 370]) {
    const p = popoverPosition({ top: 100, bottom: 118, left, width: 20 }, vp, 120);
    assert.ok(p.left >= POPOVER_GUTTER, `left edge at ${left}`);
    assert.ok(p.left + p.width <= vp.width - POPOVER_GUTTER, `right edge at ${left}`);
    assert.ok(p.top > 118, "below the word when it fits");
  }
});

test("the popover flips above a word near the bottom of the screen", () => {
  const p = popoverPosition({ top: 800, bottom: 818, left: 100, width: 40 }, { width: 1440, height: 844 }, 120);
  assert.ok(p.top + 120 <= 800, "above the word");
  assert.equal(p.width, 300, "desktop width");
});

// ---------------------------------------------------------------------------
// 7. The first-season checklist
// ---------------------------------------------------------------------------

const base = newGame({ seed: 20261209 });

test("a new franchise gets five steps, each linked and explained", () => {
  assert.equal(base.phase, "preseason");
  const steps = firstHubSteps(base);
  assert.ok(steps);
  assert.deepEqual(steps.map((s) => s.id), ["depth", "cap", "sim", "inbox", "backup"]);
  assert.deepEqual(steps.map((s) => s.href), ["/depth-chart", "/finances", "/", "/#inbox", "/settings#save-data"]);
  for (const s of steps) {
    assert.ok(s.label && s.detail, `${s.id} says what and why`);
    assert.equal(s.done, false, `${s.id} starts open`);
  }
});

test("steps tick from what the player has seen, and play from the save", () => {
  const seen = new Set(["depth", "backup"]);
  const steps = firstHubSteps(base, seen)!;
  const done = Object.fromEntries(steps.map((s) => [s.id, s.done]));
  assert.deepEqual(done, { depth: true, cap: false, sim: false, inbox: false, backup: true });

  const playing = structuredClone(base);
  playing.phase = "regular";
  playing.week = 1;
  assert.equal(hasPlayedAWeek(playing), false, "week 1 not yet played");
  playing.week = 2;
  assert.equal(hasPlayedAWeek(playing), true);
  assert.equal(firstHubSteps(playing)!.find((s) => s.id === "sim")!.done, true);
  // A "sim" flag in storage cannot tick it: only the save can.
  assert.equal(firstHubSteps(base, new Set(["sim"]))!.find((s) => s.id === "sim")!.done, false);
});

test("the guide belongs to the first season only", () => {
  assert.equal(inFirstSeason(base), true);
  const later = structuredClone(base);
  later.history = [{ season: later.season } as (typeof later.history)[number]];
  assert.equal(firstHubSteps(later), null, "second season");
  const playoffs = structuredClone(base);
  playoffs.phase = "playoffs";
  assert.equal(firstHubSteps(playoffs), null, "postseason");
});

test("the card shows in the preseason, hides on request, and leaves once all is done in-season", () => {
  const steps = firstHubSteps(base)!;
  assert.equal(showStartHere(base, steps, false), true);
  assert.equal(showStartHere(base, steps, true), false, "Hide wins");
  const allSeen = new Set(["depth", "cap", "inbox", "backup"]);
  assert.equal(showStartHere(base, firstHubSteps(base, allSeen)!, false), true, "preseason keeps the ticks on show");
  const playing = structuredClone(base);
  playing.phase = "regular";
  playing.week = 3;
  assert.equal(showStartHere(playing, firstHubSteps(playing, allSeen)!, false), false, "all done in-season");
  assert.equal(showStartHere(playing, firstHubSteps(playing, new Set(["depth"]))!, false), true, "steps left");
  assert.equal(showStartHere(base, null, false), false);
});

test("opening the depth chart or finances is what ticks those steps", () => {
  assert.equal(guideStepForPath("/depth-chart"), "depth");
  assert.equal(guideStepForPath("/finances"), "cap");
  assert.equal(guideStepForPath("/"), null);
  assert.equal(guideStepForPath("/settings"), null, "backup needs an export, not a visit");
});

test("stored progress parses defensively", () => {
  assert.deepEqual([...parseGuideSeen(null)], []);
  assert.deepEqual([...parseGuideSeen("not json")], []);
  assert.deepEqual([...parseGuideSeen('{"depth":true}')], []);
  assert.deepEqual([...parseGuideSeen('["depth","bogus",3,"backup"]')].sort(), ["backup", "depth"]);
});

console.log(`\nglossary: ${passed} passed`);
