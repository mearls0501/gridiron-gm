import { validateAccounting } from "../core/accounting";
import { normalizeDifficulty } from "../core/difficulty";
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
import { migrateSave, saveVersionOf, SAVE_VERSION, SAVE_VERSION_KEY } from "./migrations";
import { computeRecords, recordString } from "../core/select";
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
 * `listSaves` reads only the small summary row stored next to each save
 * (`summary:<id>` in `meta`), so the Saves page and the new-game screen never
 * hold whole careers in memory; the live franchise is merged in by the page.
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

/** Meta key of a franchise's list row (`SaveSummary`). */
export function summaryKey(id: string): string {
  return `summary:${id}`;
}

/** Bump when `SaveSummary` gains a field: rows written before are rebuilt once. */
export const SAVE_SUMMARY_VERSION = 1;

/** The user's club, as the list draws it. */
export interface SaveSummaryTeam {
  abbr: string;
  city: string;
  name: string;
  primary: string;
  secondary: string;
}

/**
 * One row of the Saves page and the new-game screen. Stored in `meta` under
 * `summary:<id>` and written in the same transaction as the save itself, so it
 * can never describe a write that did not land. The save document is unchanged.
 */
export interface SaveSummary {
  id: string;
  name: string;
  season: number;
  phase: string;
  week: number;
  userTeamId: number;
  /** Null when the save's club cannot be read; the list skips such a row. */
  team: SaveSummaryTeam | null;
  /** "11-6", or "11-5-1" with a tie. Null when the games could not be read. */
  record: string | null;
  updatedAt: number;
  saveVersion: number;
  /** Characters in the stored JSON, about its size in bytes. Null until the next write. */
  sizeBytes: number | null;
  summaryVersion: number;
  /** Not stored: a save whose summary is still being built. */
  pending?: true;
}

/**
 * Summarise a franchise, live or as stored. Reads top-level fields, the
 * user's club and the current season's scores only, so it never touches stat
 * rows and works the same on an encoded document. Never throws.
 */
export function buildSaveSummary(doc: GameState | EncodedSave, sizeBytes: number | null): SaveSummary {
  const r = doc as unknown as Record<string, unknown>;
  const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const str = (v: unknown, d: string) => (typeof v === "string" ? v : d);
  const userTeamId = num(r.userTeamId);
  const teams = Array.isArray(r.teams) ? (r.teams as Record<string, unknown>[]) : [];
  const t = teams[userTeamId];
  const team: SaveSummaryTeam | null = t && typeof t === "object"
    ? {
        abbr: str(t.abbr, "???"),
        city: str(t.city, ""),
        name: str(t.name, ""),
        primary: str(t.primary, "#333333"),
        secondary: str(t.secondary, "#ffffff"),
      }
    : null;
  let record: string | null = null;
  if (team) {
    try {
      const rec = computeRecords(doc as unknown as GameState).get(num(t.id, userTeamId));
      record = rec ? recordString(rec) : null;
    } catch {
      record = null;
    }
  }
  return {
    id: str(r.id, ""),
    name: str(r.name, "Franchise"),
    season: num(r.season),
    phase: str(r.phase, ""),
    week: num(r.week),
    userTeamId,
    team,
    record,
    updatedAt: num(r.updatedAt),
    // A live state carries no saveVersion; it is written at the current one.
    saveVersion: SAVE_VERSION_KEY in r ? saveVersionOf(r) : SAVE_VERSION,
    sizeBytes,
    summaryVersion: SAVE_SUMMARY_VERSION,
  };
}

function isCurrentSummary(row: unknown, id: IDBValidKey): row is SaveSummary {
  const s = row as SaveSummary | undefined;
  return !!s && typeof s === "object" && s.id === id && s.summaryVersion === SAVE_SUMMARY_VERSION;
}

function bySavedDesc(a: { updatedAt?: number }, b: { updatedAt?: number }): number {
  return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
}

/**
 * The Saves page paints from this. The live franchise wins over a stale
 * disk row of the same id — Hub sim writes the document at the end of the
 * run, and the row on disk can trail the club already on screen.
 */
export function mergeSaveList(live: GameState | null, disk: SaveSummary[]): SaveSummary[] {
  const byId = new Map<string, SaveSummary>();
  for (const row of disk) {
    if (row?.id) byId.set(row.id, row);
  }
  if (live?.id) {
    const stored = byId.get(live.id);
    const summary = buildSaveSummary(live, stored?.sizeBytes ?? null);
    summary.updatedAt = Math.max(summary.updatedAt, stored?.updatedAt ?? 0);
    byId.set(live.id, summary);
  }
  return [...byId.values()].sort(bySavedDesc);
}

/**
 * Write one franchise in a single transaction:
 *
 *   1. read the copy on disk,
 *   2. keep it in the backup slot (`meta`, `backup:<id>`),
 *   3. replace the main copy,
 *   4. replace its list row (`summary:<id>`),
 *   5. remember it as the last-opened franchise.
 *
 * Requests in one transaction run in order and commit together, so the
 * backup is written before the main copy is replaced, and a write that fails
 * part way leaves all three exactly as they were. One slot per franchise: each
 * write replaces the previous backup (saves run 6–20 MB).
 *
 * `keepBackup` leaves the slot alone. The store passes it after an action
 * threw half way, so the save from before that action survives the writes
 * that follow it.
 */
function writeDocument(
  id: string,
  document: EncodedSave,
  summary: SaveSummary,
  insert: boolean,
  keepBackup: boolean,
): Promise<void> {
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
            meta.put(summary, summaryKey(id));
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
        if (insert) {
          replace();
        } else {
          const previous = saves.get(id);
          previous.onsuccess = () => {
            // Only createSave may insert. Check and replace in this same transaction
            // so even a delayed or pinned autosave cannot resurrect a deleted slot.
            if (!previous.result) {
              failure = new Error("This franchise was removed. Export a copy from Settings to keep your progress.");
              t.abort();
              return;
            }
            if (!keepBackup) meta.put(previous.result, backupKey(id));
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
  // The text's length is the list row's size estimate, for free.
  const text = JSON.stringify(encodeSave(state));
  const document = JSON.parse(text);
  const summary = buildSaveSummary(state, text.length);
  await writeDocument(state.id, document, summary, insert, keepBackup);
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
              // Built before the document is touched; reads no stat rows.
              meta.put(buildSaveSummary(doc, null), summaryKey(id));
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

/**
 * Every save's id and its stored list row, in one read-only transaction. Only
 * keys are read from `saves`; a row that is missing (a save written before
 * rows existed) or out of date comes back in `missing`.
 */
function readSaveSummaries(): Promise<{ rows: SaveSummary[]; missing: string[] }> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const rows: SaveSummary[] = [];
        const missing: string[] = [];
        let t: IDBTransaction;
        try {
          t = db.transaction([STORE, META], "readonly");
        } catch (err) {
          reject(err);
          return;
        }
        const meta = t.objectStore(META);
        const keys = t.objectStore(STORE).getAllKeys();
        keys.onsuccess = () => {
          for (const key of keys.result ?? []) {
            const req = meta.get(summaryKey(String(key)));
            req.onsuccess = () => {
              if (isCurrentSummary(req.result, key)) rows.push(req.result);
              else missing.push(String(key));
            };
          }
        };
        t.oncomplete = () => resolve({ rows, missing });
        t.onabort = () => reject(t.error ?? new Error("Could not read saved games."));
      })
  );
}

/** A row for a save whose summary is still being built. Never stored. */
function pendingSummary(id: string): SaveSummary {
  return {
    id, name: "Reading save…", season: 0, phase: "", week: 0, userTeamId: 0, team: null,
    record: null, updatedAt: 0, saveVersion: 0, sizeBytes: null,
    summaryVersion: SAVE_SUMMARY_VERSION, pending: true,
  };
}

/** Let the page paint between saves. */
const yieldToPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Build and store the list row of one save written before rows existed. Reads
 * that one document (the only full read on this path, once per save) and runs
 * only the versioned migration steps on it, not the stat-row decode. Stores
 * the row unless the save has gone or a real write has stored a fresher row
 * in the meantime. Resolves null when the save cannot be read.
 */
async function backfillSummary(id: string): Promise<SaveSummary | null> {
  const raw = await tx<EncodedSave | undefined>(STORE, "readonly", (s) => s.get(id));
  if (!raw || typeof raw !== "object") return null;
  // The version on disk, not the one the migration steps bring it to.
  const saveVersion = saveVersionOf(raw);
  migrateSave(raw);
  // Stored even when the club cannot be read: the list skips it, as it
  // always has, without reading the whole save again on every visit.
  const summary: SaveSummary = { ...buildSaveSummary(raw, null), id, saveVersion };
  return withDb(
    (db) =>
      new Promise<SaveSummary | null>((resolve, reject) => {
        let result: SaveSummary | null = summary;
        let t: IDBTransaction;
        try {
          t = db.transaction([STORE, META], "readwrite");
        } catch (err) {
          reject(err);
          return;
        }
        const saves = t.objectStore(STORE);
        const meta = t.objectStore(META);
        const keys = saves.getAllKeys();
        keys.onsuccess = () => {
          if (!(keys.result ?? []).some((k) => k === id)) {
            result = null;
            return;
          }
          const existing = meta.get(summaryKey(id));
          existing.onsuccess = () => {
            if (isCurrentSummary(existing.result, id)) result = existing.result;
            else meta.put(summary, summaryKey(id));
          };
        };
        t.oncomplete = () => resolve(result);
        t.onabort = () => reject(t.error ?? new Error("Could not store the save's summary."));
      })
  );
}

/**
 * The Saves page and the new-game screen list from this. It reads the stored
 * summary rows only: no save is loaded or decoded. A save written before rows
 * existed gets its row built once, one save at a time with the page painting
 * in between; `onProgress` sees the list with a placeholder for each such save
 * first, then again as each one fills in. A save that cannot be read is left
 * out, as before, so one bad row does not hide the others.
 */
export async function listSaves(onProgress?: (rows: SaveSummary[]) => void): Promise<SaveSummary[]> {
  const { rows, missing } = await readSaveSummaries();
  if (missing.length === 0) return rows.sort(bySavedDesc);
  const filled = new Map<string, SaveSummary | null>();
  const current = () => [
    ...rows,
    ...missing.flatMap((id) => {
      if (!filled.has(id)) return [pendingSummary(id)];
      const row = filled.get(id);
      return row ? [row] : [];
    }),
  ].sort(bySavedDesc);
  onProgress?.(current());
  for (const id of missing) {
    await yieldToPage();
    filled.set(id, await backfillSummary(id).catch(() => null));
    onProgress?.(current());
  }
  return current();
}

/**
 * Download a stored franchise exactly as the Saves page exported it before
 * the list stopped decoding saves: the stored document, decoded, through
 * `exportSaveText`.
 */
export async function exportStoredSave(id: string): Promise<boolean> {
  const raw = await tx<EncodedSave | undefined>(STORE, "readonly", (s) => s.get(id));
  if (!raw) return false;
  exportSave(decodeSave(raw));
  return true;
}

/** Delete a franchise, its backup slot and its list row, in one transaction. */
export async function deleteSave(id: string): Promise<void> {
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        let t: IDBTransaction;
        try {
          t = db.transaction([STORE, META], "readwrite");
          t.objectStore(STORE).delete(id);
          const meta = t.objectStore(META);
          // One backup slot per franchise, none for a deleted one.
          meta.delete(backupKey(id));
          meta.delete(summaryKey(id));
        } catch (err) {
          reject(err);
          return;
        }
        t.oncomplete = () => resolve();
        t.onabort = () => reject(t.error ?? new Error("Could not delete the save."));
      })
  );
}

const TAB_SAVE = "ggm:active-franchise";

export function rememberTabSave(id: string | null): void {
  try {
    if (id === null) sessionStorage.removeItem(TAB_SAVE);
    else sessionStorage.setItem(TAB_SAVE, id);
  } catch { /* Storage restrictions: fall back to the shared last-opened slot. */ }
}

export async function lastSaveId(): Promise<string | null> {
  try {
    const own = sessionStorage.getItem(TAB_SAVE);
    if (own) return own;
  } catch { /* sessionStorage may be disabled. */ }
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
  validateAccounting(state);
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
    if (settings.difficulty) settings.difficulty = normalizeDifficulty(settings.difficulty);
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
    // Older current-economy classes could reach peak before their first growth roll.
    if (state.economyVersion === 2 && !p.retired && p.yearsPro === 0) {
      p.peakAge = Math.max(p.peakAge, p.age + 2);
    }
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
  rememberTabSave(null);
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
  try {
    const parsed = JSON.parse(text) as EncodedSave;
    if (!Array.isArray(parsed?.teams) || !parsed.teams.some(t => t.id === parsed.userTeamId)
        || !Array.isArray(parsed.players) || !parsed.players.length) {
      throw new Error("Missing franchise data");
    }
    // A file exported before the codec landed is dense, which decodes to itself.
    return migrate(decodeSave(parsed));
  } catch {
    throw new Error("We couldn’t read this file. Your saves are unchanged. Choose a JSON file exported from Gridiron GM.");
  }
}

export async function importSave(file: File): Promise<GameState> {
  const state = readSaveFile(await file.text());
  await createSave(state);
  return state;
}
