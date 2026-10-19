/** Focused UI regressions. Run against a built server: node scripts/e2e-management.mjs [URL]. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const dir = mkdtempSync(join(tmpdir(), "gm-management-"));
execFileSync(process.execPath, ["--import", "tsx", "scripts/e2e-management-fixtures.ts", dir], { stdio: "inherit" });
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
  throw new Error("Timed out waiting for saved management action");
}
async function load(name) {
  await page.goto(base + "/saves", { waitUntil: "networkidle" });
  const firstImport = !(await saved());
  await page.locator('input[type="file"]').setInputFiles(join(dir, name + ".json"));
  await until((s) => s?.name === `Management ${name === "waivers" ? "waiver" : name} regression`);
  if (firstImport) await page.waitForURL(base + "/");
}
const activeCount = (s) => s.players.filter((p) => p.teamId === s.userTeamId && !p.retired && !p.prospect && !p.status).length;
try {
  await load("coaching");
  await page.goto(base + "/staff", { waitUntil: "networkidle" });
  const oc = page.locator("section").filter({ has: page.getByRole("heading", { name: "Offensive Coordinator", exact: true }) });
  await oc.getByRole("button", { name: "Hire", exact: true }).click();
  const market = page.locator("section").filter({ has: page.getByRole("heading", { name: "Hire a Offensive Coordinator", exact: true }) });
  await market.getByRole("button", { name: "Hire", exact: true }).first().waitFor();
  const first = await saved();
  assert.ok(await market.getByRole("button", { name: "Hire", exact: true }).count() >= 2);
  await market.getByRole("button", { name: "Close", exact: true }).click();
  await oc.getByRole("button", { name: "Hire", exact: true }).click();
  assert.deepEqual((await saved()).coachMarket, first.coachMarket);
  await market.getByRole("button", { name: "Hire", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm hire", exact: true }).click();
  await until((s) => !!s.teams[s.userTeamId].coaches.oc);
  await page.reload({ waitUntil: "networkidle" });
  assert.ok((await saved()).teams[first.userTeamId].coaches.oc);
  console.log("ok coaching: empty OC market repaired, stable on reopen, hire persists");

  await load("waivers");
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start the Season", exact: true }).isDisabled().then((disabled) => assert.ok(disabled));
  await page.goto(base + "/roster", { waitUntil: "networkidle" });
  const pre = await saved();
  assert.equal(activeCount(pre), 51);
  await page.getByRole("button", { name: "Resolve preseason claims", exact: true }).click();
  const resolved = await until((s) => activeCount(s) === 53);
  assert.equal(resolved.phase, "preseason");
  assert.equal(resolved.week, 0);
  assert.equal(resolved.rngState, pre.rngState);
  assert.equal(resolved.games.length, 0);
  assert.equal(await page.getByText(/awarded to your active roster/).count(), 2);
  await page.goto(base + "/", { waitUntil: "networkidle" });
  const start = page.getByRole("button", { name: "Start the Season", exact: true });
  assert.ok(await start.isEnabled());
  await start.click();
  await page.getByRole("button", { name: /^Confirm/ }).click();
  const started = await until((s) => s.phase === "regular");
  assert.equal(started.week, 1);
  assert.ok(started.games.every((g) => !g.played));
  console.log("ok waivers: 51/53 claims resolve without advance, then season starts legally");

  await load("roster");
  await page.goto(base + "/roster", { waitUntil: "networkidle" });
  const ir = page.locator("section").filter({ has: page.getByRole("heading", { name: "Injured Reserve", exact: true }) });
  assert.ok(await ir.getByRole("button", { name: "Activate from IR" }).isDisabled());
  assert.match(await ir.innerText(), /No open 53-man roster slot/);
  const before = await saved();
  await page.getByRole("button", { name: "Auto-fill roster", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  assert.deepEqual(await saved(), before);
  const active = page.locator("section").filter({ has: page.getByRole("heading", { name: /Active Roster$/ }) });
  await active.getByRole("button", { name: "Release", exact: true }).first().click();
  await active.getByRole("button", { name: /^Confirm/ }).first().click();
  await until((s) => activeCount(s) === 52);
  assert.ok(await ir.getByRole("button", { name: "Activate from IR" }).isEnabled());
  await ir.getByRole("button", { name: "Activate from IR" }).click();
  const returned = await until((s) => !s.players.find((p) => p.id === ids.recovered).status);
  assert.equal(activeCount(returned), 53);
  assert.equal(returned.teams[returned.userTeamId].irReturnsUsed ?? 0, before.teams[before.userTeamId].irReturnsUsed ?? 0);
  assert.deepEqual(returned.teams[returned.userTeamId].depthChart, before.teams[before.userTeamId].depthChart);
  await page.goto(base + "/depth-chart", { waitUntil: "networkidle" });
  const guards = page.locator("section").filter({ has: page.getByRole("heading", { name: "OG", exact: true }) });
  const row = guards.locator("tr").filter({ has: page.locator(`a[href="/player/${ids.guard}"]`) });
  await row.getByRole("button", { name: "Promote to starter" }).click();
  const promoted = await until((s) => s.teams[s.userTeamId].depthChart.OG[0] === ids.guard);
  assert.deepEqual(promoted.teams[promoted.userTeamId].depthChart.OG.slice(1), before.teams[before.userTeamId].depthChart.OG.filter((id) => id !== ids.guard));
  console.log("ok roster: blocked IR reason, cancel is inert, activation preserves chart, explicit promotion works");
  await page.goto(base + "/roster", { waitUntil: "networkidle" });
  const spare = promoted.players.find((p) => p.teamId === promoted.userTeamId && p.pos === "P" && !p.status);
  const spareRow = page.locator("tr").filter({ has: page.locator(`a[href="/player/${spare.id}"]`) });
  await spareRow.getByRole("button", { name: "Release", exact: true }).click();
  await spareRow.getByRole("button", { name: "Confirm", exact: true }).click();
  await until((s) => activeCount(s) === 52);
  await page.getByRole("button", { name: "Auto-fill roster", exact: true }).click();
  const proposal = page.getByRole("dialog");
  assert.match(await proposal.innerText(), /Sign .*cap hit/);
  await page.screenshot({ path: "/tmp/franchise-management-repair-mobile.png" });
  await proposal.getByRole("button", { name: "Apply roster repair", exact: true }).click();
  const repaired = await until((s) => activeCount(s) === 53);
  assert.deepEqual(repaired.teams[repaired.userTeamId].depthChart, promoted.teams[promoted.userTeamId].depthChart);
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(activeCount(await saved()), 53);
  console.log("ok repair: proposed signing applies, preserves manual chart, and survives reload");
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: "/tmp/franchise-management-failure.png", fullPage: true });
  throw error;
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
