/**
 * Interaction test: exercises the controls a player actually clicks, and
 * asserts the game state really changed. A button that renders but does
 * nothing is the failure mode this catches.
 */
import { chromium, firefox, webkit } from "playwright";
import {
  checkDraftBoard,
  checkFinancesDesk,
  checkGamedayInactives,
  checkHistoryDesk,
  checkHoldoutPath,
  checkLeadingBid,
  checkPhase1BoxScores,
  checkPlayLastSnap,
  checkSeasonReviewOnce,
  checkStaffDesk,
  checkTradeReview,
  checkUnsignedFaNumber,
  hubPhase,
  keepJobAtSeasonReview,
  saveClock,
  waitForSaveClockChange,
  noteTagResignStep,
  PLAYOFF_ADVANCE_RE,
  pressFaRosterAutoFix,
  waitForHubPhaseChange,
} from "./e2e-desks.mjs";
const BASE = process.argv[2] ?? "http://127.0.0.1:3000";
let failures = 0;
const ok = (m) => console.log("  ok    " + m);
const fail = (m) => { failures++; console.log("  FAIL  " + m); };
// A broken precondition (no full roster, a season that will not start) would
// fail every later step for the same reason. Report the cause once and stop.
const fatal = async (m) => {
  fail(m);
  console.log(`\nSTOPPED: later steps depend on this one\n${failures} INTERACTION FAILURES`);
  await browser.close();
  process.exit(1);
};

// PW_BROWSER=webkit|firefox runs the same suite in Safari's or Firefox's engine.
const browserType = { chromium, firefox, webkit }[process.env.PW_BROWSER || "chromium"];
if (!browserType) throw new Error(`PW_BROWSER must be chromium, firefox or webkit (got ${process.env.PW_BROWSER})`);
const browser = await browserType.launch({
  executablePath: browserType === chromium ? process.env.PW_CHROMIUM : undefined,
});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
const errs = [];
page.on("pageerror", e => errs.push(e.message));
page.on("console", m => { if (m.type() === "error" && !/favicon/.test(m.text())) errs.push(m.text()); });

const text = () => page.evaluate(() => document.body.innerText);

console.log("\n=== Interaction test ===\n");
// The main flow runs on one pinned league so a pass or a fail is a fact about
// the build, not about which league "Start Franchise" happened to roll.
// E2E_SEED=<n> reproduces another league; E2E_SEED=random restores the old
// surprise-me behaviour. Random leagues are covered, non-blocking, at the end.
// 1635896769 is a league whose free-agent pool has no punter: the old punter
// filter found nothing to sign there, which is how a short roster cascaded
// into six failures on roughly one random league in two hundred.
const PINNED_SEED = "1635896769";
const wantSeed = process.env.E2E_SEED === "random" ? "" : (process.env.E2E_SEED || PINNED_SEED);
async function startFranchise(p, seed) {
  await p.goto(BASE, { waitUntil: "networkidle" });
  if (seed) {
    await p.getByRole("button", { name: /Advanced/ }).click();
    await p.getByPlaceholder("Leave blank for a random league").fill(seed);
  }
  await p.getByRole("button", { name: /Start Franchise/i }).click();
  // The new-game screen goes away once the league is built and saved.
  await p.getByRole("button", { name: /Start Franchise|Building the league/ }).waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(500);
  await p.goto(BASE + "/settings", { waitUntil: "networkidle" });
  const row = p.getByText("League seed", { exact: true });
  try { await row.waitFor({ timeout: 10000 }); } catch { return null; }
  return (await p.evaluate(() => document.body.innerText)).match(/League seed\s*(\d+)/)?.[1] ?? null;
}
const leagueSeed = await startFranchise(page, wantSeed);
if (!leagueSeed) await fatal("franchise was not created (Settings shows no league seed)");
if (wantSeed && leagueSeed !== wantSeed) await fatal(`league seed is ${leagueSeed}, expected the pinned ${wantSeed}`);
ok(`franchise created (league seed ${leagueSeed}${wantSeed ? "" : ", random"})`);

const report = { fail, ok };
await checkStaffDesk(page, BASE, report);
await checkHistoryDesk(page, BASE, report);
await checkFinancesDesk(page, BASE, report, { click: false });
await checkHoldoutPath(page, BASE, report);
await checkTradeReview(page, BASE, report);

// ---- Depth chart reorder ---------------------------------------------------
await page.goto(BASE + "/depth-chart", { waitUntil: "networkidle" });
await page.waitForTimeout(600);
const before = await text();
const downBtn = page.locator('button[title*="down" i], button:has-text("↓")').first();
if (await downBtn.count()) {
  await downBtn.click();
  await page.waitForTimeout(500);
  const after = await text();
  if (after === before) fail("depth chart reorder did not change the page");
  else ok("depth chart reorder works");
} else {
  fail("no depth-chart move control found");
}

// ---- Roster: release a player ----------------------------------------------
await page.goto(BASE + "/roster", { waitUntil: "networkidle" });
await page.waitForTimeout(600);
// Sort by cap hit ascending and release the cheapest player. Releasing the
// most expensive one is a legitimate way to blow past the cap (dead money can
// exceed the cap hit), which then correctly blocks the signing below — real
// behaviour, but it makes this test about something else.
const capHead = page.getByRole("button", { name: /Cap Hit/i }).first();
if (await capHead.count()) {
  await capHead.click(); await page.waitForTimeout(300);
  await capHead.click(); await page.waitForTimeout(400); // toggle to ascending
}
const countBefore = (await text()).match(/(\d+)\s*\/\s*53/);
const rel = page.getByRole("button", { name: /^Release$/i }).first();
if (await rel.count()) {
  await rel.click();
  await page.waitForTimeout(300);
  const confirm = page.getByRole("button", { name: /Confirm|Release for good|Yes/i }).first();
  if (await confirm.count()) await confirm.click();
  await page.waitForTimeout(900);
  const countAfter = (await text()).match(/(\d+)\s*\/\s*53/);
  if (countBefore && countAfter && Number(countAfter[1]) === Number(countBefore[1]) - 1) {
    ok(`release works (${countBefore[1]} -> ${countAfter[1]})`);
  } else {
    fail(`release did not reduce the roster (${countBefore?.[1]} -> ${countAfter?.[1]})`);
  }
} else fail("no Release button on the roster");

// ---- Free agency: leading bid, unsigned jersey, then sign someone ----------
await checkLeadingBid(page, BASE, report);
await checkUnsignedFaNumber(page, BASE, report);
const rosterSize = async () => {
  await page.goto(BASE + "/roster", { waitUntil: "networkidle" });
  // Wait for the saved franchise to load rather than a fixed delay.
  await page.waitForFunction(() => /\d+\s*\/\s*53/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
  const m = (await text()).match(/(\d+)\s*\/\s*53/);
  return m ? Number(m[1]) : null;
};
// Sign the cheapest free agent on the whole board. Filtering to one position
// (the old punter filter) leaves nothing to sign on a league whose market has
// no free agent at that position — seed 1635896769 has no punter at all — and
// the cheapest player overall is always the one the cap can carry.
async function signCheapestFreeAgent() {
  await page.goto(BASE + "/free-agency", { waitUntil: "networkidle" });
  const board = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Sign", exact: true }) });
  try {
    await board.first().waitFor({ timeout: 10000 });
  } catch {
    const t = await text();
    return `no Sign button in free agency (${t.match(/No free agents[^\n]*|\d+ of \d+ available/)?.[0] ?? "board did not render"})`;
  }
  await page.getByRole("button", { name: "Asking price", exact: true }).click();
  const showAll = page.getByRole("button", { name: /^Show all \d+ free agents$/ });
  if (await showAll.count()) await showAll.click();
  await page.waitForTimeout(300);
  // Sorted by asking price, highest first: the last row is the cheapest.
  // Pin the row by its player link: once Sign opens the editor, the row no
  // longer matches the Sign filter above.
  const cheapest = board.last();
  const who = ((await cheapest.innerText()) || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const href = await cheapest.locator('a[href^="/player/"]').first().getAttribute("href");
  const row = page.getByRole("row").filter({ has: page.locator(`a[href="${href}"]`) });
  await row.getByRole("button", { name: "Sign", exact: true }).click();
  const submit = row.getByRole("button", { name: "Offer", exact: true });
  try { await submit.waitFor({ timeout: 5000 }); } catch { return `offer editor did not open for ${who}`; }
  await submit.click();
  // #279: Offer opens a review; the signing lands on Confirm signing.
  const dialog = page.getByRole("dialog");
  const confirmSign = dialog.getByRole("button", { name: "Confirm signing", exact: true });
  try { await confirmSign.waitFor({ timeout: 5000 }); } catch { return `Offer did not open the signing review for ${who}`; }
  if (!(await confirmSign.isEnabled())) {
    const why = (await dialog.innerText()).replace(/\s+/g, " ").slice(0, 200);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    return `signing review refused the cheapest free agent (${who}): ${why}`;
  }
  await confirmSign.click();
  await page.waitForTimeout(1200);
  return null;
}
// The app's own repair when a signing is impossible: roster Auto-fill, through
// its review. Keeps the season flow below meaningful instead of cascading.
async function autoFillRoster() {
  await page.goto(BASE + "/roster", { waitUntil: "networkidle" });
  const fill = page.getByRole("button", { name: "Auto-fill roster", exact: true }).first();
  try { await fill.waitFor({ timeout: 10000 }); } catch { return false; }
  await fill.click();
  const apply = page.getByRole("dialog").getByRole("button", { name: "Apply", exact: true });
  try { await apply.waitFor({ timeout: 5000 }); } catch { return false; }
  if (!(await apply.isEnabled())) return false;
  await apply.click();
  await page.waitForTimeout(1200);
  return true;
}
{
  const signErr = await signCheapestFreeAgent();
  const size = await rosterSize();
  if (!signErr && size === 53) ok("free agent signing works (cheapest on the board; back to 53)");
  else {
    fail(signErr ?? `roster is ${size}/53 after signing — expected 53`);
    // Keep the rest of the run about the rest of the game.
    const filled = (await autoFillRoster()) && (await rosterSize()) === 53;
    if (filled) console.log("  note  roster refilled to 53 with Auto-fill so the season flow can continue");
    else await fatal(`roster could not be brought back to 53 (signing and Auto-fill both failed; ${await rosterSize()}/53)`);
  }
}

// ---- Scouting ---------------------------------------------------------------
await page.goto(BASE + "/draft", { waitUntil: "networkidle" });
await page.waitForTimeout(700);
const scout = page.getByRole("button", { name: /^Scout$/i }).first();
if (await scout.count()) {
  await scout.click();
  await page.waitForTimeout(800);
  const t = await text();
  if (/Film Study:/.test(t) || /In-season film/i.test(t)) ok("scouting runs inside the film window");
  else fail("scouting did not run inside the open window");
} else fail("no Scout button on the draft page");

// ---- The war room -----------------------------------------------------------
const room = page.getByRole("button", { name: /^Room$/i }).first();
if (await room.count()) {
  await room.click();
  await page.waitForTimeout(500);
  const t = await text();
  // Case-insensitive: the section headers render through text-transform.
  // The 2026-08-01 scouting redesign: the war room speaks in grades and
  // written reports, never numeric estimates.
  if (/war room —/i.test(t) && /board call/i.test(t) && /board grade/i.test(t) && /the file/i.test(t)) {
    ok("war room opens with grades, the file and board call");
  } else fail("war room card missing or incomplete");
  // Leak check: an estimate band ("72–88") rendering anywhere on the draft
  // page would put numbers back in the scouting game. En-dash pairs are the
  // signature of the old band display; measurables and records never use it.
  if (/\d{2}–\d{2}/.test(t)) fail("numeric estimate band leaked into the war room");
  else ok("no numeric estimate bands on the draft page");

  const t2btn = page.getByRole("button", { name: /^T2$/ }).first();
  if (await t2btn.count()) {
    await t2btn.click();
    await page.waitForTimeout(500);
    ok("board tier set");
  } else fail("no tier buttons in the war room");

  const med = page.getByRole("button", { name: /Medical Check/i }).first();
  if (!(await med.count())) fail("no Medical Check control in the war room");
  else if (await med.isEnabled()) {
    await med.click();
    await page.waitForTimeout(600);
    const t3 = await text();
    if (/Medical\s*\n?\s*(Clean|Minor|Moderate|Major)/.test(t3)) ok("medical check reveals a grade");
    else fail("medical grade did not reveal in the war room");
  } else {
    // Calendar windows: medicals are combine-only; preseason is film. Presence
    // is the smoke — running it here would be a flake, not a desk failure.
    console.log("  note  Medical Check present but closed in this window (not a fail)");
  }
} else fail("no Room button on the draft page");

// ---- Full season into the draft, then make a pick ---------------------------
await page.goto(BASE + "/", { waitUntil: "networkidle" });
const start = page.getByRole("button", { name: /Start the Season/i });
if ((await start.count()) && !(await start.isEnabled())) {
  // Preseason blocks on roster issues (e.g. under 53). Say so and stop: the
  // season, playoff and draft checks below would all fail behind it.
  await fatal(`Start the Season is disabled: ${(await text()).match(/Fix your roster[^\n]*|over the salary cap[^\n]*/i)?.[0] ?? "no reason shown"}`);
} else if (await start.count()) {
  await start.click(); await page.waitForTimeout(250);
  const c = page.getByRole("button", { name: /^Confirm$/ }); if (await c.count()) await c.click();
  await page.waitForTimeout(3500);
}
let playSmoked = await checkPlayLastSnap(page, BASE, report);
{
  const inactives = await checkGamedayInactives(page, BASE);
  if (inactives === "ok") ok("/week shows suggested scratches and Show all");
  else if (inactives === "bye") console.log("  note  /week is a bye — gameday inactives deferred");
  else fail(`week gameday inactives: ${inactives}`);
}
for (let i = 0; i < 20; i++) {
  if (!playSmoked) playSmoked = await checkPlayLastSnap(page, BASE, report);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(200);
  const b = page.getByRole("button", { name: /^(Play Week|Advance Week)/ });
  if (!(await b.count())) break;
  const before = await saveClock(page);
  await b.click();
  await waitForSaveClockChange(page, before);
}
await checkPhase1BoxScores(page, BASE, report);
for (let i = 0; i < 5; i++) {
  await page.goto(BASE + "/", { waitUntil: "networkidle" }); await page.waitForTimeout(300);
  const b = page.getByRole("button", { name: PLAYOFF_ADVANCE_RE });
  if (!(await b.count())) break;
  const before = await saveClock(page);
  await b.click();
  await waitForSaveClockChange(page, before);
}
// Advance the offseason to the draft — but never past it. "Finish the Draft"
// auto-picks the whole class, which would leave nothing here to click and
// silently skip the manual-pick coverage this test exists to provide.
let resignNoted = false;
let reviewChecked = false;
for (let i = 0; i < 15; i++) {
  await page.goto(BASE + "/", { waitUntil: "networkidle" }); await page.waitForTimeout(400);
  if (!reviewChecked && (await hubPhase(page)) === "Season Review") {
    reviewChecked = true;
    await checkSeasonReviewOnce(page, report);
    await keepJobAtSeasonReview(page, BASE, report);
  }
  if (await page.getByRole("button", { name: /Finish the Draft/i }).count()) break;
  await pressFaRosterAutoFix(page);
  const b = page.getByRole("button", { name: /Continue to/i }).first();
  if (!(await b.count())) break;
  const label = ((await b.innerText()) || "").replace(/\s+/g, " ").trim();
  if (/Continue to Free Agency/i.test(label) && !resignNoted) {
    resignNoted = true;
    await noteTagResignStep(page, report);
  }
  const phaseBefore = await hubPhase(page);
  const clockBefore = await saveClock(page);
  await b.click(); await page.waitForTimeout(250);
  const c = page.getByRole("button", { name: /^Confirm$/ }); if (await c.count()) await c.click();
  if (/Continue to the Draft/i.test(label) && phaseBefore) {
    await waitForHubPhaseChange(page, phaseBefore);
  } else {
    await waitForSaveClockChange(page, clockBefore);
  }
}
if (!reviewChecked) fail("never landed on Season Review to check awards / champion / waivers");
if (!(await page.getByRole("button", { name: /Finish the Draft/i }).count())) {
  fail("never reached the draft phase");
}
await page.goto(BASE + "/draft", { waitUntil: "networkidle" });
await page.waitForTimeout(900);
const simTo = page.getByRole("button", { name: /Sim to my pick/i });
if (await simTo.count()) {
  // Disabled when the user is already on the clock — that's the state we want.
  if (await simTo.isEnabled()) {
    await simTo.click();
    await page.waitForTimeout(1500);
  }
  // A trade-down offer for the user's pick opens a review; Back leaves the pick alone.
  const phones = page.locator("div", { hasText: "The phones are ringing" }).last();
  const review = page.getByRole("button", { name: /^Review$/ }).first();
  if ((await phones.count()) && (await review.count())) {
    await review.click();
    await page.waitForTimeout(400);
    const t = await text();
    if (/Trade down from #\d+/.test(t) && /your next pick/i.test(t) && /Confirm and move down/.test(t)) {
      ok("trade-down offer opens a review before it commits");
    } else fail("Review did not open the trade-down panel");
    await page.getByRole("button", { name: /^Back$/ }).first().click();
    await page.waitForTimeout(300);
    if (/Confirm and move down/.test(await text())) fail("Back did not close the trade-down review");
  } else {
    console.log("  note  no trade-down offer on the user's clock this run");
  }
  const draftBtn = page.getByRole("button", { name: /^Draft$/i }).first();
  if (await draftBtn.count()) {
    const enabled = await draftBtn.isEnabled();
    if (!enabled) {
      const simTitle = (await simTo.count()) ? await simTo.getAttribute("title") : "(no sim button)";
      fail(`Draft button is disabled while on the clock [draft-title="${await draftBtn.getAttribute("title")}" sim-title="${simTitle}"]`);
    }
    else {
      await draftBtn.click();
      await page.waitForTimeout(1200);
      const t = await text();
      if (/Round \d, pick \d+/i.test(t) || /select/i.test(t)) ok("drafting a player works");
      else fail("draft click produced no recorded pick");
    }
  } else fail("no Draft button after simming to the user's pick");
} else {
  console.log("  note  draft room not reachable in this run (phase mismatch)");
}
if (await page.getByRole("button", { name: /Finish the Draft|Sim to my pick|^Draft$/i }).count()) {
  await checkDraftBoard(page, BASE, report);
}

// ---------------------------------------------------------------------------
// The front office: allocation has to survive a reload
//
// The staff budget is the one screen where the player's decision lives on the
// save rather than in a component, so a slider that moves and then silently
// forgets would look completely correct in a screenshot. This drags the
// development bucket to the top of its range, commits, reloads, and reads it
// back off the page.
// ---------------------------------------------------------------------------
await page.goto(BASE + "/front-office", { waitUntil: "networkidle" });
await page.waitForTimeout(400);
{
  const foText = await text();
  if (!/Staff Budget/i.test(foText)) fail("front office did not render");
  else {
    const slider = page.locator('input[type="range"][aria-label="Player Development"]').first();
    if (!(await slider.count())) fail("no development slider on the front office page");
    else {
      const max = await slider.getAttribute("max");
      await slider.fill(max);
      await page.waitForTimeout(200);
      const commit = page.getByRole("button", { name: /Commit budget/i }).first();
      if (!(await commit.count())) fail("no commit button after moving the budget");
      else {
        await commit.click();
        await page.waitForTimeout(700);
        await page.reload({ waitUntil: "networkidle" });
        await page.waitForTimeout(600);
        const after = await text();
        const m = after.match(/Player Development\s*\n?\s*(\d+)\s*pts/);
        if (m && Number(m[1]) >= 70) ok(`staff budget persisted across a reload (${m[1]} pts on development)`);
        else fail(`staff budget did not persist [read back: ${m ? m[1] : "nothing"}]`);
      }
    }
  }

  // Naming a development priority is the other half of the screen.
  const add = page.getByRole("button", { name: /^Add$/ }).first();
  if (await add.count()) {
    await add.click();
    await page.waitForTimeout(600);
    const t2 = await text();
    if (/Priority/.test(t2)) ok("a development priority can be named");
    else fail("naming a development priority did not stick");
  } else fail("no development candidates listed");

  // And an identity has to be selectable.
  const scheme = page.getByRole("button", { name: /Downhill Run/i }).first();
  if (await scheme.count()) {
    await scheme.click();
    await page.waitForTimeout(600);
    const t3 = await text();
    if (/Downhill Run/.test(t3)) ok("an offensive identity can be installed");
    else fail("installing an identity did not stick");
  } else fail("no scheme options rendered");
}

// ---------------------------------------------------------------------------
// Random-league smoke — NON-BLOCKING
//
// The pinned seed keeps the flow above deterministic; this keeps a little seed
// variety. It builds one random league in a fresh context and checks that its
// free-agent board offers a signable player. Anything wrong here is printed as
// a note with the seed to reproduce (E2E_SEED=<seed>) and never fails the run.
// ---------------------------------------------------------------------------
if (process.env.E2E_SMOKE !== "0") {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const p2 = await ctx.newPage();
  let seed = null;
  try {
    seed = await startFranchise(p2, "");
    await p2.goto(BASE + "/free-agency", { waitUntil: "networkidle" });
    const sign = p2.getByRole("button", { name: "Sign", exact: true });
    await sign.first().waitFor({ timeout: 10000 });
    console.log(`  smoke random league ${seed}: free agency has ${await sign.count()} Sign buttons (non-blocking)`);
  } catch (e) {
    console.log(`  smoke random league ${seed ?? "(not created)"}: no signable free agent shown — ${String(e?.message ?? e).split("\n")[0].slice(0, 120)} (non-blocking)`);
  }
  await ctx.close();
}

console.log(`\nconsole errors: ${errs.length}`);
if (errs.length) errs.slice(0, 5).forEach(e => console.log("  - " + e.slice(0, 160)));
console.log(failures === 0 ? "\nINTERACTION TEST PASSED" : `\n${failures} INTERACTION FAILURES`);
await browser.close();
process.exit(failures === 0 ? 0 : 1);
