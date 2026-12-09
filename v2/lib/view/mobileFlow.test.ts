/**
 * Mobile and flow pass (visual review 2026-12-09). View only: every helper
 * here reads the save, or plain numbers, and writes nothing.
 *
 * Covers: column priority for phone tables and the scroll cue.
 *
 * Run: npx tsx lib/view/mobileFlow.test.ts
 */
import assert from "node:assert/strict";
import { hiddenColumns, MAX_HIDEABLE_COLUMN, scrollEdges } from "./tableColumns";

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

console.log(`mobileFlow: ${passed} passed`);
