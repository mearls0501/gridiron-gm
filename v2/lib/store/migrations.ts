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
 *   3  original team names and league terms. Migration 2→3 below.
 *   4  ledger rows may carry `gone` (names of pruned players). Migration
 *      3→4 below.
 *   5  every contract carries its signing APY. Migration 4→5 below.
 *   6  offseason news rows carry the step they were written in (`ph`).
 *      Migration 5→6 below.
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

import { FRANCHISES, PRIOR_CLUBS, RETIRED_TEAM_NAMES, rebrandText } from "../core/names";
import { estimateSigningApy } from "../core/contractApy";
import { LOG_PHASE_OFFSEASON_BUILD, type Contract } from "../core/types";

/** Encoded save document. Structurally a `GameState` with sparse stat rows. */
export type RawSave = Record<string, unknown>;

export const SAVE_VERSION = 7;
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

/**
 * 2 → 3: the league's real pro-sports marks are retired (see `names.ts`).
 *
 *   - Teams: a club whose city and nickname match a retired name gets the
 *     new nickname. Matched on both, so a renamed club is never touched again.
 *   - News: `log[].text` and a sealed live game's `log[].text` are the only
 *     stored lines that name clubs or league terms. They are rewritten with
 *     `rebrandText`. Everything else the player reads (standings, history,
 *     awards, ledger rows, the postseason card, Season Review) is built at
 *     display time from team ids and the current labels.
 *
 * NOT changed: `Team.conference` ("AFC"/"NFC"), `Team.division`
 * ("AFC East"…) and playoff seed conferences. They are internal keys the
 * schedule and seeding read; only their display labels changed. Keeping them
 * means no sim input moves and an older build can still open the save after a
 * rollback. The franchise name the user typed (`name`) is theirs and is kept.
 */
function migrateV2toV3(raw: RawSave): void {
  if (Array.isArray(raw.teams)) {
    for (const t of raw.teams) {
      if (!isObject(t)) continue;
      const hit = RETIRED_TEAM_NAMES.find((r) => r.city === (t.city === "Charlotte" ? "Carolina" : t.city) && r.from === t.name);
      if (hit) t.name = hit.to;
    }
  }
  const rewriteLog = (log: unknown) => {
    if (!Array.isArray(log)) return;
    for (const e of log) {
      if (isObject(e) && typeof e.text === "string") e.text = rebrandText(e.text);
    }
  };
  rewriteLog(raw.log);
  if (isObject(raw.sealedLive)) rewriteLog(raw.sealedLive.log);
}

/**
 * 3 → 4: decision-ledger rows keep the names of players housekeeping prunes
 * (`LedgerEntry.gone`, playtest 3 m3). New rows get it when a player they
 * name is pruned at a later rollover, so nothing has to be filled here: a
 * row whose player is still on file (retired or not) is covered from the
 * next prune on, and a player an older build already pruned left no name to
 * recover (that row reads "a player no longer on file").
 *
 * The step only normalises the shape: a `gone` that is not a list of
 * `[id, name, position]` is dropped or filtered, so the ledger screen never
 * reads junk. Idempotent; no RNG, no sim state.
 */
function migrateV3toV4(raw: RawSave): void {
  if (!Array.isArray(raw.ledger)) return;
  for (const e of raw.ledger) {
    if (!isObject(e) || !("gone" in e)) continue;
    const ok = Array.isArray(e.gone)
      ? e.gone.filter((g): g is [number, string, string] =>
        Array.isArray(g) && g.length === 3 && Number.isInteger(g[0]) && typeof g[1] === "string" && typeof g[2] === "string")
      : [];
    if (ok.length) e.gone = ok;
    else delete e.gone;
  }
}

/**
 * 4 → 5: `Contract.apy`, the average per year as signed (playtest 3, m8).
 * APY used to be read as the value left over the real years left, which
 * charged a void-year remainder to the final real season and made a 22%
 * deal read 28%. A deal without the field gets `estimateSigningApy`: the
 * value left with any void-year remainder spread over the whole real term.
 * On a deal with no void years that is the number older builds showed.
 * A finite `apy` already present is kept (idempotent); a non-finite one is
 * replaced. No RNG, no sim.
 */
function migrateV4toV5(raw: RawSave): void {
  if (!Array.isArray(raw.players)) return;
  for (const p of raw.players) {
    if (!isObject(p) || !isObject(p.contract)) continue;
    const c = p.contract;
    if (typeof c.apy === "number" && Number.isFinite(c.apy)) continue;
    delete c.apy;
    if (!Array.isArray(c.baseSalary) || typeof c.yearsRemaining !== "number") continue;
    const apy = estimateSigningApy(c as unknown as Contract);
    if (Number.isFinite(apy)) c.apy = apy;
  }
}

/** `LEDGER_PHASES` index of Season Review, the first offseason step. */
const LOG_PHASE_RECAP = 3;
/** Lines only the Season Review writes: retirements and Hall of Fame inductions. */
const RECAP_LINE = /\bretires at \d+\.$|\bis inducted into the Hall of Fame\.$/;

/**
 * 5 → 6: news rows written in the offseason carry the step (`LogEntry.ph`),
 * so the feed dates them by the league-year rule ("2029 Free Agency", not
 * "2028 W22"). Older rows never recorded it. What the log does show:
 *
 *   - Each season's rows are in the order they were written, and its
 *     offseason starts after its last result (the championship), once that
 *     season's playoffs are over (an earlier season, or the save is in the
 *     offseason now).
 *   - The Season Review is the only step that writes retirements and Hall of
 *     Fame inductions, and the tag window opens right after it.
 *
 * So rows after the championship up to the last of those lines are the
 * Season Review (`ph` 3, the closing season), and rows after it are the tag
 * window through cutdown, step unknown (`LOG_PHASE_OFFSEASON_BUILD`, next
 * season). A save still at Season Review has only review rows. Results and
 * rows that cannot be placed (a season whose results were trimmed) keep no
 * stamp and read as before. A row that already has `ph` is left alone, so
 * the step is idempotent. No RNG, no sim.
 */
function migrateV5toV6(raw: RawSave): void {
  if (!Array.isArray(raw.log)) return;
  const log = raw.log.filter(isObject);
  const current = typeof raw.season === "number" ? raw.season : null;
  const inOffseason = typeof raw.phase === "string" && raw.phase.startsWith("offseason");
  const lastResult = new Map<number, number>();
  log.forEach((e, i) => {
    if (e.kind === "result" && typeof e.season === "number") lastResult.set(e.season, i);
  });
  for (const [season, championship] of lastResult) {
    if (current === null || season > current || (season === current && !inOffseason)) continue;
    const after: Record<string, unknown>[] = [];
    for (let i = championship + 1; i < log.length; i++) {
      const e = log[i];
      if (e.season === season && e.kind !== "result" && !("ph" in e)) after.push(e);
    }
    if (!after.length) continue;
    const stillReview = season === current && raw.phase === "offseason-recap";
    let reviewEnd = -1;
    if (stillReview) reviewEnd = after.length - 1;
    else after.forEach((e, i) => { if (typeof e.text === "string" && RECAP_LINE.test(e.text)) reviewEnd = i; });
    after.forEach((e, i) => { e.ph = i <= reviewEnd ? LOG_PHASE_RECAP : LOG_PHASE_OFFSEASON_BUILD; });
  }
}

// One pass keeps Buffalo's new nickname out of Kansas City's rename.
// Old transactions can contain player surnames like Bridges. Only change
// standalone nicknames in team contexts, never a player's stored identity.
function migrateV6toV7(raw: RawSave): void {
  const labels = new Map<string, string>();
  for (const club of FRANCHISES) {
    const old = PRIOR_CLUBS[club.abbr];
    if (!old) continue;
    const city = club.abbr === "CAR" ? "Charlotte" : club.city;
    labels.set(city + " " + old, club.city + " " + club.name);
    labels.set(old, club.name);
    if (Array.isArray(raw.teams)) {
      const team = raw.teams.find(t => isObject(t) && (t.abbr === club.abbr || (!t.abbr && t.city === city)));
      if (isObject(team) && (team.name === old || team.name === club.name)) {
        Object.assign(team, { name: club.name, city: club.city, primary: club.primary, secondary: club.secondary });
      }
    }
  }
  labels.set("Charlotte Monarchs", "Carolina Monarchs");
  const match = new RegExp("\\b(" + Array.from(labels.keys()).join("|") + ")\\b", "g");
  const rewrite = (log: unknown) => {
    if (!Array.isArray(log)) return;
    for (const e of log) {
      if (!isObject(e) || typeof e.text !== "string") continue;
      e.text = e.text.replace(match, (word: string, _label: string, index: number, line: string) =>
        word.includes(" ") || /(?:the |^)$/.test(line.slice(0, index)) || e.kind === "result"
          ? labels.get(word)! : word);
    }
  };
  rewrite(raw.log);
  if (isObject(raw.sealedLive)) rewrite(raw.sealedLive.log);
}

export const SAVE_MIGRATIONS: readonly SaveMigration[] = [
  {
    to: 2,
    summary: "settings pause flags, D5/D6 history shapes, non-finite optional numbers",
    run: migrateV1toV2,
  },
  {
    to: 3,
    summary: "original team names and league terms on clubs and stored news text",
    run: migrateV2toV3,
  },
  {
    to: 4,
    summary: "decision-ledger rows may carry the names of pruned players (gone)",
    run: migrateV3toV4,
  },
  {
    to: 5,
    summary: "signing APY on every contract",
    run: migrateV4toV5,
  },
  {
    to: 6,
    summary: "offseason news rows carry the step they were written in",
    run: migrateV5toV6,
  },
  {
    to: 7,
    summary: "club names, colors and offseason news for the identity update",
    run: migrateV6toV7,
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
