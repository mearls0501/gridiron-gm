/**
 * End-to-end smoke test against the running dev/prod server.
 *
 * Creates a franchise, plays a full season into the offseason, and visits every
 * route at several points in the calendar — asserting that no page throws, logs
 * a console error, or renders Next's error boundary. This is the check that
 * separates "it compiles" from "a person can play it".
 *
 * Wave 3.2 also smokes the Wave 1/2 desks: /staff, /history, /play last-snap
 * + PBP, /finances Offer/Restructure, a soft holdout→finances path, and
 * post-FA draft pick count in the mid-260s.
 *
 * Phase 1 PBP §7.1 (P4): /play opening kickoff stays row 1 across a snap
 * and coach-finish; user /game/[id] Drive Chart + text PBP; CPU Drive
 * Chart; a CPU snap log only on the latest played week (P5, E3).
 *
 *   node scripts/e2e.mjs [baseUrl]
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
  checkUnsignedFaNumber,
  clearCapBlock,
  tryFaOutbidToast,
  hubPhase,
  keepJobAtSeasonReview,
  noteTagResignStep,
  PLAYOFF_ADVANCE_RE,
  pressFaRosterAutoFix,
  saveClock,
  waitForHubPhaseChange,
  waitForSaveClockChange,
  waitForSaveSettled,
} from "./e2e-desks.mjs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3000";
// PW_BROWSER=webkit|firefox runs the same suite in Safari's or Firefox's engine.
const browserType = { chromium, firefox, webkit }[process.env.PW_BROWSER || "chromium"];
if (!browserType) throw new Error(`PW_BROWSER must be chromium, firefox or webkit (got ${process.env.PW_BROWSER})`);

const ROUTES = [
  "/", "/roster", "/week", "/depth-chart", "/schedule", "/standings", "/stats",
  "/records", "/history", "/playoffs", "/free-agency", "/draft", "/finances",
  "/staff", "/play", "/league", "/saves",
];

let failures = 0;
const problems = [];

function fail(msg) {
  failures++;
  problems.push(msg);
  console.log(`  FAIL  ${msg}`);
}

/**
 * Playtest 3 m7: a second tab on the same franchise is read-only (#305's
 * tab lock). Its phase action is the take-over prompt, not a live Play
 * Week, and every action the read-only guard would refuse is disabled on
 * the pages that carry them. Take over flips the roles both ways.
 */
const READ_ONLY_ROUTES = ["/", "/roster", "/week", "/depth-chart", "/free-agency", "/front-office", "/settings", "/draft", "/trades", "/staff"];
const WRITE_NAMES = /^(Play Week|Start the Season|Sim ▾|Auto-fix|Auto-fill|Release|Rename|Confirm|Apply)/i;

async function checkReadOnlySecondTab(ctx, first, base, fail) {
  const second = await ctx.newPage();
  const errors = [];
  second.on("pageerror", (e) => errors.push(e.message));
  try {
    await second.goto(base + "/", { waitUntil: "networkidle" });
    await second.waitForSelector("[data-read-only]", { timeout: 8000 }).catch(() => null);
    const hub = await second.evaluate(() => ({
      banner: document.querySelector("[data-read-only]")?.textContent ?? "",
      prompt: !!document.querySelector("[data-read-only-action]"),
      livePrimary: [...document.querySelectorAll("[data-phase-action] button")]
        .filter((b) => !b.disabled && !/Take over here/i.test(b.textContent || "")).map((b) => b.textContent.trim()),
    }));
    if (!/open in another tab\. Take over here\?/i.test(hub.banner)) fail(`second tab: no take-over banner (${hub.banner.slice(0, 80)})`);
    else if (!hub.prompt) fail("second tab: the phase action is not the take-over prompt");
    else if (hub.livePrimary.length) fail(`second tab: live phase action ${hub.livePrimary.join(", ")}`);
    else console.log("  ok    second tab: read-only banner and take-over prompt instead of the phase action");

    let locked = 0;
    for (const r of READ_ONLY_ROUTES) {
      await second.goto(base + r, { waitUntil: "networkidle" });
      await second.waitForTimeout(250);
      const read = await second.evaluate((src) => {
        const names = new RegExp(src, "i");
        const main = document.querySelector("main");
        const all = [...(main?.querySelectorAll("button") ?? [])];
        return {
          locked: all.filter((b) => b.hasAttribute("data-read-only-locked")).length,
          liveLocked: all.filter((b) => b.hasAttribute("data-read-only-locked") && !b.disabled).length,
          liveWrites: all.filter((b) => !b.disabled && names.test((b.textContent || "").trim())).map((b) => b.textContent.trim()),
          // The store's refusal toast: a write ran in this tab and was turned away.
          error: /Use “Take over here” to play in this tab/.test(document.body.innerText) ? "refusal toast shown" : "",
        };
      }, WRITE_NAMES.source);
      locked += read.locked;
      if (read.liveLocked) fail(`second tab ${r}: ${read.liveLocked} action button(s) still enabled`);
      if (read.liveWrites.length) fail(`second tab ${r}: enabled write button(s) ${read.liveWrites.join(", ")}`);
      if (read.error) fail(`second tab ${r}: refused a write on its own (${read.error.slice(0, 80)})`);
    }
    if (locked === 0) fail("second tab: no action button was marked read-only");
    else console.log(`  ok    second tab: ${locked} action buttons disabled across ${READ_ONLY_ROUTES.length} pages`);

    // Take over here: the second tab plays, the first goes read-only.
    await second.goto(base + "/", { waitUntil: "networkidle" });
    await second.locator("[data-read-only] button").click();
    await second.waitForSelector("[data-read-only]", { state: "detached", timeout: 8000 }).catch(() => null);
    await first.waitForSelector("[data-read-only]", { timeout: 8000 }).catch(() => null);
    const swapped = {
      secondFree: !(await second.locator("[data-read-only]").count()) && !(await second.locator("[data-read-only-action]").count()),
      firstLocked: !!(await first.locator("[data-read-only-action]").count()),
    };
    if (!swapped.secondFree) fail("second tab: still read-only after Take over here");
    else if (!swapped.firstLocked) fail("first tab: phase action still live after the second tab took over");
    else console.log("  ok    Take over here moves the franchise; the old tab shows the prompt");

    // Hand it back so the run continues in the first tab.
    await second.close();
    await first.locator("[data-read-only] button").click();
    await first.waitForSelector("[data-read-only]", { state: "detached", timeout: 8000 }).catch(() => null);
    if (await first.locator("[data-read-only]").count()) fail("first tab: could not take the franchise back");
    if (errors.length) fail(`second tab: page error ${errors[0].slice(0, 120)}`);
  } finally {
    if (!second.isClosed()) await second.close();
  }
}

async function main() {
  const browser = await browserType.launch({
    executablePath: browserType === chromium ? process.env.PW_CHROMIUM || undefined : undefined,
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const consoleErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") {
      const t = m.text();
      // Next dev overlay noise and favicon 404s are not app failures.
      if (/favicon|Download the React DevTools/i.test(t)) return;
      consoleErrors.push(t);
    }
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));

  // Network idle does not mean IndexedDB and the save lock are ready.
  // A timeout is a failure even if the shell finishes during diagnostics.
  const waitForFranchise = async (label, roster = false) => {
    try {
      await page.waitForFunction((needRoster) => {
        const text = document.body.innerText.trim();
        if (!text || text === "Loading…") return false;
        return !needRoster || !!document.querySelector('tbody tr a[href*="/player/"]');
      }, roster, { timeout: 15000 });
    } catch (error) {
      const text = await page.locator("body").innerText().catch(() => "");
      fail(`${label}: franchise did not become ready at ${page.url()} — ${JSON.stringify(text.slice(0, 180))} (${error.message})`);
    }
  };

  const checkPage = async (label, before = consoleErrors.length) => {
    // Next renders a specific error boundary on a client exception.
    const body = await page.evaluate(() => document.body.innerText);
    if (/Application error|Unhandled Runtime Error|client-side exception/i.test(body)) {
      fail(`${label}: error boundary rendered`);
    }
    if (body.trim().length < 20) {
      fail(`${label}: page rendered essentially empty`);
    }
    const newErrors = consoleErrors.slice(before);
    if (newErrors.length) fail(`${label}: console error — ${newErrors[0].slice(0, 180)}`);
  };

  const visitAll = async (phaseLabel) => {
    for (const r of ROUTES) {
      const before = consoleErrors.length;
      await page.goto(BASE + r, { waitUntil: "networkidle" });
      await waitForFranchise(`${phaseLabel} ${r}`, r === "/roster");
      await checkPage(`${phaseLabel} ${r}`, before);
    }
  };

  console.log(`\n=== E2E against ${BASE} ===\n`);

  // ---- Create a franchise ---------------------------------------------------
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(400);

  const startBtn = page.getByRole("button", { name: /Start Franchise/i });
  if (!(await startBtn.count())) {
    fail("new game screen did not render a Start Franchise button");
  } else {
    await startBtn.click();
    await page.waitForTimeout(2500); // league generation
  }

  const hasHub = await page.getByRole("button", { name: /Start the Season/i }).count();
  if (!hasHub) fail("hub did not appear after creating a franchise");
  else console.log("  ok    franchise created, hub rendered");

  await checkReadOnlySecondTab(ctx, page, BASE, fail);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(300);

  // Sit leftover: /saves New Franchise looked wired (router.push("/new")) but
  // Shell kept the loaded-franchise chrome, so the picker sat below the fold.
  await page.goto(BASE + "/saves", { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  const newFran = page.getByRole("link", { name: /^New Franchise$/ });
  const newFranBtn = page.getByRole("button", { name: /^New Franchise$/ });
  const newFranCtl = (await newFran.count()) ? newFran : newFranBtn;
  if (!(await newFranCtl.count())) fail("/saves has no New Franchise control");
  else {
    await newFranCtl.click();
    await page.waitForTimeout(500);
    const landed = await page.evaluate(() => {
      const start = [...document.querySelectorAll("button")].find((b) =>
        /Start Franchise/i.test(b.textContent || "")
      );
      const r = start?.getBoundingClientRect();
      return {
        path: location.pathname,
        hasPicker: /Pick the team/i.test(document.body.innerText),
        hasStart: !!start,
        startInView: !!(r && r.top < window.innerHeight && r.bottom > 0),
        keepSave: /Continue|My Franchise/i.test(document.body.innerText),
        stillInChrome: /Saved Franchises|Cap Space/i.test(document.body.innerText),
      };
    });
    if (landed.path !== "/new") fail(`/saves New Franchise stayed on ${landed.path}`);
    else if (!landed.hasPicker || !landed.hasStart) fail("/saves New Franchise did not show the new-franchise UI");
    else if (!landed.startInView) fail("/saves New Franchise reached /new but Start Franchise is below the fold");
    else if (!landed.keepSave) fail("/saves New Franchise dropped the existing save");
    else if (landed.stillInChrome) fail("/saves New Franchise kept the loaded-franchise chrome on /new");
    else console.log("  ok    /saves New Franchise reaches /new with the loaded save kept");
  }
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(400);

  // Check each disclosure while open, including keyboard dismissal.
  const NAV_LABELS = [
    "Hub", "This Week", "Roster", "Depth Chart", "Schedule", "Standings",
    "Stats", "Records", "History", "Playoffs", "Free Agency", "Trades", "Draft",
    "Finances", "Front Office", "Staff", "League",
  ];
  for (const width of [1024, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(120);
    const nav = page.locator('nav[data-nav="bar"]');
    const found = new Set();
    for (const button of await nav.getByRole("button").all()) {
      await button.click();
      for (const link of await nav.getByRole("link").all()) {
        const box = await link.boundingBox();
        const label = (await link.textContent()).trim();
        if (!box || box.x < 0 || box.x + box.width > width + 1 || box.width < 8) {
          fail(`nav @${width}: clipped ${label}`);
        }
        found.add(label);
      }
      await page.keyboard.press("Escape");
      if (await button.getAttribute("aria-expanded") !== "false") fail("nav stayed open after Escape");
    }
    const missing = NAV_LABELS.filter(label => !found.has(label));
    if (missing.length) fail(`nav @${width}: missing ${missing.join(", ")}`);
    else console.log(`  ok    all nav destinations reachable at ${width}px`);
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(200);
  const phone = await page.evaluate(() => {
    const menu = [...document.querySelectorAll("header button")].find((b) =>
      /^Menu$/i.test((b.textContent || "").trim())
    );
    const record = document.querySelector("[data-record]");
    const bar = document.querySelector('header nav[data-nav="bar"]');
    const menuBox = menu?.getBoundingClientRect();
    return {
      menuVisible: !!(menuBox && menuBox.width > 8 && getComputedStyle(menu).display !== "none"),
      barHidden: !bar || getComputedStyle(bar).display === "none",
      recordText: (record?.textContent || "").trim(),
      recordOneLine: !!record && record.getClientRects().length === 1,
      recordNowrap: !!record && getComputedStyle(record).whiteSpace === "nowrap",
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  if (!phone.menuVisible) fail("phone nav @390: Menu button is not visible");
  else if (!phone.barHidden) fail("phone nav @390: the desktop bar is still showing");
  else if (!phone.recordOneLine || !phone.recordNowrap || !phone.recordText) {
    fail(`phone nav @390: record is not one line (${phone.recordText})`);
  } else if (phone.scrollWidth > phone.clientWidth) {
    // Desktop WebKit keeps 10px for a scrollbar, so the page can be narrower
    // than 390. What matters is that it does not scroll sideways.
    fail(`hub @390 scrolls horizontally (scrollWidth ${phone.scrollWidth} > clientWidth ${phone.clientWidth})`);
  }
  else console.log(`  ok    phone nav collapsed at 390px, record "${phone.recordText}" on one line`);
  await page.getByRole("button", { name: /^Menu$/ }).click();
  await page.waitForTimeout(150);
  const opened = await page.evaluate((labels) => {
    const menu = document.querySelector("#phone-nav");
    if (!menu || getComputedStyle(menu).display === "none") return ["menu did not open"];
    const found = [...menu.querySelectorAll("a")].map((a) => a.textContent.trim());
    const missing = labels.filter((l) => !found.includes(l)).map((l) => `missing ${l}`);
    const { scrollWidth, clientWidth } = document.documentElement;
    const wide = scrollWidth > clientWidth ? [`scrolls horizontally (scrollWidth ${scrollWidth} > clientWidth ${clientWidth})`] : [];
    return [...missing, ...wide];
  }, NAV_LABELS);
  if (opened.length) fail(`phone menu @390: ${opened.join(", ")}`);
  else console.log("  ok    phone menu lists every nav label at 390px");
  await page.goto(BASE + "/stats", { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  const statsWidth = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  if (statsWidth.scroll > statsWidth.client) {
    fail(`/stats @390 scrolls horizontally (scrollWidth ${statsWidth.scroll} > clientWidth ${statsWidth.client})`);
  } else console.log("  ok    /stats does not scroll horizontally at 390px");
  await page.setViewportSize({ width: 1440, height: 900 });

  const report = {
    fail,
    ok: (m) => console.log(`  ok    ${m}`),
  };

  await checkLeadingBid(page, BASE, report);
  await checkUnsignedFaNumber(page, BASE, report);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(300);

  await visitAll("[preseason]");

  await checkStaffDesk(page, BASE, report);
  await checkHistoryDesk(page, BASE, report);
  await checkFinancesDesk(page, BASE, report, { click: true });
  await checkHoldoutPath(page, BASE, report);

  // ---- Start the season -----------------------------------------------------
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  const startSeason = page.getByRole("button", { name: /Start the Season/i });
  if (await startSeason.count()) {
    await startSeason.click();
    await page.waitForTimeout(250);
    const confirm = page.getByRole("button", { name: /^Confirm$/ });
    if (await confirm.count()) await confirm.click();
    await page.waitForTimeout(3000); // schedule generation
  }
  await checkPage("[start season] /");
  const kickoffYear = async () => {
    const text = await page.locator("body").innerText();
    const match = text.match(/\b(20\d\d)\s*·\s*Regular Season\s*·\s*Week 1\b/i);
    return match && await hubPhase(page) === "Regular Season" ? Number(match[1]) : null;
  };
  const openingYear = await kickoffYear();
  if (!openingYear) fail("first regular-season Week 1 was not on the hub");
  else console.log("  ok    season started", openingYear);

  let weeks = 0;
  let playSmoked = await checkPlayLastSnap(page, BASE, report);
  if (playSmoked === "committed") weeks = 1;

  const checkInactives = async () => {
    const result = await checkGamedayInactives(page, BASE);
    if (result === "ok") console.log("  ok    /week shows suggested scratches and Show all");
    else if (result === "bye") console.log("  note  /week is a bye — gameday inactives deferred (not a fail)");
    else fail(`week gameday inactives: ${result}`);
    return result;
  };
  let inactives = await checkInactives();

  // Sit leftover: Hub Sim ▾ stayed open after click-away and Esc.
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  const simMenuBtn = page.getByRole("button", { name: /^Sim/ }).filter({ hasNotText: /Round|Week/ });
  if (!(await simMenuBtn.count())) fail("hub has no Sim menu after season start");
  else {
    await simMenuBtn.click();
    await page.waitForTimeout(150);
    const opened = await page.getByText("Through the Playoffs").count();
    if (!opened) fail("Sim menu did not open");
    else {
      await page.locator("h1").first().click();
      await page.waitForTimeout(150);
      if (await page.getByText("Through the Playoffs").count()) {
        fail("Sim menu stayed open after click-away");
      }
      await simMenuBtn.click();
      await page.waitForTimeout(150);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
      if (await page.getByText("Through the Playoffs").count()) {
        fail("Sim menu stayed open after Escape");
      } else {
        console.log("  ok    Hub Sim menu dismisses on click-away and Esc");
      }
    }
  }

  // ---- Play the regular season ---------------------------------------------
  for (let i = 0; i < 25; i++) {
    if (!playSmoked) {
      const again = await checkPlayLastSnap(page, BASE, report);
      if (again === "committed") weeks += 1;
      playSmoked = again;
    }
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.waitForTimeout(200);
    const btn = page.getByRole("button", { name: /^(Play Week|Advance Week)/ });
    if (!(await btn.count())) break;
    if (inactives !== "ok" && /Play Week/i.test((await btn.innerText()) || "")) {
      inactives = await checkInactives();
      if (inactives === "ok") console.log("  ok    /week shows suggested scratches and Show all");
      else if (inactives !== "bye") fail(`week gameday inactives: ${inactives}`);
      await page.goto(BASE + "/", { waitUntil: "networkidle" });
      await page.waitForTimeout(200);
    }
    const advanceBtn = page.getByRole("button", { name: /^(Play Week|Advance Week)/ });
    if (!(await advanceBtn.count())) break;
    await advanceBtn.click();
    await page.waitForTimeout(900);
    await checkPage(`[week ${i + 1}] /`);
    weeks++;
  }
  console.log(`  ok    played ${weeks} weeks`);
  if (weeks < 18) fail(`only advanced ${weeks} weeks — expected 18`);

  await visitAll("[midseason]");

  // ---- Playoffs -------------------------------------------------------------
  let rounds = 0;
  for (let i = 0; i < 6; i++) {
    // visitAll() above left the browser on another route; the advance control
    // only exists on the hub.
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    const btn = page.getByRole("button", { name: PLAYOFF_ADVANCE_RE });
    if (!(await btn.count())) break;
    const clockBefore = await saveClock(page);
    await btn.click();
    await waitForSaveClockChange(page, clockBefore);
    await checkPage(`[playoff round ${i + 1}] /`);
    rounds++;
  }
  console.log(`  ok    played ${rounds} playoff rounds`);
  if (rounds < 4) fail(`only ${rounds} playoff rounds — expected 4`);

  await page.goto(BASE + "/playoffs", { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await checkPage("[postseason] /playoffs");

  // ---- Box scores: user text PBP, CPU drive chart (§7.1) -------------------
  await checkPhase1BoxScores(page, BASE, report, (label) => checkPage(`[box score] ${label}`));

  // ---- A player page --------------------------------------------------------
  await page.goto(BASE + "/roster", { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  const rosterTxt = await page.evaluate(() => document.body.innerText);
  if (!/Injured Reserve/.test(rosterTxt) || !/Practice Squad/.test(rosterTxt)) {
    fail("roster missing IR / practice-squad sections");
  } else {
    console.log("  ok    roster shows IR and practice squad");
  }
  const playerLink = page.locator('a[href^="/player/"]').first();
  if (await playerLink.count()) {
    await playerLink.click();
    await page.waitForTimeout(700);
    await checkPage("[player] /player/[id]");
    console.log("  ok    player page renders");
  } else {
    fail("no player links found on the roster");
  }

  // ---- Offseason ------------------------------------------------------------
  let steps = 0;
  let draftBoardChecked = false;
  let resignNoted = false;
  let reviewChecked = false;
  let outbidTried = false;
  // Each advance label once: a repeat means the step was lost on the reload.
  const advanceLabels = new Set();
  for (let i = 0; i < 15; i++) {
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    if (!reviewChecked && (await hubPhase(page)) === "Season Review") {
      reviewChecked = true;
      await checkSeasonReviewOnce(page, report);
      await keepJobAtSeasonReview(page, BASE, report);
    }
    if (!outbidTried && (await hubPhase(page)) === "Free Agency") {
      outbidTried = true;
      await tryFaOutbidToast(page, BASE, report);
      await page.goto(BASE + "/", { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
    }
    // A preseason card or a pending option dialog is not a rollover.
    if (await hubPhase(page) === "Regular Season" && steps > 0) break;
    if (!draftBoardChecked && await page.getByRole("button", { name: /Finish the Draft/i }).count()) {
      await checkDraftBoard(page, BASE, report);
      draftBoardChecked = true;
      await page.goto(BASE + "/", { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
    }
    await pressFaRosterAutoFix(page);
    await clearCapBlock(page, BASE, report);
    const btn = page
      .getByRole("button", { name: /Continue to|Finish the Draft|Play Preseason Week|Start the Season|Roster Cutdown|Continue$/i })
      .first();
    if (!(await btn.count())) break;
    if (!(await btn.isEnabled())) {
      fail(`offseason advance stayed disabled at step ${i + 1}`);
      break;
    }
    const label = ((await btn.innerText()) || "").replace(/\s+/g, " ").trim();
    if (/Continue to Free Agency/i.test(label) && !resignNoted) {
      resignNoted = true;
      await noteTagResignStep(page, report);
    }
    if (/Play Preseason Week/i.test(label)) {
      if (advanceLabels.has(label)) {
        fail(`"${label}" came back after a reload: the week was not saved`);
        break;
      }
      advanceLabels.add(label);
    }
    const phaseBefore = await hubPhase(page);
    const yielded = /Finish the Draft|Continue to the Draft/i.test(label);
    await btn.click();
    await page.waitForTimeout(250);
    const options = page.getByRole("dialog", { name: /^(Before the first preseason game|One-time contract review|Unresolved fifth-year options)$/ });
    if (await options.count()) {
      await options.getByRole("button", { name: /^(Continue to game review|Continue to cutdown|Continue to next step)$/ }).click();
      await options.waitFor({ state: "hidden" });
      report.ok("acknowledged the fifth-year option deadline");
    }
    // An illegal 53 opens the cutdown plan instead of the confirm (N1).
    const cutdownApply = page.getByRole("button", { name: /^Apply and start the season$/ });
    if (await cutdownApply.count()) {
      const plan = await page.locator("[data-cutdown-review]").innerText();
      if (!/Nothing below has happened/.test(plan)) fail("cutdown review does not say the moves are pending");
      else if (!/When the season starts: [-−]?\$[\d.]+[MK]?/.test(plan)) fail("cutdown review does not show the season-start cap room");
      else report.ok("Start the Season shows the cutdown plan and the season-start room before any move");
      await cutdownApply.click();
    } else if (await page.locator("[data-cutdown-blocked]").count()) {
      // Playtest 3 M1: a plan that cannot start the season says so and
      // offers to stay in camp. Take that, restructure, and try again.
      report.ok("Start the Season flags a season-start cap block before Apply");
      const stay = page.getByRole("button", { name: /^Apply the plan, stay in camp$/ });
      if (await stay.count()) await stay.click();
      else await page.locator("[data-cutdown-review]").getByRole("button", { name: /^Cancel$/ }).click();
      await page.waitForTimeout(400);
      if (/^(Preseason|Regular Season)$/.test(await hubPhase(page))) fail("a blocked cutdown plan left camp");
      await page.goto(BASE + "/finances", { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
      const rest = page.getByRole("button", { name: /^Restructure$/ });
      for (let r = 0; r < (await rest.count()); r++) {
        if (!(await rest.nth(r).isEnabled())) continue;
        await rest.nth(r).click();
        const ok = page.getByRole("dialog").getByRole("button", { name: "Confirm restructure", exact: true });
        await ok.waitFor({ timeout: 5000 });
        if (await ok.isEnabled()) { await ok.click(); break; }
        await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
      }
      await waitForSaveSettled(page);
      continue;
    }
    const preseasonWeek = /Play Preseason Week (\d)/i.exec(label)?.[1];
    const confirm = page.getByRole("button", { name: preseasonWeek ? /^(Confirm|Use emergency players)$/ : /^Confirm$/ });
    if (preseasonWeek) await confirm.waitFor({state:"visible"});
    if (await confirm.count()) {
      if (await confirm.innerText() === "Use emergency players") report.ok("reviewed emergency specialists before preseason");
      await confirm.click();
    }
    if (yielded && phaseBefore) {
      await waitForHubPhaseChange(page, phaseBefore);
    } else if (preseasonWeek) {
      // The user's result for that week appears on the hub's Preseason card.
      const row = new RegExp(`Week ${preseasonWeek} · (vs|at) [A-Z]{2,4} · \\d+-\\d+`);
      try {
        await page.waitForFunction((src) => new RegExp(src).test(document.body.innerText), row.source, { timeout: 60000 });
        report.ok(`preseason week ${preseasonWeek} played and shown on the hub`);
      } catch {
        fail(`preseason week ${preseasonWeek}: no result on the hub`);
      }
    } else {
      await page.waitForTimeout(2500);
    }
    // visitAll() reloads the page: let the step's write commit first.
    try {
      await waitForSaveSettled(page);
    } catch (e) {
      fail(`offseason step ${i + 1}: ${e.message}`);
    }
    await checkPage(`[offseason step ${i + 1}] /`);
    steps++;
    await visitAll(`[offseason ${i + 1}]`);
    // The hub's phase label, not page text: camp now shows a Preseason card.
    if (await hubPhase(page) === "Regular Season" && i >= 2) break;
  }
  console.log(`  ok    completed ${steps} offseason steps`);
  if (steps < 4) fail(`only ${steps} offseason steps — expected 4`);

  // ---- Season 2 started? ----------------------------------------------------
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await waitForFranchise("next season after reload");
  const nextYear = await kickoffYear();
  if (!openingYear || nextYear !== openingYear + 1) {
    fail(`expected next regular-season Week 1 after ${openingYear}, saw ${await hubPhase(page)} in ${nextYear}`);
  } else console.log(`  ok    reloaded ${nextYear} Regular Season Week 1`);
  if (!reviewChecked) fail("never landed on Season Review to check awards / champion / waivers");

  const pickNews = await page.evaluate(() => {
    const t = document.body.innerText;
    const stored = t.match(/\b20\d{2} (?:R\d|#\d+)/);
    const labeled = t.match(/\b20\d{2} Draft (?:R\d|#\d+)/);
    return { stored: stored?.[0] ?? null, labeled: labeled?.[0] ?? null };
  });
  if (pickNews.stored) fail(`news still shows the stored pick year (${pickNews.stored})`);
  else if (pickNews.labeled) console.log(`  ok    news uses the draft-year label (${pickNews.labeled})`);
  else {
    await page.goto(BASE + "/league", { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    const leagueNews = await page.evaluate(() => {
      const t = document.body.innerText;
      const stored = t.match(/\b20\d{2} (?:R\d|#\d+)/);
      const labeled = t.match(/\b20\d{2} Draft (?:R\d|#\d+)/);
      return { stored: stored?.[0] ?? null, labeled: labeled?.[0] ?? null };
    });
    if (leagueNews.stored) fail(`league news still shows the stored pick year (${leagueNews.stored})`);
    else if (leagueNews.labeled) console.log(`  ok    league news uses the draft-year label (${leagueNews.labeled})`);
    else console.log("  note  no pick line in the news to check the draft-year label");
  }

  await checkHistoryDesk(page, BASE, report, { expectArchive: true });

  // ---- Prior-season standings from history --------------------------------
  await page.goto(BASE + "/league", { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await checkPage("[history] /league");
  const leagueText = await page.evaluate(() => document.body.innerText);
  if (!/\bROY\b/.test(leagueText)) fail("league history has no ROY column");
  const seasonLink = page.locator('a[href^="/standings?season="]').first();
  if (!(await seasonLink.count())) {
    fail("league history has no standings link for a prior season");
  } else {
    await seasonLink.click();
    await page.waitForTimeout(500);
    await checkPage("[history] /standings?season=");
    const standingsText = await page.evaluate(() => document.body.innerText);
    if (!/final/i.test(standingsText)) fail("archived standings did not label a prior season as final");
    else console.log("  ok    prior-season standings open from history");
  }

  // ---- Reload persistence ---------------------------------------------------
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const afterReload = await page.evaluate(() => document.body.innerText);
  if (/Start Franchise/i.test(afterReload)) fail("franchise did not persist across a reload");
  else console.log("  ok    save persisted across reload");

  // Retired (and pending) GMs used to bounce off /new back to the desk.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const retirePage = await ctx.newPage();
    retirePage.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
    await retirePage.goto(BASE + "/", { waitUntil: "networkidle" });
    await retirePage.waitForTimeout(400);
    await retirePage.getByRole("button", { name: /Start Franchise/i }).click();
    await retirePage.waitForTimeout(3000);
    await retirePage.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("gridiron-gm", 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const id = await new Promise((resolve, reject) => {
        const tx = db.transaction("meta", "readonly");
        const req = tx.objectStore("meta").get("lastSaveId");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const save = await new Promise((resolve, reject) => {
        const tx = db.transaction("saves", "readonly");
        const req = tx.objectStore("saves").get(id);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      save.forcedMove = { fromTeamId: save.userTeamId, season: save.season, openChairs: [] };
      await new Promise((resolve, reject) => {
        const tx = db.transaction("saves", "readwrite");
        tx.objectStore("saves").put(save);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await retirePage.goto(BASE + "/forced-move", { waitUntil: "networkidle" });
    await retirePage.waitForTimeout(600);
    const retireBtn = retirePage.getByRole("button", { name: /^Retire$/ });
    if (!(await retireBtn.count())) fail("retire flow never reached the Retire button");
    else {
      await retireBtn.click();
      await retirePage.waitForTimeout(400);
      const saves = retirePage.getByRole("button", { name: /^Saves$/ });
      if (await saves.count()) await saves.click();
      else await retirePage.goto(BASE + "/saves", { waitUntil: "networkidle" });
      await retirePage.waitForTimeout(400);
      const newFran = retirePage.getByRole("link", { name: /^New Franchise$/ });
      const newFranBtn = retirePage.getByRole("button", { name: /^New Franchise$/ });
      const ctl = (await newFran.count()) ? newFran : newFranBtn;
      if (!(await ctl.count())) fail("retire flow has no New Franchise control");
      else {
        await ctl.click();
        await retirePage.waitForTimeout(500);
        const landed = await retirePage.evaluate(() => ({
          path: location.pathname,
          text: document.body.innerText,
        }));
        if (landed.path !== "/new") fail(`retire → /new stayed on ${landed.path}`);
        else if (!/Start Franchise/i.test(landed.text) || !/Pick the team/i.test(landed.text)) {
          fail("retire → /new did not render NewGameScreen");
        } else if (/You've been fired|forced move/i.test(landed.text)) {
          fail("retire → /new still showed the forced-move desk");
        } else console.log("  ok    retire → /new renders NewGameScreen");
      }
    }
    await ctx.close();
  }

  await browser.close();

  console.log(`\n${failures === 0 ? "E2E PASSED" : `${failures} E2E FAILURES`}`);
  if (problems.length) {
    console.log("\nProblems:");
    for (const p of problems.slice(0, 25)) console.log("  - " + p);
  }
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("E2E harness crashed:", e);
  process.exit(1);
});
