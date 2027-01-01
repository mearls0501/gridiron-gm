/**
 * Contract and coach review dialogs, in a real browser.
 *
 * For every dialog: open it, then Cancel and Escape must leave the saved
 * franchise byte-identical, and Confirm must apply exactly what the preview
 * showed. Fixtures are built from the core (same writers the app uses) and
 * imported through the app's own Import control, so each scenario starts
 * from a known franchise.
 *
 *   npm run dev -- -p 3027
 *   node scripts/e2e-proposals.mjs http://127.0.0.1:3027
 *
 * Browser: PW_CHROMIUM if set, else the installed Google Chrome.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const BASE = process.argv[2] ?? "http://127.0.0.1:3000";
const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), "gg-proposals-"));
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// ---------------------------------------------------------------------------
// Fixtures: written by the core, read back the way the app will load them.
// ---------------------------------------------------------------------------
const lib = (p) => JSON.stringify(join(ROOT, "lib", p));
const FIXTURES = `
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { newGame } from ${lib("core/newGame")};
import { Rng } from ${lib("core/rng")};
import { LEAGUE_MINIMUM } from ${lib("core/types")};
import { ensureCoaches } from ${lib("core/coaches")};
import { ensureOwners } from ${lib("core/owner")};
import {
  addVoidYearsPreview, applyFranchiseTag, askingPrice, expireContracts, isOfficeExtensionEligible,
  restructurePreview, tagExtensionPlayers,
} from ${lib("core/offseason/contracts")};
import { faPool, placeUserBid } from ${lib("core/offseason/freeAgency")};
import { openFaBidding, runFreeAgencyOpen } from ${lib("core/offseason")};
import { decodeSave, encodeSave } from ${lib("store/codec")};
import { migrate } from ${lib("store/save")};
import { planContractProposal, planFreeAgentOffer } from ${lib("view/contractProposal")};
import { coachCandidates } from ${lib("view/coachComparison")};
import { nameDisambiguator, overbidWarning } from ${lib("view/bidCheck")};

const dir = process.argv[2];
const meta: Record<string, unknown> = {};
const nameOf = (p: { firstName: string; lastName: string }) => p.firstName + " " + p.lastName;
// What the app holds after Import: encode → JSON → decode → migrate, coaches and owners seeded.
function loaded(st: ReturnType<typeof newGame>) {
  ensureCoaches(st); ensureOwners(st);
  const back = migrate(decodeSave(JSON.parse(JSON.stringify(encodeSave(st)))));
  // Mirror publishedState on import before calculating expected offers.
  back.economyVersion = 2;
  ensureCoaches(back); ensureOwners(back);
  return back;
}
function save(label: string, st: ReturnType<typeof newGame>) {
  st.name = "Proposals " + label;
  writeFileSync(join(dir, label + ".json"), JSON.stringify(encodeSave(st)));
}
function unique(st: ReturnType<typeof newGame>, p: { firstName: string; lastName: string }) {
  return st.players.filter((q) => nameOf(q) === nameOf(p)).length === 1;
}
function own(st: ReturnType<typeof newGame>) {
  return st.players.filter((p) => p.teamId === st.userTeamId && !p.retired && !p.prospect && p.contract)
    .sort((a, b) => a.id - b.id);
}

// Finance desk + staff: preseason of a new league.
{
  const st = loaded(newGame({ seed: 1344531619 }));
  const pick = (ok: (p: any) => boolean) => own(st).find((p) => unique(st, p) && ok(p))!;
  const offer = pick((p) => isOfficeExtensionEligible(st, p) && planContractProposal(st, "offer", p.id).ok);
  const meet = pick((p) => p.id !== offer.id && isOfficeExtensionEligible(st, p) && planContractProposal(st, "meet-asking", p.id).ok);
  const rest = pick((p) => restructurePreview(st, st.userTeamId, p).ok);
  const voids = pick((p) => p.id !== rest.id && addVoidYearsPreview(st, st.userTeamId, p).ok);
  const plans = {
    offer: planContractProposal(st, "offer", offer.id),
    meet: planContractProposal(st, "meet-asking", meet.id),
    restructure: planContractProposal(st, "restructure", rest.id),
    void: planContractProposal(st, "void", voids.id),
  };
  const oc = coachCandidates(st, "oc")[0];
  meta.finance = {
    offer: { id: offer.id, name: nameOf(offer), contract: plans.offer.after },
    meet: { id: meet.id, name: nameOf(meet), contract: plans.meet.after },
    restructure: { id: rest.id, name: nameOf(rest), contract: plans.restructure.after },
    void: { id: voids.id, name: nameOf(voids), contract: plans.void.after },
    oc: { id: oc.id, name: oc.name, incumbent: st.teams[st.userTeamId].coaches!.oc!.id },
    userTeamId: st.userTeamId,
  };
  save("finance", st);
}

// Hub re-sign desk: franchise-tag window with a planted expiring player.
{
  const st = loaded(newGame({ seed: 1344531619 }));
  st.phase = "offseason-tag";
  const p = own(st).filter((x) => unique(st, x)).sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
  p.age = 26; p.ovr = 62;
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const plan = planContractProposal(st, "meet-asking", p.id);
  if (!plan.ok) throw new Error("resign fixture: " + plan.message);
  meta.resign = { id: p.id, name: nameOf(p), contract: plan.after };
  save("resign", st);
}

// Hub franchise-tag desk: tag window with a planted expiring player.
{
  const st = loaded(newGame({ seed: 1344531619 }));
  st.phase = "offseason-tag";
  const p = own(st).filter((x) => unique(st, x)).sort((a, b) => a.ovr - b.ovr || a.id - b.id)[1];
  p.age = 27;
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const plan = planContractProposal(st, "tag", p.id);
  if (!plan.ok) throw new Error("franchise-tag fixture: " + plan.message);
  meta.franchise = {
    id: p.id, name: nameOf(p), contract: plan.after, rngState: plan.state!.rngState,
    tender: plan.tag!.tender, leagueYear: plan.tag!.leagueYear,
  };
  save("franchise", st);
}

// Hub tag-extension desk: a tagged player on the July 15 window.
{
  const st = loaded(newGame({ seed: 1 }));
  const p = own(st).filter((x) => unique(st, x)).sort((a, b) => b.ovr - a.ovr || a.id - b.id)[0];
  p.age = 25;
  p.contract!.yearsRemaining = 1;
  p.contract!.baseSalary = [p.contract!.baseSalary[0] ?? LEAGUE_MINIMUM];
  const rng = new Rng(st.rngState);
  if (!applyFranchiseTag(st, st.userTeamId, p.id, rng).ok) throw new Error("tag fixture");
  st.rngState = rng.state;
  expireContracts(st);
  st.phase = "offseason-final";
  if (!tagExtensionPlayers(st, st.userTeamId).some((x) => x.id === p.id)) throw new Error("tag fixture eligibility");
  const plan = planContractProposal(st, "tag-extension", p.id);
  if (!plan.ok) throw new Error("tag fixture: " + plan.message);
  meta.tag = { id: p.id, name: nameOf(p), contract: plan.after, rngState: plan.state!.rngState };
  save("tag", st);
}

// Free agency: open market with one outstanding bid.
{
  const st = loaded(newGame({ seed: 1344531619 }));
  runFreeAgencyOpen(st);
  st.phase = "offseason-fa";
  openFaBidding(st);
  const pool = faPool(st).filter((p) => !p.retired && !p.prospect && p.teamId === null && unique(st, p))
    .sort((a, b) => askingPrice(st, a) - askingPrice(st, b) || a.id - b.id);
  const [first, second] = pool;
  if (!placeUserBid(st, first.id, 2, askingPrice(st, first)).ok) throw new Error("fa fixture bid");
  const apy = askingPrice(st, second);
  const apyM = Number((apy / 1e6).toFixed(2));
  const plan = planFreeAgentOffer(st, second.id, 3, Math.round(apyM * 1e6));
  if (!plan.ok) throw new Error("fa fixture: " + plan.message);
  meta.fa = { id: second.id, name: nameOf(second), apyM, years: 3, otherId: first.id, userTeamId: st.userTeamId };
  save("fa", st);
}

// Free agency, wrong-row overbid (playtest 3, M3): a league-minimum free
// agent renamed to share a full name with the priciest one, bid at 36× asking.
{
  const st = loaded(newGame({ seed: 1344531619 }));
  runFreeAgencyOpen(st);
  st.phase = "offseason-fa";
  openFaBidding(st);
  const pool = faPool(st).filter((p) => !p.retired && !p.prospect && p.teamId === null);
  const star = pool.filter((p) => unique(st, p)).sort((a, b) => askingPrice(st, b) - askingPrice(st, a) || a.id - b.id)[0];
  const cheap = pool.filter((p) => unique(st, p) && p.id !== star.id && p.pos !== star.pos && askingPrice(st, p) === LEAGUE_MINIMUM)
    .sort((a, b) => a.id - b.id)[0];
  cheap.firstName = star.firstName;
  cheap.lastName = star.lastName;
  const ask = askingPrice(st, cheap);
  const apyM = Number((ask * 36 / 1e6).toFixed(2));
  const plan = planFreeAgentOffer(st, cheap.id, 5, Math.round(apyM * 1e6));
  if (!plan.ok) throw new Error("overbid fixture: " + plan.message);
  const w = overbidWarning(st, cheap, 5, Math.round(apyM * 1e6));
  if (!w) throw new Error("overbid fixture: no warning");
  const tag = nameDisambiguator(st, cheap);
  if (tag === nameDisambiguator(st, star)) throw new Error("overbid fixture: namesakes look alike");
  meta.overbid = {
    id: cheap.id, name: nameOf(cheap), tag, pos: cheap.pos, age: cheap.age, apyM, years: 5,
    confirmLabel: w.confirmLabel, userTeamId: st.userTeamId,
  };
  save("overbid", st);
}

writeFileSync(join(dir, "expected.json"), JSON.stringify(meta, null, 2));
`;
const fixtureFile = join(dir, "fixtures.ts");
writeFileSync(fixtureFile, FIXTURES);
execFileSync(process.execPath, ["--import", "tsx", fixtureFile, dir], { cwd: ROOT, stdio: "inherit" });
const meta = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8"));

// ---------------------------------------------------------------------------
// Browser
// ---------------------------------------------------------------------------
const executablePath = process.env.PW_CHROMIUM ?? (existsSync(CHROME) ? CHROME : undefined);
const browser = await chromium.launch({ executablePath });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
page.setDefaultTimeout(30000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

let passed = 0;
const ok = (m) => { passed++; console.log("  ok    " + m); };

/** The saved franchise row, exactly as IndexedDB holds it. */
async function saved() {
  return page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open("gridiron-gm", 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const get = (store, key) => new Promise((res, rej) => {
      const r = db.transaction(store).objectStore(store).get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const id = await get("meta", "lastSaveId");
    const row = id ? await get("saves", id) : null;
    db.close();
    return row ? JSON.stringify(row) : "";
  });
}
const parsed = async () => JSON.parse(await saved());

/** Wait until the save stops moving (load-time housekeeping writes settle). */
async function settled() {
  let last = await saved();
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(250);
    const now = await saved();
    if (now === last && now) return now;
    last = now;
  }
  throw new Error("save never settled");
}

async function until(fn, what) {
  for (let i = 0; i < 100; i++) {
    const raw = await saved();
    if (raw && fn(JSON.parse(raw))) return JSON.parse(raw);
    await page.waitForTimeout(100);
  }
  throw new Error(`save did not reach: ${what}`);
}

async function load(label) {
  await page.goto(BASE + "/saves", { waitUntil: "networkidle" });
  await page.locator('input[type="file"]').first().setInputFiles(join(dir, label + ".json"));
  await until((s) => s.name === `Proposals ${label}`, `import ${label}`);
}

async function visit(path) {
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
}

const dialog = () => page.getByRole("dialog");
const row = (name) => page.getByRole("row").filter({ hasText: name });

/**
 * Open a dialog with `opener`, check its text, then prove Cancel and Escape
 * are inert to the byte, then reopen and Confirm. Returns the saved franchise
 * after Confirm satisfies `applied`.
 */
async function reviewCycle(what, opener, { expect, confirm, applied, cancel = "Cancel" }) {
  const before = await settled();
  await opener();
  await dialog().waitFor();
  const text = await dialog().innerText();
  // innerText follows CSS text-transform, so headers can come back upper-cased.
  for (const re of expect) assert.match(text, new RegExp(re.source, "i"), `${what}: dialog shows ${re}`);
  assert.doesNotMatch(text, /NaN|undefined/, `${what}: no broken numbers`);
  await dialog().getByRole("button", { name: cancel, exact: true }).click();
  await dialog().waitFor({ state: "hidden" });
  await page.waitForTimeout(400);
  assert.equal(await saved(), before, `${what}: Cancel left the save byte-identical`);

  await opener();
  await dialog().waitFor();
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "hidden" });
  await page.waitForTimeout(400);
  assert.equal(await saved(), before, `${what}: Escape left the save byte-identical`);

  await opener();
  await dialog().waitFor();
  await dialog().getByRole("button", { name: confirm, exact: true }).click();
  await dialog().waitFor({ state: "hidden" });
  const after = await until(applied, `${what} applied`);
  ok(`${what}: Cancel and Escape inert, Confirm applied`);
  return after;
}

const contractOf = (s, id) => s.players.find((p) => p.id === id)?.contract ?? null;

/** PROPOSALS_SHOTS=dir: save the open dialog at 1440 and 390 wide. */
const SHOTS = process.env.PROPOSALS_SHOTS;
async function shoot(name) {
  if (!SHOTS) return;
  await dialog().screenshot({ path: join(SHOTS, `${name}-1440.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await dialog().screenshot({ path: join(SHOTS, `${name}-390.png`) });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForTimeout(300);
}

try {
  // ---- /finances: Offer, Meet asking, Restructure, Add void years ----------
  for (const [key, label, confirm, expect] of [
    ["offer", "Offer", "Confirm offer", [/Review offer/, /Cap room/, /Value left/, /Guaranteed left · .*\(\+/, /guaranteed in added years/, /Dead money if released now · current cap year/, /League year/]],
    ["meet", "Meet asking", "Confirm meet asking", [/Review meet asking/, /asking price/, /Bonus still to charge/]],
    ["restructure", "Restructure", "Confirm restructure", [/Review restructure/, /later years/]],
    ["void", "Convert + void", "Confirm convert salary with void years", [/Review convert salary with void years/, /void acceleration/]],
  ]) {
    const m = meta.finance[key];
    await load("finance");
    await visit("/finances");
    const all = page.getByRole("button", { name: /^Show all \d+$/ });
    if (await all.count()) await all.click();
    const button = () => row(m.name).getByRole("button", { name: label, exact: true }).click();
    const after = await reviewCycle(`/finances ${label} · ${m.name}`, button, {
      expect, confirm,
      applied: (s) => JSON.stringify(contractOf(s, m.id)) !== JSON.stringify(null)
        && JSON.stringify(contractOf(s, m.id)) === JSON.stringify(m.contract),
    });
    assert.deepEqual(contractOf(after, m.id), m.contract, `${label}: saved contract = previewed contract`);
  }

  // ---- Hub re-sign desk ------------------------------------------------------
  await load("resign");
  await visit("/");
  {
    const m = meta.resign;
    const after = await reviewCycle(`hub re-sign Meet asking · ${m.name}`,
      () => row(m.name).getByRole("button", { name: "Meet asking", exact: true }).click(), {
        expect: [/Review meet asking/, /Cap room/],
        confirm: "Confirm meet asking",
        applied: (s) => JSON.stringify(contractOf(s, m.id)) === JSON.stringify(m.contract),
      });
    assert.deepEqual(contractOf(after, m.id), m.contract);
  }

  // ---- Hub franchise-tag desk -----------------------------------------------
  await load("franchise");
  await visit("/");
  {
    const m = meta.franchise;
    const tenderM = `\\$${(m.tender / 1e6).toFixed(m.tender >= 1e7 ? 1 : 2)}M`; // formatMoney
    const after = await reviewCycle(`hub franchise tag · ${m.name}`,
      () => row(m.name).getByRole("button", { name: "Tag", exact: true }).click(), {
        expect: [
          /Review franchise tag/, /costly depth deal/, /one exclusive franchise tag/, /Tags .+ — 1yr at /, /1-year tender/,
          new RegExp(`Cap charge, ${m.leagueYear} league year`), new RegExp(`Cap room, ${m.leagueYear} league year`),
          new RegExp(tenderM), /asking .* a year to re-sign/, /will not walk/, /July 15/,
        ],
        cancel: "Wait on this deal",
        confirm: "Proceed anyway · franchise tag",
        applied: (s) => !!s.franchiseTags?.some((t) => t.playerId === m.id),
      });
    assert.deepEqual(contractOf(after, m.id), m.contract, "franchise tag: saved contract = previewed contract");
    assert.equal(after.rngState, m.rngState, "franchise tag: the RNG draw is the previewed one");
    await page.getByText(/is\s+tagged/).first().waitFor();
    ok("franchise tag: the desk shows him tagged after Confirm");
  }

  // ---- Hub tag-extension desk -----------------------------------------------
  await load("tag");
  await visit("/");
  {
    const m = meta.tag;
    const after = await reviewCycle(`hub tag extension · ${m.name}`,
      () => row(m.name).getByRole("button", { name: "Extend", exact: true }).click(), {
        expect: [/Review tag extension/, /1-year tag tender/],
        confirm: "Confirm tag extension",
        applied: (s) => !!s.tagExtensions?.some((e) => e.playerId === m.id && e.extended),
      });
    assert.deepEqual(contractOf(after, m.id), m.contract, "tag extension: saved contract = previewed contract");
    assert.equal(after.rngState, m.rngState, "tag extension: the RNG draw is the previewed one");
  }

  // ---- /free-agency bid -----------------------------------------------------
  await load("fa");
  await visit("/free-agency");
  {
    const m = meta.fa;
    await page.getByPlaceholder("Search free agents…").fill(m.name);
    const r = row(m.name);
    await r.getByRole("button", { name: "Bid", exact: true }).click();
    const inputs = r.locator('input[type="number"]');
    await inputs.nth(0).fill(String(m.years));
    await inputs.nth(1).fill(String(m.apyM));
    const after = await reviewCycle(`/free-agency bid · ${m.name}`,
      () => r.getByRole("button", { name: "Offer", exact: true }).click(), {
        expect: [/Review bid/, /The player chooses when the wave advances/, /These terms apply if you win/, /Before counters/, /Compare 1–3 years/, /other outstanding bids hold/, /Cap room if every bid holds/, /Age \d+/, /asking \$/],
        confirm: "Confirm bid",
        applied: (s) => !!s.fa?.bids?.some((b) => b.teamId === m.userTeamId && b.playerId === m.id),
      });
    const bid = after.fa.bids.find((b) => b.teamId === m.userTeamId && b.playerId === m.id);
    assert.equal(bid.years, m.years);
    assert.equal(bid.apy, Math.round(m.apyM * 1e6));
    assert.equal(after.players.find((p) => p.id === m.id).teamId, null, "a bid does not sign him");
    assert.ok(after.fa.bids.some((b) => b.playerId === m.otherId), "the other bid stands");
  }

  // ---- /free-agency bid at or near asking: identity, no overbid guard ------
  if (SHOTS) {
    const m = meta.fa;
    await load("fa");
    await visit("/free-agency");
    await page.getByPlaceholder("Search free agents…").fill(m.name);
    const r = row(m.name);
    await r.getByRole("button", { name: "Revise", exact: true }).or(r.getByRole("button", { name: "Bid", exact: true })).click();
    const inputs = r.locator('input[type="number"]');
    await inputs.nth(0).fill(String(m.years));
    await inputs.nth(1).fill(String(m.apyM));
    await r.getByRole("button", { name: "Offer", exact: true }).click();
    await dialog().waitFor();
    assert.equal(await dialog().locator("[data-overbid-warning]").count(), 0, "no overbid warning at asking");
    assert.ok(await dialog().getByRole("button", { name: "Confirm bid", exact: true }).isEnabled());
    await shoot("fa-review-normal");
    await dialog().getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog().waitFor({ state: "hidden" });
  }

  // ---- /free-agency wrong-row overbid: namesakes, warning, explicit yes ----
  await load("overbid");
  await visit("/free-agency");
  {
    const m = meta.overbid;
    await page.getByPlaceholder("Search free agents…").fill(m.name);
    assert.ok((await row(m.name).count()) >= 2, "both namesakes are listed");
    const tags = await page.locator("[data-name-disambiguator]").allInnerTexts();
    assert.ok(tags.includes(m.tag), `the list tells the namesakes apart (${tags.join(" | ")})`);
    const r = row(m.name).filter({ hasText: m.tag });
    assert.equal(await r.count(), 1, "the disambiguator picks one row");
    await r.getByRole("button", { name: "Bid", exact: true }).click();
    const inputs = r.locator('input[type="number"]');
    await inputs.nth(0).fill(String(m.years));
    await inputs.nth(1).fill(String(m.apyM));
    const before = await settled();
    const open = async () => {
      await r.getByRole("button", { name: "Offer", exact: true }).click();
      await dialog().waitFor();
    };
    await open();
    const text = await dialog().innerText();
    for (const re of [/Review bid/, new RegExp(`Age ${m.age}`), /Far above his asking price/, /36× asking/, /He is asking \$795K a year/,
      /The market for a/, /also named/, new RegExp(`This offer is for the ${m.tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)]) {
      assert.match(text, re, `overbid dialog shows ${re}`);
    }
    assert.doesNotMatch(text, /NaN|undefined/);
    const identity = await dialog().locator("[data-review-identity]").innerText();
    assert.match(identity, new RegExp(m.pos), "identity names the position");
    const confirm = dialog().getByRole("button", { name: "Confirm bid", exact: true });
    const yes = dialog().getByRole("checkbox", { name: m.confirmLabel });
    assert.equal(await confirm.isDisabled(), true, "Confirm waits for the explicit yes");
    assert.equal(await yes.isChecked(), false);
    await shoot("fa-review-overbid");
    await dialog().getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog().waitFor({ state: "hidden" });
    await page.waitForTimeout(400);
    assert.equal(await saved(), before, "overbid: Cancel left the save byte-identical");

    await open();
    assert.equal(await dialog().getByRole("checkbox").isChecked(), false, "the yes does not carry over a reopen");
    await yes.check();
    assert.equal(await confirm.isEnabled(), true, "ticking the yes enables Confirm");
    await yes.uncheck();
    assert.equal(await confirm.isDisabled(), true, "unticking disables it again");
    await page.keyboard.press("Escape");
    await dialog().waitFor({ state: "hidden" });
    await page.waitForTimeout(400);
    assert.equal(await saved(), before, "overbid: Escape left the save byte-identical");

    await open();
    await yes.check();
    await confirm.click();
    await dialog().waitFor({ state: "hidden" });
    const after = await until((s) => !!s.fa?.bids?.some((b) => b.teamId === m.userTeamId && b.playerId === m.id), "overbid applied");
    const bid = after.fa.bids.find((b) => b.teamId === m.userTeamId && b.playerId === m.id);
    assert.equal(bid.apy, Math.round(m.apyM * 1e6), "the confirmed overpay is the bid placed");
    ok(`/free-agency overbid · ${m.name}: namesakes told apart, warning shown, Confirm needs the explicit yes`);
  }

  // ---- /staff: compare, then replace in one step; fire; hire into vacancy ----
  await load("finance");
  await visit("/staff");
  {
    const m = meta.finance.oc;
    const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Offensive Coordinator", exact: true }) });
    const before = await settled();
    await card.getByRole("button", { name: "Compare & replace", exact: true }).click();
    const market = page.locator("section").filter({ has: page.getByRole("heading", { name: "Replace the Offensive Coordinator", exact: true }) });
    await market.waitFor();
    const mt = await market.innerText();
    assert.match(mt, /Incumbent/i);
    assert.match(mt, /Scheme fit/i);
    assert.match(mt, /Plays: pass/i);
    await page.waitForTimeout(400);
    assert.equal(await saved(), before, "browsing the market writes nothing");
    const candidate = () => market.getByRole("row").filter({ hasText: m.name }).getByRole("button", { name: "Review", exact: true }).click();
    const after = await reviewCycle(`/staff replace OC with ${m.name}`, candidate, {
      expect: [/Review replacement/, /in one step/, /First season coaching/],
      confirm: "Confirm replacement",
      applied: (s) => s.teams[meta.finance.userTeamId].coaches?.oc?.id === m.id,
    });
    assert.ok(after.coachMarket.some((c) => c.id === m.incumbent), "the old OC is on the market");

    const dc = page.locator("section").filter({ has: page.getByRole("heading", { name: "Defensive Coordinator", exact: true }) });
    await reviewCycle("/staff fire DC", () => dc.getByRole("button", { name: "Fire", exact: true }).click(), {
      expect: [/Review dismissal/, /leaves the chair vacant/],
      confirm: "Confirm dismissal",
      applied: (s) => !s.teams[meta.finance.userTeamId].coaches?.dc,
    });
    await dc.getByRole("button", { name: "Hire", exact: true }).click();
    const hireMarket = page.locator("section").filter({ has: page.getByRole("heading", { name: "Hire the Defensive Coordinator", exact: true }) });
    await hireMarket.waitFor();
    const firstHire = () => hireMarket.getByRole("button", { name: "Hire", exact: true }).first().click();
    await reviewCycle("/staff hire into the vacant DC chair", firstHire, {
      expect: [/Review hire/, /vacant chair/],
      confirm: "Confirm hire",
      applied: (s) => !!s.teams[meta.finance.userTeamId].coaches?.dc,
    });
  }

  assert.deepEqual(errors, [], "no page errors");
  console.log(`\nPROPOSALS E2E PASSED (${passed} checks)`);
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), "gg-proposals-failure.png"), fullPage: true }).catch(() => {});
  console.error(`\nPROPOSALS E2E FAILED after ${passed} checks: ${e?.message ?? e}`);
  console.error(`screenshot: ${join(tmpdir(), "gg-proposals-failure.png")}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
