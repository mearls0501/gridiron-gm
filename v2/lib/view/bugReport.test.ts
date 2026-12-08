/**
 * Beta bug report: the build label, the recent-error ring buffer, and the
 * report document a tester downloads.
 *
 * - The report carries the save in the same encoded form Export Save writes,
 *   so a report's `save` re-imports through the normal Import path.
 * - The error log keeps only the newest ERROR_LOG_LIMIT entries and clips
 *   each message, so a render loop cannot make the file unbounded.
 *
 * Run: npx tsx lib/view/bugReport.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { decodeSave, encodeSave } from "../store/codec";
import {
  BUG_REPORT_KIND,
  ERROR_LOG_LIMIT,
  buildBugReport,
  buildLabel,
  bugReportFileName,
  clearErrorLog,
  recentErrors,
  recordError,
} from "./bugReport";

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`ok  ${name}`);
}

const prod = { sha: "79bf5ec98cd7d0a5bb8b7ac02998e1d4f468bfb4", env: "production", ref: "main" };

test("build label: short sha, env, branch only when not main", () => {
  assert.equal(buildLabel(prod), "79bf5ec · production");
  assert.equal(buildLabel({ ...prod, env: "preview", ref: "task/x" }), "79bf5ec · preview (task/x)");
  assert.equal(buildLabel({ sha: "dev", env: "local", ref: "" }), "dev · local");
});

test("error log: newest entries kept, messages clipped, errors described", () => {
  clearErrorLog();
  for (let i = 0; i < ERROR_LOG_LIMIT + 7; i++) recordError("console", [`boom ${i}`], "/roster");
  const log = recentErrors();
  assert.equal(log.length, ERROR_LOG_LIMIT);
  assert.equal(log[0].message, "boom 7");
  assert.equal(log[log.length - 1].seq, ERROR_LOG_LIMIT + 7);
  recordError("uncaught", ["x".repeat(10_000)]);
  assert.equal(recentErrors().at(-1)!.message.length, 2000);
  recordError("boundary", [new TypeError("Cannot read properties of undefined")]);
  assert.match(recentErrors().at(-1)!.message, /TypeError: Cannot read properties of undefined/);
  recordError("rejection", [{ code: 7 }]);
  assert.equal(recentErrors().at(-1)!.message, '{"code":7}');
  clearErrorLog();
  assert.equal(recentErrors().length, 0);
});

test("report: carries an importable save, the build and the errors", () => {
  clearErrorLog();
  recordError("console", ["render failed"], "/draft");
  const state = newGame({ userTeamId: 3, name: "Beta Club", seed: 4242 });
  const encoded = JSON.parse(JSON.stringify(encodeSave(state))) as Record<string, unknown>;
  const report = buildBugReport({
    createdAt: "2026-12-08T00:00:00.000Z",
    note: "  draft froze at pick 12  ",
    environment: { userAgent: "test", url: "http://x/draft", viewport: "1280x900" },
    errors: recentErrors(),
    save: encoded,
    saveSource: "memory",
    build: prod,
  });
  assert.equal(report.kind, BUG_REPORT_KIND);
  assert.equal(report.build.sha, prod.sha);
  assert.equal(report.note, "draft froze at pick 12");
  assert.equal(report.errors.length, 1);
  assert.equal(report.errors[0].path, "/draft");
  assert.equal(report.saveSource, "memory");
  // Round trip through a file, then decode as Import does.
  const back = decodeSave((JSON.parse(JSON.stringify(report)) as typeof report).save!);
  assert.equal(back.id, state.id);
  assert.equal(back.seed, state.seed);
  assert.equal(back.userTeamId, 3);
  assert.equal(back.players.length, state.players.length);
});

test("report without a save says so", () => {
  const report = buildBugReport({
    createdAt: "2026-12-08T00:00:00.000Z",
    environment: { userAgent: "", url: "", viewport: "" },
    errors: [],
    save: null,
    saveSource: "disk",
  });
  assert.equal(report.save, null);
  assert.equal(report.saveSource, "none");
  assert.equal(report.note, "");
});

test("file name: safe characters, short sha", () => {
  assert.equal(bugReportFileName("My Franchise!", prod), "bug-report-my-franchise-79bf5ec.json");
  assert.equal(bugReportFileName(null, { sha: "dev", env: "local", ref: "" }), "bug-report-no-save-dev.json");
  assert.equal(bugReportFileName("***", prod), "bug-report-franchise-79bf5ec.json");
});

console.log(`\nbugReport: ${passed} passed`);
