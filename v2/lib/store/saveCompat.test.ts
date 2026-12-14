/**
 * Save compatibility: every save an older build wrote loads on this build,
 * keeps playing, and survives a Settings export → import.
 *
 * The corpus is real saves, not hand-built ones (`test-fixtures/saves/`):
 *   - generated-2026-12-08: one seed played headlessly at 696dea1 (#267),
 *     de0e1bb (#277), 09866cd (#286), 6c6b18a (#287) and 79bf5ec (#293), saved
 *     at preseason, week 9, playoffs, Season Review, tag window, FA, draft,
 *     cutdown, camp week 1 and season-2 preseason; plus three saves written by
 *     this build (saveVersion 2).
 *   - playtest-09866cd-2026-12-06: the six Settings exports from the Port D
 *     browser playtest (trades, holdouts, a firing and a forced move).
 *   - playtest-5f2bdc7-2026-12-10: a Settings export from playtest 3
 *     (saveVersion 3): the 2026 cutdown, whose ledger names two retirees the
 *     next rollover prunes (m3).
 *   - playtest-5f2bdc7-2026-12-10-2028: the same playtest's 2028 cutdown
 *     (saveVersion 3, tight cap). One camp week of waiver claims used to
 *     stash cuts on a CPU practice squad past 100 men, so MIN wore duplicate
 *     numbers no repair could undo.
 *
 * For each save, through the app's own code (`loadGame` / `saveGame` /
 * `importSave` over an in-memory IndexedDB):
 *   1. the versioned migration reads the right `saveVersion` and fills what
 *      it owns;
 *   2. it loads, and a save → reload is byte-stable;
 *   3. Settings export → import gives back the same franchise, and importing
 *      the original old file gives the same franchise as loading it;
 *   4. it advances through its next phase transition (a few weeks in season);
 *   5. invariants hold before and after: no NaN/Infinity anywhere in the
 *      state, finite cap numbers, rosters within the phase limit (short or
 *      over-cap clubs are reported, not failed);
 *   6. every player the decision ledger could name at load it can still name
 *      after advancing, including across the rollover's pruning (m3).
 *
 * Run: npx tsx lib/store/saveCompat.test.ts [quick]
 * `quick` (npm test and the fast gate) runs one save per source; the full gate
 * runs the whole corpus.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { advance } from "../core/season/engine";
import { advanceOffseason } from "../core/offseason";
import { acceptGmChair, isPendingForcedMove } from "../core/owner";
import { capHit, practiceSquadCount, rosterCount, teamCap } from "../core/select";
import { GameState, LOG_PHASE_OFFSEASON_BUILD, PRACTICE_SQUAD_LIMIT, ROSTER_LIMIT, rosterLimit } from "../core/types";
import { ensureJerseyNumbers, maybeRetireNumbersForHallOfFame } from "../core/jersey";
import { ensureScouting } from "../core/scouting";
import { runOffseasonContinue } from "./offseasonContinue";
import { exportSaveText, importSave, listSaves, loadGame, saveGame } from "./save";
import { migrateSave, saveVersionOf, SAVE_VERSION, SAVE_VERSION_KEY, UNVERSIONED_SAVE } from "./migrations";
import { decodeSave, encodeSave } from "./codec";
import { createFakeIndexedDb } from "./fakeIndexedDb";
import { RETIRED_TEAM_NAMES, rebrandText } from "../core/names";
import { describeLedgerEntry } from "../view/ledger";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, "../../test-fixtures/saves");
const QUICK = process.argv.includes("quick");

// ---------------------------------------------------------------------------
// In-memory IndexedDB (fakeIndexedDb.ts, shared with the other store tests)
// ---------------------------------------------------------------------------

const fakeDb = createFakeIndexedDb();
const stores = fakeDb.stores;
const originalDb = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
fakeDb.install();

// ---------------------------------------------------------------------------
// Corpus
// ---------------------------------------------------------------------------

interface ManifestEntry { source: string; pr: string; label: string; bytes: number; sha256: string }
interface Fixture { archive: string; source: string; pr: string; label: string; text: string }

function* readArchive(file: string, manifest: ManifestEntry[]): Generator<Fixture> {
  const buf = zlib.brotliDecompressSync(fs.readFileSync(path.join(FIXTURES, file)), {
    params: { [zlib.constants.BROTLI_DECODER_PARAM_LARGE_WINDOW]: 1 },
  });
  let start = 0;
  let i = 0;
  while (start < buf.length) {
    let end = buf.indexOf(10, start);
    if (end < 0) end = buf.length;
    const line = buf.subarray(start, end).toString("utf8");
    start = end + 1;
    const head = line.slice(0, line.indexOf(',"save":'));
    const meta = JSON.parse(`${head}}`) as { source: string; pr: string; label: string };
    const text = line.slice(head.length + ',"save":'.length, -1);
    const want = manifest[i++];
    assert.ok(want, `${file}: more saves than the manifest lists`);
    assert.deepEqual([meta.source, meta.label], [want.source, want.label], `${file}: manifest order`);
    assert.equal(crypto.createHash("sha256").update(text).digest("hex"), want.sha256, `${file} ${want.label}: sha256`);
    yield { archive: file, ...meta, text };
  }
  assert.equal(i, manifest.length, `${file}: archive is missing saves the manifest lists`);
}

/** Quick tier (npm test, fast gate): one save per source, each a different phase, plus the 2028 jersey regression. */
const QUICK_SET = new Set([
  "696dea1/s1-tag", "de0e1bb/s1-regular-wk9", "09866cd/s1-cutdown", "6c6b18a/s1-playoffs",
  "79bf5ec/s2-preseason", "saveVersion-2/s1-preseason",
  "playtest-09866cd/save-s2-fired-forced-move-playtest-cleveland-2027",
  "playtest-5f2bdc7/save-2026-cutdown-ps-stash",
  "playtest-5f2bdc7/save-2028-cutdown-tight-cap",
]);

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

/** First NaN / Infinity anywhere in the state, or null. */
function nonFinite(v: unknown, at = "$", seen = new Set<object>()): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? null : `${at} = ${v}`;
  if (!v || typeof v !== "object" || seen.has(v)) return null;
  seen.add(v);
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const bad = nonFinite(v[i], `${at}[${i}]`, seen);
      if (bad) return bad;
    }
    return null;
  }
  for (const [k, x] of Object.entries(v)) {
    const bad = nonFinite(x, `${at}.${k}`, seen);
    if (bad) return bad;
  }
  return null;
}

/** Hard invariants fail; soft ones are returned as notes. */
function invariants(s: GameState, when: string): string[] {
  const notes: string[] = [];
  const bad = nonFinite(s);
  assert.equal(bad, null, `${when}: non-finite number ${bad}`);
  assert.ok(Number.isInteger(s.season) && Number.isInteger(s.week), `${when}: season/week`);
  assert.equal(typeof s.settings?.pauseOnStartingQb, "boolean", `${when}: settings.pauseOnStartingQb`);
  assert.equal(typeof s.settings?.pauseOnStarterHoldout, "boolean", `${when}: settings.pauseOnStarterHoldout`);
  assert.equal(SAVE_VERSION_KEY in s, false, `${when}: saveVersion must not reach the live state`);
  const limit = rosterLimit(s.phase);
  for (const t of s.teams) {
    const cap = teamCap(s, t.id);
    for (const [k, v] of Object.entries(cap)) assert.ok(Number.isFinite(v), `${when}: team ${t.id} cap.${k} = ${v}`);
    const n = rosterCount(s, t.id);
    assert.ok(n <= limit, `${when}: team ${t.abbr} has ${n} active, limit ${limit} in ${s.phase}`);
    assert.ok(practiceSquadCount(s, t.id) <= PRACTICE_SQUAD_LIMIT, `${when}: team ${t.abbr} practice squad`);
    if ((s.phase === "regular" || s.phase === "playoffs") && n < ROSTER_LIMIT) {
      notes.push(`${t.abbr} ${n}/53`);
    }
    if (cap.space < 0) notes.push(`${t.abbr} over cap ${(cap.space / 1e6).toFixed(1)}M`);
  }
  for (const p of s.players) {
    if (p.contract) assert.ok(Number.isFinite(capHit(p.contract)), `${when}: player ${p.id} cap hit`);
  }
  return notes;
}

let renamedSaves = 0;

/**
 * No club carries a retired nickname and no news line names one or an old
 * league term. Internal conference/division keys are not text and are skipped.
 */
function assertNoRetiredNames(s: GameState, when: string): void {
  for (const t of s.teams) {
    const old = RETIRED_TEAM_NAMES.find((r) => r.city === t.city && r.from === t.name);
    assert.equal(old, undefined, `${when}: ${t.city} ${t.name} kept a retired name`);
  }
  for (const e of [...s.log, ...(s.sealedLive?.log ?? [])]) {
    assert.equal(rebrandText(e.text), e.text, `${when}: news still reads "${e.text}"`);
  }
  if (when === "load") renamedSaves++;
}

/** Comparable text of a save: the encoded document minus storage identity. */
function body(s: GameState): string {
  const doc = JSON.parse(exportSaveText(s)) as Record<string, unknown>;
  delete doc.id;
  delete doc.updatedAt;
  return JSON.stringify(doc);
}

/**
 * The live state with the catch-ups `migrate` applies on load and the live
 * game applies lazily: a contract signed in play has no `voidYears` (= 0), and
 * the scouting calendar syncs to the phase whenever it is read.
 */
function asReaderSees(s: GameState): GameState {
  const copy = decodeSave(JSON.parse(exportSaveText(s)));
  for (const p of copy.players) if (p.contract && p.contract.voidYears === undefined) p.contract.voidYears = 0;
  ensureScouting(copy);
  return copy;
}

/** Equal bodies, or a failure naming the first differing path. */
function sameBody(a: GameState, b: GameState, what: string): void {
  const x = body(a);
  const y = body(b);
  if (x === y) return;
  assert.fail(`${what}: differs at ${firstDiff(JSON.parse(x), JSON.parse(y), "$")}`);
}

function firstDiff(x: unknown, y: unknown, at: string): string {
  if (JSON.stringify(x) === JSON.stringify(y)) return "";
  if (x && y && typeof x === "object" && typeof y === "object") {
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const k of keys) {
      const d = firstDiff((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${at}.${k}`);
      if (d) return d;
    }
  }
  return `${at}: ${JSON.stringify(x)?.slice(0, 80)} vs ${JSON.stringify(y)?.slice(0, 80)}`;
}

/**
 * The app's next step, as the store's Advance / Hub Continue takes it,
 * including the jersey pass the store runs after every step (`game.ts`).
 */
function step(s: GameState): void {
  if (s.phase === "offseason-fa" || s.phase === "offseason-draft") runOffseasonContinue(s);
  else if (s.phase.startsWith("offseason")) advanceOffseason(s);
  else advance(s);
  ensureJerseyNumbers(s);
  maybeRetireNumbersForHallOfFame(s);
  for (const t of s.teams) {
    const nums = s.players.filter((p) => p.teamId === t.id && typeof p.number === "number").map((p) => p.number);
    assert.equal(new Set(nums).size, nums.length, `${s.season} ${s.phase}: ${t.abbr} has no duplicate jersey numbers`);
  }
}

/** Through the next phase transition; in season, three weeks. */
function play(s: GameState): string {
  if (isPendingForcedMove(s)) {
    const r = acceptGmChair(s, s.forcedMove!.openChairs[0]);
    assert.ok(r.ok, `take an open chair: ${r.reason}`);
  }
  const from = `${s.season} ${s.phase} w${s.week}`;
  if (s.phase === "regular") {
    for (let i = 0; i < 3 && s.phase === "regular"; i++) step(s);
  } else {
    const phase = s.phase;
    for (let i = 0; i < 8 && s.phase === phase; i++) step(s);
    assert.notEqual(s.phase, phase, `${from}: did not leave ${phase}`);
    // A new league year must also kick off.
    if (s.phase === "preseason") step(s);
  }
  return `${from} -> ${s.season} ${s.phase} w${s.week}`;
}

// ---------------------------------------------------------------------------
// Migrations, on synthetic documents (shapes the corpus does not contain)
// ---------------------------------------------------------------------------

function migrationUnitChecks(): void {
  // Unversioned = 1; junk = 1; a newer build's number is kept and nothing runs.
  assert.equal(saveVersionOf({}), UNVERSIONED_SAVE);
  assert.equal(saveVersionOf({ saveVersion: "2" }), UNVERSIONED_SAVE);
  const future = { saveVersion: SAVE_VERSION + 5, settings: {} as Record<string, unknown> };
  assert.equal(migrateSave(future), SAVE_VERSION + 5);
  assert.equal(future.saveVersion, SAVE_VERSION + 5);
  assert.deepEqual(future.settings, {}, "a newer save is not rewritten by an older build");

  // 1 → 2.
  const v1: Record<string, unknown> = {
    settings: { firingEnabled: true, pauseOn: { tradeOffer: true } },
    developmentHistory: "corrupt", availabilityHistory: [], ledger: { bad: 1 }, developmentReview: 3,
    players: [{ id: 1, irSeason: null, contract: { weeksBefore: null, yearsRemaining: 1 } }],
    teams: [{ id: 0, salaryPaidOut: null, rolloverDeadPending: 5 }],
  };
  assert.equal(migrateSave(v1), 1);
  assert.equal(v1.saveVersion, SAVE_VERSION);
  assert.deepEqual(v1.settings, { firingEnabled: true, pauseOnStartingQb: true, pauseOnStarterHoldout: false });
  assert.equal("developmentHistory" in v1, false);
  assert.deepEqual(v1.availabilityHistory, []);
  assert.equal("ledger" in v1, false);
  assert.equal("developmentReview" in v1, false);
  assert.deepEqual(v1.players, [{ id: 1, contract: { yearsRemaining: 1 } }]);
  assert.deepEqual(v1.teams, [{ id: 0, rolloverDeadPending: 5 }]);
  // Idempotent: running it again (a rolled-back build stamped it 1) changes nothing.
  const again = structuredClone(v1);
  again.saveVersion = 1;
  migrateSave(again);
  assert.deepEqual(again, v1);

  // A user who opted in keeps the opt-in.
  const optedIn: Record<string, unknown> = { settings: { pauseOnStarterHoldout: true, pauseOnStartingQb: false } };
  migrateSave(optedIn);
  assert.deepEqual(optedIn.settings, { pauseOnStarterHoldout: true, pauseOnStartingQb: false });
  console.log("ok    migrateSave unit cases (unversioned, junk, newer build, 1→2, idempotent, opt-in kept)");

  // 2 → 3: retired marks on clubs and news; internal keys and the user's own name kept.
  const v2: Record<string, unknown> = {
    saveVersion: 2,
    name: "Hartford Whalers dynasty",
    teams: [
      { id: 0, city: "Hartford", name: "Whalers", conference: "AFC", division: "AFC East" },
      { id: 1, city: "Minneapolis", name: "North Stars", conference: "NFC", division: "NFC North" },
      { id: 2, city: "Boston", name: "Minutemen", conference: "AFC", division: "AFC East" },
    ],
    playoffs: { seeds: [{ teamId: 0, seed: 1, conference: "AFC" }] },
    log: [
      { season: 2026, week: 19, kind: "result", text: "Wild Card: Whalers beat North Stars 24-17" },
      { season: 2026, week: 22, kind: "result", text: "Super Bowl: Los Angeles Stars beat the AFC's Las Vegas Aces" },
      { season: 2026, week: 3, kind: "result", text: "Week 3: You beat Charlotte Cardinals 20-10" },
    ],
    sealedLive: { log: [{ season: 2026, week: 5, kind: "result", text: "Week 5: You lost to Memphis Kings 3-6" }] },
  };
  assert.equal(migrateSave(v2), 2);
  assert.equal(v2.saveVersion, SAVE_VERSION);
  assert.deepEqual((v2.teams as { name: string }[]).map((t) => t.name), ["Charter Oaks", "Voyageurs", "Minutemen"]);
  assert.deepEqual((v2.teams as { division: string }[]).map((t) => t.division), ["AFC East", "NFC North", "AFC East"],
    "division keys are internal and stay");
  assert.deepEqual(v2.playoffs, { seeds: [{ teamId: 0, seed: 1, conference: "AFC" }] }, "seed conference keys stay");
  assert.equal(v2.name, "Hartford Whalers dynasty", "the franchise name the user typed is kept");
  assert.deepEqual((v2.log as { text: string }[]).map((e) => e.text), [
    "Wild Card: Charter Oaks beat Voyageurs 24-17",
    "Championship: Los Angeles Moguls beat the Frontier's Las Vegas Neon",
    "Week 3: You beat Charlotte Crowns 20-10",
  ]);
  assert.equal((v2.sealedLive as { log: { text: string }[] }).log[0].text, "Week 5: You lost to Memphis Bluffs 3-6");
  const v2again = structuredClone(v2);
  v2again.saveVersion = 2;
  migrateSave(v2again);
  assert.deepEqual(v2again, v2, "2→3 is idempotent");
  console.log("ok    migrateSave 2→3 renames retired clubs and news text, keeps internal keys and the user's name");

  // 3 → 4: ledger name snapshots. Nothing to fill; a bad shape is dropped.
  const v3: Record<string, unknown> = {
    saveVersion: 3,
    ledger: [
      { s: 2026, w: 2, ph: 1, k: "cut", p: [215] },
      { s: 2026, w: 2, ph: 1, k: "cut", p: [216], gone: [[216, "Quinn Delacroix", "QB"]] },
      { s: 2026, w: 2, ph: 1, k: "cut", p: [217], gone: "junk" },
      { s: 2026, w: 2, ph: 1, k: "cut", p: [218, 219], gone: [[218, "Ok Name", "CB"], [219, 5, "S"], ["x", "y", "z"]] },
    ],
  };
  assert.equal(migrateSave(v3), 3);
  assert.equal(v3.saveVersion, SAVE_VERSION);
  assert.deepEqual(v3.ledger, [
    { s: 2026, w: 2, ph: 1, k: "cut", p: [215] },
    { s: 2026, w: 2, ph: 1, k: "cut", p: [216], gone: [[216, "Quinn Delacroix", "QB"]] },
    { s: 2026, w: 2, ph: 1, k: "cut", p: [217] },
    { s: 2026, w: 2, ph: 1, k: "cut", p: [218, 219], gone: [[218, "Ok Name", "CB"]] },
  ]);
  const v3again = structuredClone(v3);
  v3again.saveVersion = 3;
  migrateSave(v3again);
  assert.deepEqual(v3again, v3, "3→4 is idempotent");
  console.log("ok    migrateSave 3→4 keeps well-formed ledger name snapshots and drops junk");

  // 4 → 5: signing APY. Playtest 3 (m8): a 22% QB deal with four void years
  // read 28.3% of the cap in its final real season ($51.9M base plus five
  // ninths of a $113.3M bonus over one year). The backfill spreads the void
  // remainder over the real term; a plain deal keeps the value left.
  const voided = { years: 5, yearsRemaining: 1, baseSalary: [51_900_000], signingBonus: 113_300_000,
    bonusProrationYears: 9, signedSeason: 2029, guaranteedYears: 0, voidYears: 4 };
  const plain = { years: 5, yearsRemaining: 3, baseSalary: [8_000_000, 9_000_000, 10_000_000],
    signingBonus: 10_000_000, bonusProrationYears: 5, signedSeason: 2026, guaranteedYears: 1 };
  const kept = { ...plain, apy: 12_345_678 };
  const v4: Record<string, unknown> = {
    saveVersion: 4,
    players: [{ id: 1, contract: voided }, { id: 2, contract: plain }, { id: 3, contract: kept },
      { id: 4, contract: null }, { id: 5, contract: { ...plain, apy: null } }],
  };
  assert.equal(migrateSave(v4), 4);
  assert.equal(v4.saveVersion, SAVE_VERSION);
  const apys = (v4.players as { contract: { apy?: number } | null }[]).map((p) => p.contract?.apy);
  // Base 51.9 + one ninth of the bonus (12.6) this year, + 4/9 (50.4) over five years.
  assert.equal(apys[0], Math.round(51_900_000 + 113_300_000 / 9 + (113_300_000 * 4 / 9) / 5));
  assert.ok(apys[0]! < 75_000_000, `the void remainder is not charged to one season (${apys[0]})`);
  assert.equal(apys[1], Math.round((8_000_000 + 9_000_000 + 10_000_000 + 6_000_000) / 3), "a plain deal keeps the value left");
  assert.equal(apys[2], 12_345_678, "a finite APY is kept");
  assert.equal(apys[3], undefined);
  assert.equal(apys[4], apys[1], "a null APY is refilled");
  const v4again = structuredClone(v4);
  v4again.saveVersion = 4;
  migrateSave(v4again);
  assert.deepEqual(v4again, v4, "4→5 is idempotent");
  console.log("ok    migrateSave 4→5 fills the signing APY, spreads a void remainder, keeps a set APY");

  // 5 → 6: offseason news rows get their step. 2027 is over: its review
  // (through the last retirement) is 3, the rest of its offseason is the
  // tag-to-cutdown marker. 2028 is at Season Review: every row after its
  // championship is the review. Results, in-season rows and stamped rows stay.
  const row = (season: number, week: number, kind: string, text: string, ph?: number) =>
    ph === undefined ? { season, week, kind, text } : { season, week, kind, text, ph };
  const v5: Record<string, unknown> = {
    saveVersion: 5, season: 2028, phase: "offseason-recap",
    log: [
      row(2027, 5, "injury", "in season"),
      row(2027, 22, "result", "Championship: A beat B 20-17"),
      row(2027, 22, "milestone", "A win the championship!"),
      row(2027, 0, "milestone", "Old Man (QB, 70 OVR) retires at 38."),
      row(2027, 22, "transaction", "C placed the franchise tag on D"),
      row(2027, 22, "draft", "Round 1, pick 1: E select F, QB"),
      row(2027, 22, "transaction", "already stamped", 7),
      row(2028, 0, "system", "2028 preseason begins."),
      row(2028, 22, "result", "Championship: G beat H 27-24"),
      row(2028, 22, "milestone", "G win the championship!"),
    ],
  };
  assert.equal(migrateSave(v5), 5);
  assert.equal(v5.saveVersion, SAVE_VERSION);
  assert.deepEqual((v5.log as { ph?: number }[]).map((e) => e.ph),
    [undefined, undefined, 3, 3, LOG_PHASE_OFFSEASON_BUILD, LOG_PHASE_OFFSEASON_BUILD, 7, undefined, undefined, 3]);
  const v5again = structuredClone(v5);
  v5again.saveVersion = 5;
  migrateSave(v5again);
  assert.deepEqual(v5again, v5, "5→6 is idempotent");
  // In season: the current season's rows are left alone.
  const inSeason: Record<string, unknown> = {
    saveVersion: 5, season: 2028, phase: "playoffs",
    log: [row(2028, 19, "result", "Wild Card: A beat B"), row(2028, 19, "injury", "X hurt")],
  };
  migrateSave(inSeason);
  assert.equal("ph" in (inSeason.log as object[])[1], false, "a playoff row is not offseason");
  console.log("ok    migrateSave 5→6 dates offseason news: review rows, then tag window to cutdown");
}

/** Ledger ids each row can name: on file, or kept on the row (`gone`). */
function nameableLedgerIds(s: GameState): Set<number> {
  const onFile = new Set(s.players.map((p) => p.id));
  const out = new Set<number>();
  for (const e of s.ledger ?? []) {
    const kept = new Set((e.gone ?? []).map((g) => g[0]));
    for (const id of [...(e.p ?? []), ...(e.q ?? [])]) if (onFile.has(id) || kept.has(id)) out.add(id);
  }
  return out;
}

/** Ledger names kept across a rollover's pruning (m3), corpus-wide. */
let keptLedgerNames = 0;

// ---------------------------------------------------------------------------
// Corpus run
// ---------------------------------------------------------------------------

/** Pre-D7 saves (no holdout stop) the 1→2 migration filled. */
let filledHoldoutStop = 0;
/** Contracts the 4→5 migration gave a signing APY (every corpus save predates it). */
let filledApy = 0;
/** Offseason news rows the 5→6 migration dated (tag window to cutdown). */
let datedNews = 0;

async function runFixture(f: Fixture): Promise<string> {
  const doc = JSON.parse(f.text) as Record<string, unknown>;
  const wantVersion = f.source === "saveVersion-2" ? 2 : f.source === "playtest-5f2bdc7" ? 3 : UNVERSIONED_SAVE;
  assert.equal(saveVersionOf(doc), wantVersion, "saveVersion read from the file");
  const settings = (doc.settings ?? {}) as Record<string, unknown>;
  const hadHoldoutStop = typeof settings.pauseOnStarterHoldout === "boolean" ? settings.pauseOnStarterHoldout : null;
  const hadQbStop = typeof settings.pauseOnStartingQb === "boolean" ? settings.pauseOnStartingQb : null;

  // 1. Load as the store does after a page refresh: the document is in IndexedDB.
  stores.get("saves")!.clear();
  stores.get("saves")!.set(String(doc.id), doc);
  const loaded = await loadGame(String(doc.id));
  assert.ok(loaded, "loadGame found the save");
  const s = loaded!;
  assert.equal(s.settings?.pauseOnStarterHoldout, hadHoldoutStop ?? false, "D7 holdout stop: kept, or off");
  assert.equal(s.settings?.pauseOnStartingQb, hadQbStop ?? true, "QB stop: kept, or on");
  assert.equal("pauseOn" in (s.settings ?? {}), false, "dead pauseOn flags dropped");
  if (hadHoldoutStop === null) filledHoldoutStop++;
  const notes = invariants(s, "load");
  assertNoRetiredNames(s, "load");
  for (const p of s.players) {
    if (!p.contract) continue;
    assert.ok(Number.isFinite(p.contract.apy), `load: player ${p.id} contract has a signing APY`);
    filledApy++;
  }
  for (const e of s.log) if (e.ph === LOG_PHASE_OFFSEASON_BUILD) datedNews++;

  // 2. Store.load writes straight back; a reload must read the same franchise.
  await saveGame(s);
  const stored = stores.get("saves")!.get(s.id) as Record<string, unknown>;
  assert.equal(stored[SAVE_VERSION_KEY], SAVE_VERSION, "a save written by this build carries saveVersion");
  const reloaded = await loadGame(s.id);
  sameBody(reloaded!, s, "save → reload");
  // Codec round trip on the live object, without the store.
  assert.ok(JSON.stringify(encodeSave(decodeSave(JSON.parse(JSON.stringify(encodeSave(s)))))) ===
    JSON.stringify(encodeSave(s)), "encode → decode → encode is stable");

  // 3. Settings backup: export this build's file and import it; import the old file too.
  const exported = await importSave(new File([exportSaveText(s)], "backup.json", { type: "application/json" }));
  assert.notEqual(exported.id, s.id, "an import is a new save");
  sameBody(exported, s, "export → import");
  const imported = await importSave(new File([f.text], "old.json", { type: "application/json" }));
  sameBody(imported, s, "import of the old file vs load of the old save");
  assert.ok((await listSaves()).length >= 3, "the Saves page lists every copy");

  // 4. Keep playing, then save and reload once more. A refresh may only apply
  // the two lazy catch-ups every reader already applies; anything else it
  // changed would be a franchise that differs after a page reload.
  const nameable = nameableLedgerIds(s);
  const onFileAtLoad = new Set(s.players.map((p) => p.id));
  const moved = play(s);
  notes.push(...invariants(s, "after advance"));
  // 6. Every ledger name readable at load is still readable (m3).
  const stillOnFile = new Set(s.players.map((p) => p.id));
  const nowNameable = nameableLedgerIds(s);
  for (const id of nameable) {
    assert.ok(nowNameable.has(id), `ledger lost the name of player ${id} while advancing`);
    if (onFileAtLoad.has(id) && !stillOnFile.has(id)) keptLedgerNames++;
  }
  for (const e of s.ledger ?? []) {
    const ids = [...(e.p ?? []), ...(e.q ?? [])];
    if (ids.every((id) => nameable.has(id) || stillOnFile.has(id))) {
      assert.doesNotMatch(describeLedgerEntry(s, e), /no longer on file/, `ledger row ${e.k} ${e.s}`);
    }
  }
  assertNoRetiredNames(s, "after advance");
  await saveGame(s);
  const back = (await loadGame(s.id))!;
  sameBody(back, asReaderSees(s), "advanced save → reload");
  await saveGame(back);
  sameBody((await loadGame(s.id))!, back, "reload is a fixed point");
  stores.get("saves")!.clear();
  return `${moved}${notes.length ? `  [${notes.length} notes: ${notes.slice(0, 3).join(", ")}${notes.length > 3 ? ", …" : ""}]` : ""}`;
}

async function main(): Promise<void> {
  migrationUnitChecks();
  const manifest = JSON.parse(fs.readFileSync(path.join(FIXTURES, "manifest.json"), "utf8")) as Record<string, ManifestEntry[]>;
  const archives = Object.keys(manifest).sort();
  assert.ok(archives.length >= 2, "corpus archives present");
  let ran = 0;
  const failed: string[] = [];
  const sources = new Set<string>();
  for (const archive of archives) {
    for (const f of readArchive(archive, manifest[archive])) {
      const key = `${f.source}/${f.label}`;
      if (QUICK && !QUICK_SET.has(key)) continue;
      sources.add(f.source);
      try {
        const line = await runFixture(f);
        console.log(`ok    ${key} (${f.pr}) ${line}`);
      } catch (e) {
        failed.push(key);
        console.log(`FAIL  ${key} (${f.pr}) ${(e as Error).message}`);
      }
      ran++;
    }
  }
  if (QUICK) assert.equal(ran, QUICK_SET.size, "quick set: every listed save is in the corpus");
  assert.ok(sources.size >= 6, "corpus spans every source commit");
  assert.ok(filledHoldoutStop > 0, "the corpus exercises migration 1→2 on pre-D7 saves");
  console.log(`ok    migration 1→2 filled the D7 holdout stop on ${filledHoldoutStop} pre-D7 saves`);
  assert.ok(renamedSaves > 0, "the corpus exercises migration 2→3");
  console.log(`ok    migration 2→3: ${renamedSaves} loads carry no retired club name or league term`);
  assert.ok(sources.has("playtest-5f2bdc7"), "the corpus exercises migration 3→4 on saveVersion 3 saves");
  assert.ok(keptLedgerNames > 0, "the corpus prunes a player the ledger names and keeps his name");
  console.log(`ok    ledger names: ${keptLedgerNames} pruned players still named after advancing (m3)`);
  assert.ok(filledApy > 0, "the corpus exercises migration 4→5");
  console.log(`ok    migration 4→5: ${filledApy} contracts carry a signing APY after load`);
  assert.ok(datedNews > 0, "the corpus exercises migration 5→6");
  console.log(`ok    migration 5→6: ${datedNews} older offseason news rows dated to the coming league year`);
  if (failed.length) throw new Error(`${failed.length}/${ran} saves failed: ${failed.join(", ")}`);
  console.log(`ok    save compatibility — ${ran} saves from ${sources.size} sources load, export/import, and advance`);
}

void main().finally(() => {
  if (originalDb) Object.defineProperty(globalThis, "indexedDB", originalDb);
  else Reflect.deleteProperty(globalThis, "indexedDB");
}).catch((error) => { console.error(error); process.exitCode = 1; });
