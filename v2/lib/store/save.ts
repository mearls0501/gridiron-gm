import { ensureCoaches } from "../core/coaches";
import { ensureJerseyNumbers, maybeRetireNumbersForHallOfFame } from "../core/jersey";
import { ensureOwners } from "../core/owner";
import { runPsychology } from "../core/psychology";
import { GameSettings, GameState, STATE_VERSION, defaultSettings } from "../core/types";
import { blankRecordBook } from "../core/season/records";
import { SCHEMES, evenBudget } from "../core/staff";
import { ensureScouting } from "../core/scouting";
import { ensureScoutStaff } from "../core/scoutStaff";
import { catchUpFutureClasses } from "../core/futureClass";
import { pruneStaleTradeInbox } from "../core/trades";
import { decodeSave, encodeSave, EncodedSave } from "./codec";
import { ensureCurrentRoundGames } from "../core/season/playoffs";
import { rebuildRegularSeasonStats } from "../core/season/stats";
import { buildBugReport, bugReportFileName, recentErrors } from "../view/bugReport";

/**
 * Save persistence.
 *
 * IndexedDB, not localStorage: a mid-season save is ~6.7MB with box scores,
 * comfortably past localStorage's 5MB ceiling. Hitting that limit would throw
 * QuotaExceededError on save and silently lose the franchise.
 *
 * Everything written here goes through `codec.ts`, which drops the zero fields
 * out of stat rows on the way out and puts them back on the way in. A
 * 20-season franchise is 12 MB on disk instead of 34 MB. Nothing above this
 * module ever sees an encoded save: `loadGame` and `importSave` migrate.
 * `decodeSave` runs the versioned steps in `migrations.ts` (the document's
 * `saveVersion`); `migrate` below runs the structural backfills every load.
 * `listSaves` decodes each row for the Saves page; the live franchise is
 * merged in by the page and is already migrated.
 */

const DB_NAME = "gridiron-gm";
const DB_VERSION = 1;
const STORE = "saves";
const META = "meta";

/** IndexedDB is missing entirely (blocked site data, some private modes). */
class StorageUnavailableError extends Error {
  override name = "StorageUnavailableError";
}

/** DOMException names IndexedDB raises when the browser itself refuses to store. */
const STORAGE_REFUSALS = new Set([
  "UnknownError", "InvalidStateError", "SecurityError", "NotFoundError",
  "AbortError", "VersionError", "TransactionInactiveError",
]);

/**
 * What the player reads when a write fails. Browser text ("The quota has been
 * exceeded.", "The operation failed for reasons unrelated to the database
 * itself") does not say the progress is gone or what to do about it.
 */
export function saveFailureMessage(err: unknown, when: "save" | "create"): string {
  const name = err instanceof Error ? err.name : "";
  const quota = name === "QuotaExceededError";
  if (quota || err instanceof StorageUnavailableError || STORAGE_REFUSALS.has(name)) {
    if (when === "create") {
      return quota
        ? "Browser storage is full, so the franchise could not be created. Free up space and try again."
        : "This browser is blocking game storage (private browsing or site-data settings can do this), so the franchise could not be created.";
    }
    return quota
      ? "Browser storage is full, so your latest progress was not saved. Export a backup from Settings before you close this tab."
      : "This browser would not save your progress (private browsing or site-data settings can block it). Export a backup from Settings before you close this tab.";
  }
  if (err instanceof Error) return err.message;
  return when === "create" ? "Could not create the franchise." : "Could not save. Your progress may be lost.";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new StorageUnavailableError("IndexedDB is not available in this browser."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open the save database."));
  });
}

/**
 * One connection per page, reopened if the browser closes it. Opening a
 * connection for every write added a round trip before the write could even
 * start, and that is time a reload can land in. Keyed on the factory so a
 * test that swaps `indexedDB` out gets a fresh connection.
 */
let cached: { factory: IDBFactory | undefined; db: Promise<IDBDatabase> } | null = null;

function connection(): Promise<IDBDatabase> {
  const factory = typeof indexedDB === "undefined" ? undefined : indexedDB;
  if (cached && cached.factory === factory) return cached.db;
  const entry = {
    factory,
    db: openDb().then(
      (db) => {
        const drop = () => {
          if (cached === entry) cached = null;
        };
        // A newer build upgrading the database, or the browser clearing site
        // data: let go so the other side is not blocked, reopen next time.
        db.onversionchange = () => {
          drop();
          db.close();
        };
        db.onclose = drop;
        return db;
      },
      (err) => {
        if (cached === entry) cached = null;
        throw err;
      },
    ),
  };
  cached = entry;
  return entry.db;
}

/** Run `fn` with a live connection, reopening once if the cached one has closed. */
async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await connection();
  try {
    return await fn(db);
  } catch (err) {
    if (err instanceof Error && err.name === "InvalidStateError" && cached) {
      cached = null;
      return fn(await connection());
    }
    throw err;
  }
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return withDb(
    (db) =>
      new Promise<T>((resolve, reject) => {
        let settled = false;
        const fail = (err: unknown) => {
          if (settled) return;
          settled = true;
          reject(err instanceof Error ? err : new Error("Save operation failed."));
        };
        let t: IDBTransaction;
        let req: IDBRequest<T>;
        try {
          t = db.transaction(store, mode);
          req = fn(t.objectStore(store));
        } catch (err) {
          // put()/add() can throw synchronously (quota, clone); keep the name.
          fail(err);
          return;
        }
        let value: T;
        req.onsuccess = () => {
          value = req.result;
          // Reads settle now; a write is not durable until the transaction commits.
          if (mode === "readonly" && !settled) {
            settled = true;
            resolve(value);
          }
        };
        req.onerror = () => fail(req.error ?? new Error("Save operation failed."));
        t.onabort = () => fail(t.error ?? req.error ?? new Error("Save operation failed."));
        t.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve(value);
        };
      })
  );
}

/** Meta key of a franchise's backup slot: the save as it was before the last write. */
export function backupKey(id: string): string {
  return `backup:${id}`;
}

/**
 * The Saves page paints from this. The live franchise wins over a stale
 * disk copy of the same id — Hub sim writes the document at the end of the
 * run, and a fat get() can fail while the club is already on screen.
 */
export function mergeSaveList(live: GameState | null, disk: GameState[]): GameState[] {
  const byId = new Map<string, GameState>();
  for (const row of disk) {
    if (row?.id) byId.set(row.id, row);
  }
  if (live?.id) byId.set(live.id, live);
  return [...byId.values()].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export interface SaveSummary {
  id: string;
  name: string;
  season: number;
  phase: string;
  teamAbbr: string;
  record: string;
  updatedAt: number;
}

/**
 * Write one franchise in a single transaction:
 *
 *   1. read the copy on disk,
 *   2. keep it in the backup slot (`meta`, `backup:<id>`),
 *   3. replace the main copy,
 *   4. remember it as the last-opened franchise.
 *
 * Requests in one transaction run in order and commit together, so the
 * backup is written before the main copy is replaced, and a write that fails
 * part way leaves both exactly as they were. One slot per franchise: each
 * write replaces the previous backup (saves run 6–20 MB).
 *
 * `keepBackup` leaves the slot alone. The store passes it after an action
 * threw half way, so the save from before that action survives the writes
 * that follow it.
 */
function writeDocument(id: string, document: EncodedSave, insert: boolean, keepBackup: boolean): Promise<void> {
  return withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        let failure: unknown = null;
        let t: IDBTransaction;
        try {
          t = db.transaction([STORE, META], "readwrite");
        } catch (err) {
          reject(err);
          return;
        }
        const saves = t.objectStore(STORE);
        const meta = t.objectStore(META);
        const replace = () => {
          try {
            const req = insert ? saves.add(document) : saves.put(document);
            req.onerror = () => {
              failure = req.error;
            };
            meta.put(id, "lastSaveId");
            // Ask for the commit now rather than when the event loop drains.
            (t as IDBTransaction & { commit?: () => void }).commit?.();
          } catch (err) {
            // put()/add() can throw synchronously (quota, clone); keep the name.
            failure = err;
            try {
              t.abort();
            } catch {
              // Already finished.
            }
          }
        };
        if (insert || keepBackup) {
          replace();
        } else {
          const previous = saves.get(id);
          previous.onsuccess = () => {
            if (previous.result) meta.put(previous.result, backupKey(id));
            replace();
          };
        }
        t.oncomplete = () => resolve();
        t.onabort = () => {
          const err = failure ?? t.error;
          reject(err instanceof Error ? err : new Error("Save operation failed."));
        };
      })
  );
}

async function writeGame(state: GameState, insert: boolean, keepBackup = false): Promise<void> {
  ensureCoaches(state);
  ensureOwners(state);
  state.updatedAt = Date.now();
  // The JSON round trip is still here on purpose: it strips anything the
  // structured-clone algorithm would choke on before it reaches the store.
  const document = JSON.parse(JSON.stringify(encodeSave(state)));
  await writeDocument(state.id, document, insert, keepBackup);
}

export interface SaveGameOptions {
  /** Leave the backup slot as it is (see `writeDocument`). */
  keepBackup?: boolean;
}

export async function saveGame(state: GameState, opts: SaveGameOptions = {}): Promise<void> {
  await writeGame(state, false, opts.keepBackup === true);
}

/** Storage identity is independent of the deterministic league seed. */
export async function createSave(state: GameState): Promise<void> {
  const previousId = state.id;
  state.id = `save-${crypto.randomUUID()}`;
  try {
    await writeGame(state, true);
  } catch (error) {
    state.id = previousId;
    throw error;
  }
}

/** Mark a franchise as the one to reopen, without rewriting it. */
export async function setLastSaveId(id: string): Promise<void> {
  await tx(META, "readwrite", (s) => s.put(id, "lastSaveId"));
}

/** What the backup slot holds, without decoding the whole save. */
export interface BackupSummary {
  id: string;
  name: string;
  season: number | null;
  phase: string | null;
  week: number | null;
  updatedAt: number | null;
}

function summarise(raw: EncodedSave, id: string): BackupSummary {
  const r = raw as unknown as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    id,
    name: typeof r.name === "string" ? r.name : "Franchise",
    season: num(r.season),
    phase: typeof r.phase === "string" ? r.phase : null,
    week: num(r.week),
    updatedAt: num(r.updatedAt),
  };
}

export async function readBackupSummary(id: string): Promise<BackupSummary | null> {
  const raw = await tx<EncodedSave | undefined>(META, "readonly", (s) => s.get(backupKey(id)));
  return raw ? summarise(raw, id) : null;
}

/**
 * Put the backup back as the main save. The two swap in one transaction, so
 * the copy being replaced becomes the new backup and a restore can itself be
 * undone. Resolves false when there is no backup. The caller must stop any
 * pending write first, or it would land on top of the restored copy.
 */
export async function restoreBackup(id: string): Promise<boolean> {
  return withDb(
    (db) =>
      new Promise<boolean>((resolve, reject) => {
        let restored = false;
        let failure: unknown = null;
        let t: IDBTransaction;
        try {
          t = db.transaction([STORE, META], "readwrite");
        } catch (err) {
          reject(err);
          return;
        }
        const saves = t.objectStore(STORE);
        const meta = t.objectStore(META);
        const backup = meta.get(backupKey(id));
        backup.onsuccess = () => {
          const doc = backup.result as (EncodedSave & { id?: unknown }) | undefined;
          if (!doc || doc.id !== id) return;
          const current = saves.get(id);
          current.onsuccess = () => {
            try {
              if (current.result) meta.put(current.result, backupKey(id));
              else meta.delete(backupKey(id));
              saves.put(doc);
              meta.put(id, "lastSaveId");
              restored = true;
            } catch (err) {
              failure = err;
              t.abort();
            }
          };
        };
        t.oncomplete = () => resolve(restored);
        t.onabort = () => {
          const err = failure ?? t.error;
          reject(err instanceof Error ? err : new Error("Could not restore the previous save."));
        };
      })
  );
}

export async function loadGame(id: string): Promise<GameState | null> {
  const raw = await tx<EncodedSave | undefined>(STORE, "readonly", (s) => s.get(id));
  if (!raw) return null;
  return migrate(decodeSave(raw));
}

export async function listSaves(): Promise<GameState[]> {
  // One key at a time. getAll() of a mid-season franchise (box scores and
  // all) is the read that blanks this page while the club is already loaded
  // via get(lastSaveId). A single bad row must not hide the others.
  const keys = await tx<IDBValidKey[]>(STORE, "readonly", (s) => s.getAllKeys());
  const out: GameState[] = [];
  for (const key of keys ?? []) {
    try {
      const raw = await tx<EncodedSave | undefined>(STORE, "readonly", (s) => s.get(key));
      if (!raw) continue;
      out.push(decodeSave(raw));
    } catch {
      continue;
    }
  }
  return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export async function deleteSave(id: string): Promise<void> {
  await tx(STORE, "readwrite", (s) => s.delete(id));
  // The backup goes with it: one slot per franchise, none for a deleted one.
  await tx(META, "readwrite", (s) => s.delete(backupKey(id)));
}

export async function lastSaveId(): Promise<string | null> {
  try {
    const id = await tx<string | undefined>(META, "readonly", (s) => s.get("lastSaveId"));
    return id ?? null;
  } catch {
    return null;
  }
}

/**
 * Structural backfills, run on every load after `decodeSave` has applied the
 * versioned migrations (`migrations.ts`). Everything here is idempotent and
 * version-independent. A change that needs to know which build wrote the
 * save belongs in `migrations.ts` instead.
 */
export function migrate(state: GameState): GameState {
  rebuildRegularSeasonStats(state);
  // Structural backfills run regardless of version so a save written by an
  // earlier build never lands in the UI missing a field it now reads.
  if (!state.records) state.records = blankRecordBook();
  // Trades arrived after the first saves were written.
  if (!state.pickOwners) state.pickOwners = [];
  if (!state.tradeOffers) state.tradeOffers = [];
  if (typeof state.nextTradeId !== "number") state.nextTradeId = 1;
  // Playtest leftover: in-season inbox survived into Recap / tag.
  pruneStaleTradeInbox(state);
  // Settings arrived with the weekly-loop work. An existing franchise
  // migrates with firing OFF — nobody gets retroactively fired by an update.
  // The starting-QB stop defaults on. The old pause-on-anything flags are
  // gone; a save that still carries them drops the dead field.
  if (!state.settings) state.settings = { ...defaultSettings(), firingEnabled: false };
  else {
    const settings = state.settings as GameSettings & { pauseOn?: unknown };
    if (typeof settings.pauseOnStartingQb !== "boolean") settings.pauseOnStartingQb = true;
    // The starter-holdout stop is opt-in. A save without it reads off.
    if (typeof settings.pauseOnStarterHoldout !== "boolean") settings.pauseOnStarterHoldout = false;
    delete settings.pauseOn;
  }
  // `ceiling` arrived with the development failure model. An older save has
  // players without it, and undefined would poison every growth calculation.
  // Backfilling to `pot` preserves those careers exactly as they were.
  for (const p of state.players) {
    if (typeof p.ceiling !== "number") p.ceiling = p.pot;
    // secondScene missing = never fired. Do not invent a draw on load.
    // hallOfFame rows already written are inducted facts. A later bar
    // does not remove them and does not resize a class already stored.
    // Missing hallOfFame / retiredSeason / starSeasons / eliteSeasons =
    // empty Hall and no accumulated labels (Packet 3).
  }
  for (const t of state.teams) {
    if (typeof t.deadCap !== "number") t.deadCap = 0;
    if (typeof t.capCarryover !== "number") t.capCarryover = 0;
    if (typeof t.retirementDeadPending !== "number") t.retirementDeadPending = 0;
    if (t.coach && typeof t.coach.shadowTendency !== "number") t.coach.shadowTendency = 0.42;
    // Staff budgets arrived after these saves were written. An even split is
    // the neutral point of the whole model — every multiplier in `staff.ts` is
    // exactly 1 there — so an old franchise carries on playing identically
    // until its owner decides to specialise.
    if (!t.staff) t.staff = evenBudget();
    if (!Array.isArray(t.devFocus)) t.devFocus = [];
    if (!t.offScheme) t.offScheme = SCHEMES.find((s) => s.side === "offense")!.id;
    if (!t.defScheme) t.defScheme = SCHEMES.find((s) => s.side === "defense")!.id;
  }
  // Point-pool leftovers become a real calendar; does not crash old saves.
  ensureScouting(state);
  // User college department. Hash of the franchise; no draw. CPU clubs
  // stay without a stored staff.
  ensureScoutStaff(state);
  // Void years are additive; missing = 0 so an old deal loads unchanged.
  for (const p of state.players) {
    if (p.contract && typeof p.contract.voidYears !== "number") p.contract.voidYears = 0;
  }
  // HC / OC / DC / STC + owner. Child stream. A club with no people layer
  // is filled here; coordinators draw their own ratings. An existing staff
  // is left alone, except a one-time STC when that chair was never introduced.
  ensureCoaches(state);
  ensureOwners(state);
  // Holdouts / trade requests: child-stream evaluation. Missing psychology
  // on a player is "no demand"; missing psychTick means evaluate once.
  runPsychology(state);
  // Consecutive franchise-tag count. Pre-field saves default to 0.
  if (state.franchiseTags) {
    for (const tag of state.franchiseTags) {
      if (typeof tag.consecutiveTags !== "number") tag.consecutiveTags = 0;
    }
  }
  // Jerseys are display state on a child stream keyed (seed, "jersey",
  // playerId). Old saves have no numbers; assigning here does not move
  // the parent RNG. Hall auto-retire no-ops until Packet 3 writes
  // `state.hallOfFame`.
  ensureJerseyNumbers(state);
  // Future classes for a save written before the pipeline. Child stream.
  // Does not rewrite the class already being scouted, and does not
  // read rngState.
  catchUpFutureClasses(state);
  maybeRetireNumbersForHallOfFame(state);
  // Per-league-year mechanical counters. Pre-field saves default to 0.
  if (!state.seasonCounters) state.seasonCounters = { tradesExecuted: 0 };
  if (typeof state.seasonCounters.tradesExecuted !== "number") {
    state.seasonCounters.tradesExecuted = 0;
  }
  if (typeof state.seasonCounters.tradesExecutedLast !== "number") {
    state.seasonCounters.tradesExecutedLast = 0;
  }
  if (typeof state.seasonCounters.hcFires !== "number") state.seasonCounters.hcFires = 0;
  if (typeof state.seasonCounters.hcFiresLast !== "number") state.seasonCounters.hcFiresLast = 0;
  if (typeof state.seasonCounters.hcExpiries !== "number") state.seasonCounters.hcExpiries = 0;
  if (typeof state.seasonCounters.hcExpiriesLast !== "number") state.seasonCounters.hcExpiriesLast = 0;
  if (typeof state.seasonCounters.hcFireTenureWins !== "number") state.seasonCounters.hcFireTenureWins = 0;
  if (typeof state.seasonCounters.hcFireTenureWinsLast !== "number") {
    state.seasonCounters.hcFireTenureWinsLast = 0;
  }
  if (typeof state.seasonCounters.hcFireTenureSeasons !== "number") {
    state.seasonCounters.hcFireTenureSeasons = 0;
  }
  if (typeof state.seasonCounters.hcFireTenureSeasonsLast !== "number") {
    state.seasonCounters.hcFireTenureSeasonsLast = 0;
  }
  if (typeof state.seasonCounters.hcFiredLastSeasonWins !== "number") {
    state.seasonCounters.hcFiredLastSeasonWins = 0;
  }
  if (typeof state.seasonCounters.hcFiredLastSeasonWinsLast !== "number") {
    state.seasonCounters.hcFiredLastSeasonWinsLast = 0;
  }
  if (typeof state.seasonCounters.hcOneAndDone !== "number") {
    state.seasonCounters.hcOneAndDone = 0;
  }
  if (typeof state.seasonCounters.hcOneAndDoneLast !== "number") {
    state.seasonCounters.hcOneAndDoneLast = 0;
  }
  if (typeof state.seasonCounters.holdouts !== "number") state.seasonCounters.holdouts = 0;
  if (typeof state.seasonCounters.holdoutsLast !== "number") state.seasonCounters.holdoutsLast = 0;
  if (typeof state.seasonCounters.tradeRequests !== "number") state.seasonCounters.tradeRequests = 0;
  if (typeof state.seasonCounters.tradeRequestsLast !== "number") {
    state.seasonCounters.tradeRequestsLast = 0;
  }
  if (typeof state.seasonCounters.holdoutGamesMissed !== "number") {
    state.seasonCounters.holdoutGamesMissed = 0;
  }
  if (typeof state.seasonCounters.holdoutGamesMissedLast !== "number") {
    state.seasonCounters.holdoutGamesMissedLast = 0;
  }

  // A playoff round that opened before its games were stored. Weather
  // reads rngState and does not write it.
  ensureCurrentRoundGames(state);

  if (state.version === STATE_VERSION) return state;
  state.version = STATE_VERSION;
  return state;
}

// ---------------------------------------------------------------------------
// Export / import — a franchise should never be trapped in one browser.
// ---------------------------------------------------------------------------

/** The text of an exported save file: the same encoded document IndexedDB holds. */
export function exportSaveText(state: GameState): string {
  return JSON.stringify(encodeSave(state));
}

export function exportSave(state: GameState): void {
  const blob = new Blob([exportSaveText(state)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${state.season}.json`;
  // Safari (iOS especially) and Firefox read the blob after click() returns:
  // the link has to be in the document, and revoking the URL synchronously
  // can cancel the download. Release it once the browser has had it.
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function downloadJson(fileName: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  // Same as exportSave: the link must be in the document and the URL must
  // outlive click(), or iOS Safari and Firefox can drop the download.
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * The last-opened franchise exactly as stored: no decode, no migrate. The
 * crash screen exports this, so a save that fails to load or render can
 * still leave the browser. The stored document is already the export format.
 */
export async function readRawLastSave(): Promise<EncodedSave | null> {
  const id = await lastSaveId();
  if (!id) return null;
  const raw = await tx<EncodedSave | undefined>(STORE, "readonly", (s) => s.get(id));
  return raw ?? null;
}

export async function exportRawLastSave(): Promise<boolean> {
  const raw = await readRawLastSave();
  if (!raw) return false;
  const name = typeof raw.name === "string" ? raw.name : "franchise";
  const season = typeof raw.season === "number" ? raw.season : "save";
  downloadJson(`${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${season}.json`, raw);
  return true;
}

/**
 * Stop auto-opening the last franchise. The save itself stays; the next
 * load lands on the franchise picker. The crash screen's way out.
 */
export async function forgetLastSave(): Promise<void> {
  await tx(META, "readwrite", (s) => s.delete("lastSaveId"));
}

/**
 * Download one file a tester can send back: the save, the build, the
 * browser, and the recent errors. Nothing is uploaded.
 */
export async function downloadBugReport(state: GameState | null, note = ""): Promise<void> {
  let save: EncodedSave | null = null;
  let saveSource: "memory" | "disk" | "none" = "none";
  if (state) {
    try {
      save = JSON.parse(JSON.stringify(encodeSave(state))) as EncodedSave;
      saveSource = "memory";
    } catch {
      save = null;
    }
  }
  if (!save) {
    try {
      save = await readRawLastSave();
      if (save) saveSource = "disk";
    } catch {
      save = null;
    }
  }
  const report = buildBugReport({
    createdAt: new Date().toISOString(),
    note,
    environment: {
      userAgent: navigator.userAgent,
      url: window.location.href,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    },
    errors: recentErrors(),
    save,
    saveSource,
  });
  const name = save && typeof save.name === "string" ? save.name : null;
  downloadJson(bugReportFileName(name), report);
}

/**
 * Parse an exported save file into a loaded franchise, through the same
 * versioned migrations and backfills as `loadGame`. Does not store it.
 */
export function readSaveFile(text: string): GameState {
  const parsed = JSON.parse(text) as EncodedSave;
  if (!parsed || !Array.isArray(parsed.teams) || !Array.isArray(parsed.players)) {
    throw new Error("That file is not a Gridiron GM save.");
  }
  // A file exported before the codec landed is dense, which decodes to itself.
  return migrate(decodeSave(parsed));
}

export async function importSave(file: File): Promise<GameState> {
  const state = readSaveFile(await file.text());
  await createSave(state);
  return state;
}
