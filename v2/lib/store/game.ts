"use client";

import { reconcileClassMoves } from "../core/futureClass";
import { create } from "zustand";
import { updatePortraits } from "../view/portraits";
import { GameState } from "../core/types";
import { ensureJerseyNumbers, maybeRetireNumbersForHallOfFame } from "../core/jersey";
import { simulatePriorSeason } from "../core/priorSeason";
import { newGame, NewGameOptions } from "../core/newGame";
import { hasCalledGame, liveKey } from "../core/liveGame";
import { userNextGame, advance as advanceSeason } from "../core/season/engine";
import { advanceHubOffseason, startsSeasonFromCamp } from "./startSeason";
import {
  createSave,
  saveGame,
  loadGame,
  listSaves,
  lastSaveId,
  deleteSave,
  saveFailureMessage,
  restoreBackup,
  setLastSaveId,
  rememberTabSave,
  type SaveSummary,
} from "./save";
import { createSaveQueue } from "./saveQueue";
import { browserTabLockDeps, createTabLock, withDeleteLock, type ReadOnlyReason, type TabLock, type TabLockStatus } from "./tabLock";
import { requestPersistence, type PersistState } from "./persist";
import { simToStepper, type SimTarget } from "./simTo";
import { offseasonContinueStepper, openingOffseasonLabel } from "./offseasonContinue";
import { draftNightStepper, drainDraftNight, type DraftNightMode, type DraftNightStep } from "./draftNight";
import { isPendingForcedMove } from "../core/owner";
import { beginUserAction, endUserAction } from "../core/ledger";
import {
  DRAFT_PACE_MS,
  moveUpAlert,
  moveUpAlertKey,
  type DraftPace,
  type DraftTapeItem,
  type MoveUpAlert,
} from "../view/draftNight";

export type { SimTarget };

/**
 * Let the browser paint between Hub sim units. rAF runs before the next
 * paint; the timeout queued from it runs after that paint. No clock is read.
 */
function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    const afterPaint = () => setTimeout(resolve, 0);
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(afterPaint);
    else afterPaint();
  });
}

/** Hold the draft room on a pick. The wait is the pace. The draft does not read it. */
function yieldForPace(pace: DraftPace): Promise<void> {
  const ms = DRAFT_PACE_MS[pace];
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const afterPaint = () => setTimeout(resolve, ms);
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(afterPaint);
    else afterPaint();
  });
}

/** Blocks other mutations while Hub simTo, offseason Continue, or a paced draft is between steps. Not save state. */
let simActive = false;

/** Prospects the room already warned about. Not save state. */
const ignoredDraftAlerts = new Set<string>();
/**
 * The paced run waiting on a move-up alert. The stepper stays so the next
 * pick draws the same stream an uninterrupted night would. Not save state.
 */
let pausedDraft: {
  mode: DraftNightMode;
  pace: DraftPace;
  step: () => DraftNightStep;
} | null = null;

function clearDraftSession(): void {
  ignoredDraftAlerts.clear();
  pausedDraft = null;
}

/**
 * The franchise whose backup slot is frozen. Set when an action or sim threw
 * part way: the state on screen may be half-changed. The disk copy at that
 * moment is the last good save, so the first write after the failure still
 * rolls it into the backup slot (`rolled`), and every later write leaves the
 * slot alone instead of rolling a half-changed copy into it. Not save state.
 */
let backupPin: { id: string; rolled: boolean } | null = null;

function pinBackup(id: string): void {
  if (backupPin?.id !== id) backupPin = { id, rolled: false };
}

function writeFranchise(s: GameState): Promise<void> {
  const pin = backupPin?.id === s.id ? backupPin : null;
  return saveGame(s, { keepBackup: pin?.rolled === true }).then(() => {
    if (pin && backupPin === pin) pin.rolled = true;
  });
}

/** Every franchise write goes through this queue (see `saveQueue.ts`). Not save state. */
const saveQueue = createSaveQueue<GameState>({
  write: writeFranchise,
  canWrite: () => tabLock().canWrite(),
  onError: (e) => useGame.setState({ error: saveFailureMessage(e, "save") }),
  onBlocked: () =>
    useGame.setState({
      error: "This franchise is open in another tab, so that change was not saved here.",
    }),
  onPendingChange: (pending) => useGame.setState({ savePending: pending }),
});

/** Persist the live franchise. Never throws; failures land in `error`. */
function queueSave(s: GameState): Promise<void> {
  return saveQueue.request(s);
}

/** Resolves when no save is in flight or waiting. */
export function flushSaves(): Promise<void> {
  return saveQueue.flush();
}

/** True while a franchise write has not yet committed. */
export function savePending(): boolean {
  return saveQueue.pending();
}

let lockInstance: TabLock | null = null;
/** True between "Take over here" and the fresh copy being on screen. Not save state. */
let takingOver = false;
/**
 * The tab lock, created on first use in a browser. Outside one (tests, the
 * server render) every write is allowed.
 */
function tabLock(): TabLock {
  if (lockInstance) return lockInstance;
  const deps = typeof window === "undefined" ? { locks: null, channel: null } : browserTabLockDeps();
  lockInstance = createTabLock({
    ...deps,
    drain: () => saveQueue.flush(),
    onChange: (status: TabLockStatus) => {
      // Mid-takeover the lock arrives before the save is reread from disk;
      // `takeOver` lifts read-only itself once the fresh copy is on screen,
      // so no move can land on the stale one.
      if (takingOver && status.role === "writer") return;
      useGame.setState({
        readOnly: status.role === "readonly",
        readOnlyReason: status.role === "readonly" ? status.reason : null,
      });
    },
  });
  return lockInstance;
}

const READ_ONLY_MESSAGE = "This franchise is open in another tab. Use “Take over here” to play in this tab.";

/**
 * Tooltip on an action a read-only tab has switched off (playtest 3 m7).
 * Every button whose click `refuseReadOnly` would refuse carries it.
 */
export const READ_ONLY_HINT = "This franchise is open in another tab. Take over here to play in this tab.";

/** False while another tab owns the franchise. For controls that write. */
export function useCanWrite(): boolean {
  return !useGame((s) => s.readOnly);
}

/** True (and says so) when this tab may not change the franchise. */
function refuseReadOnly(set: (partial: Partial<Store>) => void): boolean {
  if (tabLock().canWrite() && !takingOver) return false;
  set({ error: READ_ONLY_MESSAGE });
  return true;
}

const PERSIST_ASKED_KEY = "gridiron-gm:persist-asked";

/** Ask the browser to keep the saves; record the answer. Never throws. */
async function askPersistence(set: (partial: Partial<Store>) => void, onlyOnce: boolean): Promise<void> {
  try {
    if (onlyOnce) {
      try {
        if (localStorage.getItem(PERSIST_ASKED_KEY)) return;
        localStorage.setItem(PERSIST_ASKED_KEY, "1");
      } catch {
        // Storage blocked: ask anyway; the answer is still useful.
      }
    }
    set({ persistState: await requestPersistence() });
  } catch {
    // Never let the request disturb play.
  }
}

/**
 * Single store holding the whole franchise.
 *
 * Every mutation goes through `apply`, which runs the change against the live
 * state object, bumps a revision counter to trigger re-render, and persists.
 * Hub simTo steps the same save and commits once at the end, yielding between
 * weeks so the tab can paint. Free agency and the draft do the same between
 * waves, trade slices, and picks.
 * Because the entire save is one document, a write is atomic — there is no way
 * to end up with a roster that saved but a schedule that didn't.
 */

export interface ApplyOptions {
  /** Saves the current session without changing kickoff inputs. */
  liveSnap?: boolean;
  /** Ledger cause for a move the game chose on the user's request. */
  cause?: string;
  /** Internal: the sim step records its own moves. */
  record?: false;
}

interface Store {
  state: GameState | null;
  rev: number;
  busy: boolean;
  /** True while Hub simTo or offseason Continue is yielding. Not part of the save. */
  simming: boolean;
  /** Progress copy while `simming`. Not part of the save. */
  simLabel: string | null;
  /** Picks and clock trades the draft room is reading. Not part of the save. */
  draftTape: DraftTapeItem[];
  /** A starred name the public board says will not last. Not part of the save. */
  draftAlert: MoveUpAlert | null;
  error: string | null;
  toast: string | null;
  hydrated: boolean;
  /** A franchise write has not committed yet. Not part of the save. */
  savePending: boolean;
  /** Another tab owns this franchise; this one may not change it. Not part of the save. */
  readOnly: boolean;
  readOnlyReason: ReadOnlyReason | null;
  /** The browser's answer to `navigator.storage.persist()`, once known. Not part of the save. */
  persistState: PersistState | null;

  bootstrap: () => Promise<void>;
  startNew: (opts: NewGameOptions) => Promise<void>;
  load: (id: string) => Promise<void>;
  remove: (id: string) => Promise<boolean>;
  /** List rows only; see `listSaves` for `onProgress`. */
  saves: (onProgress?: (rows: SaveSummary[]) => void) => Promise<SaveSummary[]>;
  /** Write the live franchise now (through the queue). */
  saveNow: () => Promise<void>;
  /** Take the franchise over from another tab, then reread it from disk. */
  takeOver: () => Promise<boolean>;
  /**
   * Swap the backup slot back in as the main save and open it. Works without
   * a loaded franchise (the crash screen). False when there is no backup or
   * another tab owns the franchise.
   */
  restorePrevious: (id?: string) => Promise<boolean>;
  /** Ask the browser to keep the saves (Settings). */
  requestPersist: () => Promise<void>;

  /**
   * False if the callback was blocked or failed; callers must retain unsaved edits.
   * The change is diffed into the decision ledger as the user's move; `cause`
   * records it as the game's instead (Auto-fix: the user asked, the game chose).
   */
  apply: (fn: (s: GameState) => string | void, opts?: ApplyOptions) => boolean;
  startSeason: (rev: number, plan?: GameState) => Promise<boolean>;
  advance: () => void;
  simTo: (target: SimTarget) => Promise<void>;
  simDraft: (mode: DraftNightMode, pace: DraftPace) => Promise<void>;
  dismissDraftAlert: () => void;
  cancelDraftRun: () => void;
  pushDraftTape: (item: DraftTapeItem) => void;
  setToast: (t: string | null) => void;
  setError: (e: string | null) => void;
}

// Always reconcile before publishing a roster, including intermediate draft
// and sim steps. Store the assignments on the same document queued for saving.
function publishedState(s: GameState) {
  if (s.economyVersion !== 2) reconcileClassMoves(s);
  // Upgrade playable saves prospectively. Never reprice their existing deals.
  s.economyVersion = 2;
  updatePortraits(s);
  return { ...s };
}

async function continueOffseason(
  set: (partial: Partial<Store>) => void,
  get: () => Store,
): Promise<void> {
  if (simActive) return;
  const s = get().state;
  if (!s) return;
  if (s.phase !== "offseason-tag" && s.phase !== "offseason-fa" && s.phase !== "offseason-draft") return;
  if (refuseReadOnly(set)) return;

  simActive = true;
  set({ simming: true, busy: true, simLabel: openingOffseasonLabel(s) });
  let closed = false;
  try {
    await yieldToPaint();
    const step = offseasonContinueStepper(s);
    let result = step();
    while (!result.done) {
      set({ state: publishedState(s), rev: get().rev + 1, simLabel: result.label });
      await yieldToPaint();
      result = step();
    }
    ensureJerseyNumbers(s);
    maybeRetireNumbersForHallOfFame(s);
    const message = result.message;
    set({
      state: publishedState(s),
      rev: get().rev + 1,
      toast: message ? message : null,
      error: null,
      busy: false,
      simming: false,
      simLabel: null,
    });
    closed = true;
    void queueSave(s);
  } catch (e) {
    // The state may be half-changed: keep the backup from before this run.
    pinBackup(s.id);
    set({
      state: publishedState(s),
      rev: get().rev + 1,
      error: e instanceof Error ? e.message : "Something went wrong.",
      busy: false,
      simming: false,
      simLabel: null,
    });
    closed = true;
  } finally {
    simActive = false;
    if (!closed) set({ simming: false, busy: false, simLabel: null });
  }
}

// Only a confirmed full run may restart. Reuse its last committed snapshot,
// including RNG and trade state. Never apply a marker to another pick or save.
function draftRunKey(s: GameState) {
  return "ggm:full-draft:" + s.id + ":" + s.season;
}

function resumeFullDraft(s: GameState) {
  if (s.phase !== "offseason-draft" || !s.draft || s.draft.complete) return;
  try {
    const marker = localStorage.getItem(draftRunKey(s));
    if (marker !== JSON.stringify([s.seed,s.draft.onClock,s.rngState])) return;
    localStorage.removeItem(draftRunKey(s));
  } catch { return; }
  void useGame.getState().simDraft("full","fast");
}

async function simDraftNight(
  set: (partial: Partial<Store>) => void,
  get: () => Store,
  mode: DraftNightMode,
  pace: DraftPace,
  resume?: () => DraftNightStep,
): Promise<void> {
  if (simActive) return;
  const s = get().state;
  if (!s?.draft || s.draft.complete) return;
  if (refuseReadOnly(set)) return;

  simActive = true;
  if (!resume) pausedDraft = null;
  set({ simming: true, busy: true, simLabel: "The draft is on the clock", draftAlert: null });
  let closed = false;
  const tape = () => get().draftTape;
  const remember = (events: DraftTapeItem[]) => {
    if (events.length === 0) return tape();
    return [...tape(), ...events].slice(-8);
  };
  try {
    if (pace === "instant") {
      const drained = drainDraftNight(s, mode);
      ensureJerseyNumbers(s);
      maybeRetireNumbersForHallOfFame(s);
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        toast: drained.message ? drained.message : null,
        error: null,
        busy: false,
        simming: false,
        simLabel: null,
        draftAlert: null,
        draftTape: drained.events.slice(-8),
      });
      closed = true;
      void queueSave(s);
      return;
    }

    if (mode === "full") {
      await saveQueue.flush();
      try { localStorage.setItem(draftRunKey(s),JSON.stringify([s.seed,s.draft.onClock,s.rngState])); }
      catch { /* Optional recovery storage may be disabled. */ }
    }
    await yieldToPaint();
    const step = resume ?? draftNightStepper(s, mode);
    while (true) {
      const alert = moveUpAlert(s, ignoredDraftAlerts);
      if (alert) {
        pausedDraft = { mode, pace, step };
        ensureJerseyNumbers(s);
        maybeRetireNumbersForHallOfFame(s);
        set({
          state: publishedState(s),
          rev: get().rev + 1,
          draftAlert: alert,
          busy: false,
          simming: false,
          simLabel: null,
          error: null,
        });
        closed = true;
        await queueSave(s);
        return;
      }
      const result = step();
      const nextTape = remember(result.events);
      if (result.done) {
        ensureJerseyNumbers(s);
        maybeRetireNumbersForHallOfFame(s);
        set({
          state: publishedState(s),
          rev: get().rev + 1,
          toast: result.message ? result.message : null,
          error: null,
          busy: false,
          simming: false,
          simLabel: null,
          draftAlert: null,
          draftTape: nextTape,
        });
        closed = true;
        await queueSave(s);
        return;
      }
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        simLabel: result.label,
        draftTape: nextTape,
      });
      await yieldForPace(pace);
    }
  } catch (e) {
    // The state may be half-changed: keep the backup from before this run.
    pinBackup(s.id);
    set({
      state: publishedState(s),
      rev: get().rev + 1,
      error: e instanceof Error ? e.message : "Something went wrong.",
      busy: false,
      simming: false,
      simLabel: null,
    });
    closed = true;
  } finally {
    if (mode === "full") {
      try { localStorage.removeItem(draftRunKey(s)); } catch { /* Storage disabled. */ }
    }
    simActive = false;
    if (!closed) set({ simming: false, busy: false, simLabel: null });
  }
}

export const useGame = create<Store>((set, get) => ({
  state: null,
  rev: 0,
  busy: false,
  simming: false,
  simLabel: null,
  draftTape: [],
  draftAlert: null,
  error: null,
  toast: null,
  hydrated: false,
  savePending: false,
  readOnly: false,
  readOnlyReason: null,
  persistState: null,

  async bootstrap() {
    try {
      const id = await lastSaveId();
      if (id) {
        const role = await tabLock().claim(id);
        const s = await loadGame(id);
        if (s) {
          rememberTabSave(id);
          set({ state: publishedState(s), rev: get().rev + 1, hydrated: true });
          if (role !== "readonly") resumeFullDraft(s);
          // An existing franchise from before this build was never asked for.
          void askPersistence(set, true);
          return;
        }
        tabLock().release();
        rememberTabSave(null);
        set({ error: "The last franchise is no longer available. Choose another save or import a backup." });
      }
      set({ hydrated: true });
    } catch (e) {
      set({ hydrated: true, error: e instanceof Error ? e.message : "Could not load saved games." });
    }
  },

  async startNew(opts) {
    if (simActive || get().busy) return;
    set({ busy: true, error: null });
    try {
      clearDraftSession();
      const s = newGame({...opts, economyVersion:2});
      // Yield between weeks so the browser can paint the progress state.
      for (const _week of simulatePriorSeason(s)) await new Promise(resolve => setTimeout(resolve, 0));
      updatePortraits(s);
      await createSave(s);
      backupPin = null;
      // A brand-new id: no other tab can hold it.
      await tabLock().claim(s.id);
      rememberTabSave(s.id);
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        busy: false,
        toast: "Franchise created",
        draftTape: [],
        draftAlert: null,
      });
      // The player has just committed to a franchise: the right moment to
      // ask the browser to keep it (Firefox shows a prompt; others decide).
      void askPersistence(set, false);
    } catch (e) {
      set({ busy: false, error: saveFailureMessage(e, "create") });
    }
  },

  async load(id) {
    if (get().busy || simActive) return;
    set({ busy: true, error: null });
    try {
      // Let the franchise on screen finish writing before switching away.
      await saveQueue.flush();
      const s = await loadGame(id);
      if (!s) throw new Error("That save could not be found.");
      clearDraftSession();
      backupPin = null;
      const role = await tabLock().claim(s.id);
      // Only remember it as the one to reopen. A full rewrite here would
      // roll the backup slot onto a copy of the same save.
      if (role !== "readonly") await setLastSaveId(s.id);
      rememberTabSave(s.id);
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        busy: false,
        toast: "Franchise loaded",
        draftTape: [],
        draftAlert: null,
      });
      if (role !== "readonly") resumeFullDraft(s);
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : "Could not load that save." });
    }
  },

  async remove(id) {
    if (get().busy || simActive || takingOver) {
      set({ error: "Wait for the current action to finish before deleting a franchise." });
      return false;
    }
    const active = get().state?.id === id;
    if (active && refuseReadOnly(set)) return false;
    set({ busy: true, error: null });
    try {
      if (active) {
        await saveQueue.flush();
        const owner = tabLock().status();
        if (owner.id !== id || owner.role !== "writer") {
          set({ error: READ_ONLY_MESSAGE });
          return false;
        }
        await deleteSave(id);
        if (get().state?.id === id) {
          rememberTabSave(null);
          tabLock().release();
          set({ state: null });
        }
      } else if (!await withDeleteLock(browserTabLockDeps().locks, id, () => deleteSave(id))) {
        set({ error: "This franchise is open in another tab. Close it there before deleting it. Nothing was deleted." });
        return false;
      }
      set({ rev: get().rev + 1 });
      return true;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "Could not delete that franchise." });
      return false;
    } finally {
      set({ busy: false });
    }
  },

  saves: (onProgress) => listSaves(onProgress),

  async saveNow() {
    if (simActive) { await saveQueue.flush(); return; }
    const s = get().state;
    if (s) await queueSave(s);
  },

  async takeOver() {
    if (simActive || get().busy) return false;
    const id = get().state?.id;
    if (!id) return false;
    set({ busy: true });
    takingOver = true;
    try {
      const role = await tabLock().takeOver();
      if (role !== "writer") {
        set({ busy: false, error: "Could not take the franchise over. Close the other tab and try again." });
        return false;
      }
      // The other tab may have moved on since this one opened: start from disk.
      const s = await loadGame(id);
      if (!s) {
        rememberTabSave(null);
        tabLock().release();
        set({ state: null });
        throw new Error("That franchise is no longer available. Choose another save or import a backup.");
      }
      clearDraftSession();
      backupPin = null;
      await setLastSaveId(id);
      rememberTabSave(id);
      const now = tabLock().status();
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        busy: false,
        error: null,
        readOnly: now.role === "readonly",
        readOnlyReason: now.role === "readonly" ? now.reason : null,
        toast: "This tab has the franchise now",
        draftTape: [],
        draftAlert: null,
      });
      return true;
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : "Could not take the franchise over." });
      return false;
    } finally {
      takingOver = false;
    }
  },

  async restorePrevious(idArg) {
    const id = idArg ?? get().state?.id ?? (await lastSaveId());
    if (!id) return false;
    if (simActive || get().busy) return false;
    simActive = true;
    set({busy:true});
    try {
      if (get().state?.id !== id) await tabLock().claim(id);
      if (refuseReadOnly(set)) return false;
      // No action may publish while the backup is replacing this franchise.
      await saveQueue.suspend();
      const restored = await restoreBackup(id);
      if (!restored) return false;
      backupPin = null;
      clearDraftSession();
      const s = await loadGame(id);
      if (s) {
        rememberTabSave(s.id);
        set({
          state: publishedState(s),
          rev: get().rev + 1,
          error: null,
          toast: "Previous save restored",
          draftTape: [],
          draftAlert: null,
        });
      }
      return true;
    } finally {
      saveQueue.resume();
      simActive = false;
      set({busy:false});
    }
  },

  async requestPersist() {
    await askPersistence(set, false);
  },

  apply(fn, opts) {
    if (simActive) return false;
    const current = get().state;
    if (!current) return false;
    if (refuseReadOnly(set)) return false;
    // Stage ordinary writes only while a game is in progress. A rejected
    // roster change must leave both the game and the save untouched.
    const game = !opts?.liveSnap && hasCalledGame(current) ? userNextGame(current) : undefined;
    const s = game ? structuredClone(current) : current;
    // Read-only snapshot for the decision ledger. No RNG, no writes.
    const before = opts?.record === false ? null : beginUserAction(s);
    let ok = false;
    try {
      const msg = fn(s);
      if (game && s.week === current.week && s.phase === current.phase &&
          liveKey(current,game.id) !== liveKey(s,game.id)) {
        set({toast:"Game in progress. Finish and record it in Play before changing the lineup, staff or game plan."});
        return false;
      }
      ok = true;
      endUserAction(s, before, true, opts?.cause);
      ensureJerseyNumbers(s);
      maybeRetireNumbersForHallOfFame(s);
      // Core mutates GameState in place for speed (a league is ~2,000 players,
      // so structural sharing per action would be wasteful). A shallow clone of
      // the root is enough to change identity, so `useGame(s => s.state)`
      // re-renders normally instead of every screen having to subscribe to a
      // revision counter and remember why.
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        toast: typeof msg === "string" && msg ? msg : null,
        error: null,
      });
      void queueSave(s);
      return true;
    } catch (e) {
      if (!ok) endUserAction(s, before, false);
      // The callback may have thrown half way: keep the backup from before it.
      pinBackup(s.id);
      set({ error: e instanceof Error ? e.message : "Something went wrong." });
      return false;
    }
  },

  // Cutdown and kickoff form one durable action. Until IndexedDB commits,
  // retain the last playable franchise and its backup, including on failure.
  async startSeason(rev, plan) {
    const live = get().state;
    if (!live || simActive || get().busy || refuseReadOnly(set)) return false;
    if (get().rev !== rev || (plan && plan.id !== live.id) ||
        (!startsSeasonFromCamp(live) && live.phase !== "preseason") ||
        isPendingForcedMove(live) || live.forcedMove?.retired) {
      set({error:"The franchise changed. Review the roster again."});
      return false;
    }
    simActive = true;
    set({busy:true, error:null, toast:null});
    try {
      await saveQueue.flush();
      if (get().state !== live || get().rev !== rev || refuseReadOnly(set)) return false;
      const next = structuredClone(plan ?? live);
      if (plan) endUserAction(next,beginUserAction(live),true,"cutdownplan");
      const message = startsSeasonFromCamp(next) ? advanceHubOffseason(next) : advanceSeason(next);
      if (next.phase === live.phase) {
        set({error:message || "The season could not start."});
        return false;
      }
      ensureJerseyNumbers(next);
      maybeRetireNumbersForHallOfFame(next);
      const ready = publishedState(next);
      if (!await saveQueue.commit(ready)) {
        if (!get().error) set({error:"The season start was not saved. Try again from camp."});
        return false;
      }
      // The committed copy is authoritative for this franchise, even if
      // a UI refresh changed the revision while IndexedDB was writing.
      if (get().state?.id !== live.id) return false;
      set({state:ready,rev:get().rev+1,toast:message || null,error:null});
      return true;
    } catch (e) {
      set({error:e instanceof Error ? e.message : "Could not start the season."});
      return false;
    } finally {
      simActive = false;
      set({busy:false});
    }
  },

  advance() {
    const live = get().state;
    if (live && (startsSeasonFromCamp(live) || live.phase === "preseason") &&
        !isPendingForcedMove(live) && !live.forcedMove?.retired) {
      void get().startSeason(get().rev);
      return;
    }
    if (
      live &&
      !simActive &&
      !isPendingForcedMove(live) &&
      !live.forcedMove?.retired &&
      (live.phase === "offseason-tag" || live.phase === "offseason-fa" || live.phase === "offseason-draft")
    ) {
      void continueOffseason(set, get);
      return;
    }
    get().apply((s) => {
      if (isPendingForcedMove(s)) {
        return "The owner has ended your time here. Take an open chair or retire the save.";
      }
      if (s.forcedMove?.retired) return "You retired from the chair. The save remains.";
      if (s.phase.startsWith("offseason")) return advanceHubOffseason(s);
      return advanceSeason(s);
    }, { record: false });
  },

  async simTo(target) {
    if (simActive) return;
    const s = get().state;
    if (!s) return;
    if (refuseReadOnly(set)) return;
    if (isPendingForcedMove(s) || s.forcedMove?.retired) {
      get().apply((st) => {
        if (isPendingForcedMove(st)) {
          return "The owner has ended your time here. Take an open chair or retire the save.";
        }
        return "You retired from the chair. The save remains.";
      });
      return;
    }

    simActive = true;
    set({ simming: true, busy: true, simLabel: null });
    let closed = false;
    try {
      await yieldToPaint();
      const step = simToStepper(s, target);
      let result = step();
      while (!result.done) {
        set({ state: publishedState(s), rev: get().rev + 1 });
        await yieldToPaint();
        result = step();
      }
      ensureJerseyNumbers(s);
      maybeRetireNumbersForHallOfFame(s);
      const message = result.message;
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        toast: message ? message : null,
        error: null,
        busy: false,
        simming: false,
        simLabel: null,
      });
      closed = true;
      void queueSave(s);
    } catch (e) {
      // The state may be half-changed: keep the backup from before this run.
      pinBackup(s.id);
      set({
        state: publishedState(s),
        rev: get().rev + 1,
        error: e instanceof Error ? e.message : "Something went wrong.",
        busy: false,
        simming: false,
        simLabel: null,
      });
      closed = true;
    } finally {
      simActive = false;
      if (!closed) set({ simming: false, busy: false, simLabel: null });
    }
  },

  async simDraft(mode, pace) {
    await simDraftNight(set, get, mode, pace);
  },

  dismissDraftAlert() {
    const alert = get().draftAlert;
    if (alert) ignoredDraftAlerts.add(moveUpAlertKey(alert.season, alert.playerId));
    const run = pausedDraft;
    pausedDraft = null;
    set({ draftAlert: null });
    if (run) void simDraftNight(set, get, run.mode, run.pace, run.step);
  },

  cancelDraftRun() {
    if (simActive) return;
    pausedDraft = null;
    set({ draftAlert: null, simming: false, busy: false, simLabel: null });
  },

  pushDraftTape(item) {
    set({ draftTape: [...get().draftTape, item].slice(-8) });
  },

  setToast: (t) => set({ toast: t }),
  setError: (e) => set({ error: e }),
}));

/** Convenience: the loaded state, or throw-free null. */
export function useStateOrNull(): GameState | null {
  return useGame((s) => s.state);
}
