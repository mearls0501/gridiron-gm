/** Focused UI regressions. Run against a built server: node scripts/e2e-management.mjs [URL]. */
import assert from "node:assert/strict";
import { takeOfferedGmChair } from "./e2e-desks.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const dir = mkdtempSync(join(tmpdir(), "gm-feedback-"));
execFileSync(process.execPath, ["--import", "tsx", "scripts/e2e-feedback-fixtures.ts", dir], { stdio: "inherit" });
const ids = JSON.parse(readFileSync(join(dir, "ids.json"), "utf8"));
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM });
const errors = [];
const page = await browser.newPage({ viewport: { width: 414, height: 896 } });
page.setDefaultTimeout(60000);
page.on("pageerror", (e) => errors.push(e.message));

async function saved() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("gridiron-gm", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const get = (store, key) => new Promise((resolve, reject) => {
      const req = db.transaction(store).objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const id = await get("meta", "lastSaveId");
    const state = id ? await get("saves", id) : null;
    db.close();
    return state;
  });
}
async function until(check) {
  for (let i = 0; i < 100; i++) {
    const state = await saved();
    if (check(state)) return state;
    await page.waitForTimeout(100);
  }
  throw new Error("Timed out waiting for saved feedback action");
}
async function load(name) {
  await page.goto(base + "/saves", { waitUntil: "networkidle" });
  const firstImport = !(await saved());
  await page.locator('input[type="file"]').setInputFiles(join(dir, name + ".json"));
  await until((s) => s?.name === `Feedback ${name}`);
  if (firstImport) await page.waitForURL(base + "/");
}
const section = (name) => page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });
async function readOnlyVisit(path) {
  const before = await saved();
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("main h1").waitFor();
  assert.deepEqual(await saved(), before, `viewing ${path} must leave save unchanged`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} mobile overflow`);
}
try {
  await load("decisions");
  await page.goto(base + "/", { waitUntil: "networkidle" });
  const hubInbox = await section("Needs Your Decision").innerText();
  assert.equal(await page.getByRole("heading", { name: "Needs attention", exact: true }).count(), 0);
  assert.match(hubInbox, /holdout.*inactive/);
  assert.match(hubInbox, /Vacant offensive coordinator/i);
  assert.match(hubInbox, /before playing Week 9/);
  await readOnlyVisit("/week");
  assert.equal(await section("Needs Your Decision").innerText(), hubInbox);
  await page.getByRole("link").filter({ hasText: /holdout.*inactive/ }).click();
  await page.waitForURL(base + "/finances");
  console.log("ok shared decisions: same urgent list, holdout before kickoff, live deadline and working finance action");

  await load("closed");
  await page.goto(base + "/", { waitUntil: "networkidle" });
  assert.doesNotMatch(await section("Needs Your Decision").innerText(), /trade offer.*on the table/);
  assert.equal(await page.getByRole("heading", { name: "Trade offers", exact: true }).count(), 0);
  await readOnlyVisit("/week");
  assert.doesNotMatch(await page.locator("main").innerText(), /deadline is (THIS|this) week/);
  await page.goto(base + "/trades", { waitUntil: "networkidle" });
  assert.ok(await page.getByText(/Expired \/ unavailable/).count() > 0);
  for (const button of await page.getByRole("button", { name: "Accept", exact: true }).all()) assert.ok(await button.isDisabled());
  await page.goto(base + "/", { waitUntil: "networkidle" });
  assert.doesNotMatch(await section("Needs Your Decision").innerText(), /holdout demand/);
  console.log("ok closed deadline: stale save offers labelled unavailable, absent from action inbox, no late-week deadline prompt");

  await load("annual");
  await readOnlyVisit("/recap");
  assert.ok(await page.getByText("Ability development is pending", { exact: true }).isVisible());
  const before = await saved();
  assert.equal(before.developmentReview, undefined);
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Continue to the Franchise Tag", exact: true }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  const progressed = await until((s) => s?.phase === "offseason-tag" && !!s.developmentReview);
  const row = progressed.developmentReview.players.find((r) => r.playerId === ids.focus);
  assert.equal(row.before, before.players.find((p) => p.id === ids.focus).ovr);
  assert.equal(row.after, progressed.players.find((p) => p.id === ids.focus).ovr);
  assert.equal(row.focus, true);
  assert.equal(row.injuryWeeks, 3);
  await readOnlyVisit("/recap");
  await page.getByText("Development priority", { exact: true }).waitFor({ state: "visible" });
  assert.ok(await page.getByText(/14 GP · 14 GS · 800 snaps/).isVisible());
  assert.ok(await page.getByText(/3 injury weeks remaining at season close/).isVisible());
  assert.ok(await page.getByText(/years remaining at close/).count() > 0);
  const outcomes = section("Your decisions: season evidence");
  assert.equal(await outcomes.locator("tbody tr").count(), 10);
  await outcomes.getByRole("button", { name: /Show all \d+ players/ }).click();
  assert.equal(await outcomes.locator("tbody tr").count(), progressed.developmentReview.players.length);
  await outcomes.getByRole("button", { name: "Show fewer players", exact: true }).click();
  assert.equal(await outcomes.locator("tbody tr").count(), 10);
  assert.deepEqual(await saved(), progressed, "expanding rating history must not mutate the save");

  await page.getByRole("link", { name: /Review retention costs/ }).click();
  await page.waitForURL(base + "/finances");
  await load("legacy");
  await readOnlyVisit("/recap");
  assert.ok(await page.getByText("Rating history unavailable for this season", { exact: true }).isVisible());
  console.log("ok annual feedback: real progression records before/after, focus, role, injury and commitment; reload and legacy fallback work");

  await load("fired");
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "You've been fired", exact: true }).waitFor();
  const oldClub = (await saved()).userTeamId;
  await takeOfferedGmChair(page, { fail: (message) => assert.fail(message), ok: console.log });
  await until((s) => s?.forcedMove?.resolved && s.userTeamId !== oldClub);
  await page.goto(base + "/front-office", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Staff Budget", exact: true }).waitFor();
  console.log("ok actual firing flow: offered chair chosen and front office reachable on new club");

  await load("bye");
  await readOnlyVisit("/");
  assert.ok(await page.getByRole("heading", { name: "First-round bye", exact: true }).isVisible());
  assert.ok(await page.getByRole("button", { name: "Sim Wild Card (your bye)", exact: true }).isVisible());
  assert.doesNotMatch(await page.locator("main").innerText(), /No games scheduled/);
  await readOnlyVisit("/playoffs");
  assert.equal(await page.getByText("Upcoming matchup", { exact: true }).count(), 6);
  console.log("ok Wild Card: explicit first-seed bye and all six projected matchups without mutations");

  await load("divisional");
  await readOnlyVisit("/");
  assert.ok(await page.getByRole("heading", { name: "Divisional up next", exact: true }).isVisible());
  const pre = await saved();
  assert.equal(pre.games.filter((g) => g.playoffRound === "DIV").length, 0);
  await readOnlyVisit("/playoffs");
  assert.equal(await page.getByText("Upcoming matchup", { exact: true }).count(), 4);
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sim DIV Round", exact: true }).click();
  const played = await until((s) => s?.playoffs?.round === "CONF");
  assert.equal(played.games.filter((g) => g.playoffRound === "DIV" && g.played).length, 4);
  const gamesBefore = JSON.stringify(played.games);
  await readOnlyVisit("/playoffs");
  assert.equal(await page.getByText("Upcoming matchup", { exact: true }).count(), 2);
  assert.equal(JSON.stringify((await saved()).games), gamesBefore);
  console.log("ok Divisional: preview → actual round sim → reseeded Conference previews, results unchanged on navigation/reload");

  await load("missed");
  await readOnlyVisit("/");
  assert.ok(await page.getByRole("heading", { name: "Your season is complete", exact: true }).isVisible());
  assert.ok(await page.getByRole("button", { name: "Continue league: Wild Card", exact: true }).isVisible());
  await load("championship");
  await readOnlyVisit("/");
  assert.match(await page.locator("main").innerText(), /Neutral site/);
  await readOnlyVisit("/playoffs");
  assert.equal(await page.getByText("Upcoming matchup", { exact: true }).count(), 1);
  console.log("ok missed qualifier and neutral-site Championship preview");

  await load("eliminated");
  await readOnlyVisit("/");
  assert.ok(await page.getByRole("heading", { name: "Eliminated in the Conference Championship", exact: true }).isVisible());
  assert.match(await page.locator("main").innerText(), /ended your run, \d+–\d+/);
  assert.ok(await page.getByText(/your former coordinator/).isVisible());
  assert.ok(await page.getByRole("button", { name: "Continue league: Championship", exact: true }).isVisible());
  await page.getByRole("link", { name: "Elimination box score" }).click();
  await page.waitForURL(/\/game\/\d+$/);
  assert.match(await page.locator("main").innerText(), /Conference Championship · Final/);
  await load("champion");
  await readOnlyVisit("/");
  assert.ok(await page.getByRole("heading", { name: "2026 champions", exact: true }).isVisible());
  await page.getByRole("link", { name: "Review your season", exact: true }).click();
  await page.waitForURL(base + "/recap");
  console.log("ok season endings: loss, score, supported former-OC link, box-score route, champion and review route");
  if (process.env.GM_PLAYTEST_SAVE) {
  await page.goto(base + "/saves", { waitUntil: "networkidle" });
  await page.locator('input[type="file"]').setInputFiles(process.env.GM_PLAYTEST_SAVE);
  await until((s) => s?.seed === 161026 && s?.season === 2028);
  await readOnlyVisit("/");
  assert.ok(await page.getByRole("heading", { name: "Eliminated in the Conference Championship", exact: true }).isVisible());
  assert.match(await page.locator("main").innerText(), /13–20/);
  assert.match(await page.locator("main").innerText(), /former coordinator/);
  console.log("ok original Boston 2028 save: actual conference loss and former-OC connection surfaced");
  }
  if (process.env.ARTIFACT_DIR) await page.screenshot({ path: process.env.ARTIFACT_DIR + "/season-feedback-mobile.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log("FEEDBACK + PLAYOFF E2E PASSED (414px; no page errors)");
} catch (error) {
  if (process.env.ARTIFACT_DIR) {
    await page.screenshot({ path: process.env.ARTIFACT_DIR + "/failure.png", fullPage: true });
    writeFileSync(process.env.ARTIFACT_DIR + "/failure.txt", await page.locator("body").innerText());
    writeFileSync(process.env.ARTIFACT_DIR + "/failure-state.json", JSON.stringify(await saved()));
  }
  throw error;
} finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
