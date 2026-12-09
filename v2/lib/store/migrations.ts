/**
 * Save format version and the explicit migrations between versions.
 *
 * `saveVersion` lives on the ENCODED document only: `encodeSave` writes it,
 * `decodeSave` runs `migrateSave` and then strips it. It never reaches the
 * in-memory `GameState`, so no simulation code can read it and adding it
 * moves no sim state and no RNG. (`GameState.version` is a different field:
 * it has been 1 since the first save and cannot tell one build from another,
 * so it is left alone.)
 *
 * Versions:
 *   1  every save written before the field existed (missing = 1). That is
 *      every beta save up to and including 79bf5ec (#293).
 *   2  the field is written. Migration 1→2 below.
 *
 * Rules for a new migration:
 *   - Bump `SAVE_VERSION` and append one entry to `SAVE_MIGRATIONS`.
 *   - It runs on the raw encoded document, before stat rows are rebuilt.
 *   - It must be idempotent: a save can be opened by an older build after a
 *     rollback and stamped back down, then run the same step again.
 *   - It fills or normalises what the current code needs and nothing else.
 *     No RNG, no sim. Structural backfills that always run (staff budgets,
 *     coaches, owners, jerseys…) stay in `migrate()` in `save.ts`.
 *   - Add a fixture under `test-fixtures/saves/` from the last build before
 *     the change and a case in `saveCompat.test.ts`.
 *
 * A save with a version above `SAVE_VERSION` (written by a newer build and
 * opened by an older one after a rollback) still loads: no migration runs and
 * its number is kept, so the newer build re-checks it later. Refusing to load
 * would strand the franchise, which is the one thing this file exists to stop.
 */

/** Encoded save document. Structurally a `GameState` with sparse stat rows. */
export type RawSave = Record<string, unknown>;

export const SAVE_VERSION = 2;
/** Version assumed for a document without `saveVersion`. */
export const UNVERSIONED_SAVE = 1;
export const SAVE_VERSION_KEY = "saveVersion";

export interface SaveMigration {
  /** Version the document has after this step. */
  to: number;
  /** What the step does, for the test report and the next reader. */
  summary: string;
  run: (raw: RawSave) => void;
}

/** The version a raw document was written at. Missing or junk = 1. */
export function saveVersionOf(raw: RawSave): number {
  const v = raw[SAVE_VERSION_KEY];
  return typeof v === "number" && Number.isInteger(v) && v >= UNVERSIONED_SAVE ? v : UNVERSIONED_SAVE;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Optional numbers added since #182 whose readers default a missing value
 * with `?? 0` or `!= null`. A NaN in memory is written by JSON as `null`;
 * dropping it lets the reader's default apply instead of `null` leaking into
 * arithmetic that does not use `??`.
 */
function dropNonFinite(o: Record<string, unknown>, keys: readonly string[]): void {
  for (const k of keys) {
    if (k in o && (typeof o[k] !== "number" || !Number.isFinite(o[k] as number))) delete o[k];
  }
}

/**
 * 1 → 2: make the defaults for the fields added since #182 explicit.
 *
 *   - settings.pauseOnStartingQb (#223): missing = on.
 *   - settings.pauseOnStarterHoldout (D7, #284): missing = off (opt-in).
 *   - settings.pauseOn: the pre-#223 pause flags; dead, dropped.
 *   - developmentReview / developmentHistory / availabilityHistory (D5,
 *     #281) and ledger (D6, #290): missing = no history yet, which every
 *     reader already treats as empty. A value of the wrong shape is dropped
 *     to "missing" rather than crashing the Development or Ledger screens.
 *   - Contract.weeksBefore (#187), Player.irSeason (#275),
 *     Team.salaryPaidOut (#187), Team.rolloverDeadPending (#232): a
 *     non-finite value is dropped to "missing" (= 0 / never).
 *
 * Contract.startsNextLeagueYear (#288) is NOT inferred. A pre-#288 save in
 * the tag window holds its user signings with the old start rule; guessing
 * which deals the user meant to start next year would rewrite contracts.
 * Missing = false, as before.
 */
function migrateV1toV2(raw: RawSave): void {
  if (isObject(raw.settings)) {
    const s = raw.settings;
    if (typeof s.pauseOnStartingQb !== "boolean") s.pauseOnStartingQb = true;
    if (typeof s.pauseOnStarterHoldout !== "boolean") s.pauseOnStarterHoldout = false;
    delete s.pauseOn;
  }
  if ("developmentReview" in raw && !isObject(raw.developmentReview)) delete raw.developmentReview;
  for (const k of ["developmentHistory", "availabilityHistory", "ledger"]) {
    if (k in raw && !Array.isArray(raw[k])) delete raw[k];
  }
  if (Array.isArray(raw.players)) {
    for (const p of raw.players) {
      if (!isObject(p)) continue;
      dropNonFinite(p, ["irSeason"]);
      if (isObject(p.contract)) dropNonFinite(p.contract, ["weeksBefore"]);
    }
  }
  if (Array.isArray(raw.teams)) {
    for (const t of raw.teams) {
      if (isObject(t)) dropNonFinite(t, ["salaryPaidOut", "rolloverDeadPending"]);
    }
  }
}

export const SAVE_MIGRATIONS: readonly SaveMigration[] = [
  {
    to: 2,
    summary: "settings pause flags, D5/D6 history shapes, non-finite optional numbers",
    run: migrateV1toV2,
  },
];

/**
 * Bring a raw encoded document up to `SAVE_VERSION`, in place. Returns the
 * version it was read at. Stamps the document with the version it now has.
 */
export function migrateSave(raw: RawSave): number {
  const from = saveVersionOf(raw);
  let v = from;
  for (const m of SAVE_MIGRATIONS) {
    if (v >= m.to) continue;
    m.run(raw);
    v = m.to;
  }
  raw[SAVE_VERSION_KEY] = v;
  return from;
}
