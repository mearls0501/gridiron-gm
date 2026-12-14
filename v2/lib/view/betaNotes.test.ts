/**
 * Closed-beta copy: every section has content, the links point where the
 * issue forms and pages actually are, and the info pages work without a save.
 *
 * Run: npx tsx lib/view/betaNotes.test.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BETA_BANNER_KEY,
  BETA_PAGE,
  BUG_REPORT_URL,
  FEEDBACK_URL,
  HOW_TO_REPORT,
  KNOWN_ISSUES,
  PRIVACY_DETAILS,
  PRIVACY_LINE,
  PRIVACY_NOTE,
  PRIVACY_PAGE,
  REPO_URL,
  WHATS_NEW,
} from "./betaNotes";
import { forcedMoveKeepsRoute, isStandaloneRoute, showNewGameScreen } from "./newGameRoute";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok  ${name}`);
}

const v2 = join(__dirname, "..", "..");
const repoRoot = join(v2, "..");

test("every section has content", () => {
  assert.ok(WHATS_NEW.length >= 5);
  for (const item of WHATS_NEW) {
    assert.ok(item.title.trim().length > 0);
    assert.ok(item.detail.trim().length > 0);
  }
  // "Being worked on" may be empty between fixes; the page then hides it.
  assert.ok(KNOWN_ISSUES.some((i) => i.status === "known"));
  for (const i of KNOWN_ISSUES) assert.ok(i.text.trim().length > 0);
  assert.ok(HOW_TO_REPORT.length >= 2);
  assert.ok(PRIVACY_DETAILS.length > 0);
});

test("no duplicate entries (React keys)", () => {
  assert.equal(new Set(WHATS_NEW.map((i) => i.title)).size, WHATS_NEW.length);
  assert.equal(new Set(KNOWN_ISSUES.map((i) => i.text)).size, KNOWN_ISSUES.length);
  assert.equal(new Set(HOW_TO_REPORT).size, HOW_TO_REPORT.length);
});

test("player-facing copy: no PR numbers or file paths", () => {
  const all = [
    ...WHATS_NEW.flatMap((i) => [i.title, i.detail]),
    ...KNOWN_ISSUES.map((i) => i.text),
    ...HOW_TO_REPORT,
    ...PRIVACY_DETAILS,
  ];
  for (const s of all) {
    assert.doesNotMatch(s, /#\d+/, s);
    assert.doesNotMatch(s, /\.tsx?\b|lib\/|app\//, s);
  }
});

test("privacy note is the approved wording, and the short line is its start", () => {
  assert.equal(
    PRIVACY_NOTE,
    "Your game lives in this browser. Nothing is sent anywhere: no accounts, no analytics, no cookies. Export a backup from Settings to move or keep your save."
  );
  assert.ok(PRIVACY_NOTE.startsWith(PRIVACY_LINE));
});

test("GitHub links target this repo's issue forms, which exist", () => {
  assert.equal(REPO_URL, "https://github.com/mearls0501/gridiron-gm");
  assert.equal(BUG_REPORT_URL, "https://github.com/mearls0501/gridiron-gm/issues/new?template=bug_report.yml");
  assert.equal(FEEDBACK_URL, "https://github.com/mearls0501/gridiron-gm/issues/new?template=feedback.yml");
  for (const url of [BUG_REPORT_URL, FEEDBACK_URL]) {
    const file = new URL(url).searchParams.get("template")!;
    assert.ok(existsSync(join(repoRoot, ".github", "ISSUE_TEMPLATE", file)), file);
  }
  const config = readFileSync(join(repoRoot, ".github", "ISSUE_TEMPLATE", "config.yml"), "utf8");
  assert.match(config, /^blank_issues_enabled:\s*false\s*$/m);
});

test("the how-to-report copy says GitHub needs an account", () => {
  assert.ok(HOW_TO_REPORT.some((s) => /GitHub account/.test(s)));
});

test("internal pages exist and open without a franchise", () => {
  for (const route of [BETA_PAGE, PRIVACY_PAGE]) {
    assert.ok(existsSync(join(v2, "app", route.slice(1), "page.tsx")), route);
    assert.equal(isStandaloneRoute(route), true, route);
    assert.equal(forcedMoveKeepsRoute(route), true, route);
  }
  assert.equal(isStandaloneRoute("/"), false);
  assert.equal(isStandaloneRoute("/settings"), false);
  // Other routes with no save still get the new-game screen.
  assert.equal(showNewGameScreen("/roster", false), true);
});

test("banner key is namespaced", () => {
  assert.match(BETA_BANNER_KEY, /^gridiron-gm:/);
});

console.log(`\nbetaNotes: ${passed} passed`);
