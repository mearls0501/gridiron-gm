/**
 * Pending-write tracking for the franchise save.
 *
 * Every save used to be fire-and-forget (`void saveGame(s)`). Nothing knew a
 * write was still in flight, so a reload or tab close straight after an
 * action could cut it off: Firefox aborts an IndexedDB transaction that has
 * not committed when the page unloads, and the franchise came back one week
 * earlier.
 *
 * The queue runs one write at a time. A save requested while one is running
 * replaces any save already waiting (the game state is one document, so the
 * latest request covers every earlier one) and starts as soon as the running
 * write commits. `pending()` is true from the request until the last write
 * has committed or failed; the page uses it to warn before unload, and only
 * then.
 *
 * No timers and no clock: a write starts as soon as it can.
 */

export interface SaveQueueOptions<T> {
  /** Performs one durable write. Resolves when it has committed. */
  write: (value: T) => Promise<void>;
  /** Checked before each write starts. False drops the write (another tab owns the save). */
  canWrite?: () => boolean;
  /** A write failed. The queue carries on with the next request. */
  onError?: (err: unknown) => void;
  /** A write was dropped because `canWrite` said no. */
  onBlocked?: () => void;
  /** Called whenever `pending()` changes. */
  onPendingChange?: (pending: boolean) => void;
}

export interface SaveQueue<T> {
  /** Ask for `value` to be written. Resolves when that write (or a later one covering it) settles. */
  request: (value: T) => Promise<void>;
  /** True only when this exact value committed, never on failure or coalescing. */
  commit: (value: T) => Promise<boolean>;
  /** True while a write is running or waiting. */
  pending: () => boolean;
  /**
   * Resolves once nothing is pending, including a write requested while it
   * waits. There is no debounce to cut short: a waiting write starts the
   * moment the running one commits.
   */
  flush: () => Promise<void>;
  /**
   * Drop the waiting write and refuse new ones until `resume()`. Resolves
   * when the running write has settled. A restore uses it so no write from
   * the state on screen lands on top of the restored copy.
   */
  suspend: () => Promise<void>;
  resume: () => void;
}

export function createSaveQueue<T>(opts: SaveQueueOptions<T>): SaveQueue<T> {
  let running: Promise<void> | null = null;
  let waiting: { value: T; settle: Array<(ok: boolean) => void> } | null = null;
  let suspended = false;
  let wasPending = false;

  const pending = () => running !== null || waiting !== null;
  const notify = () => {
    const now = pending();
    if (now === wasPending) return;
    wasPending = now;
    opts.onPendingChange?.(now);
  };

  const start = (value: T, settle: Array<(ok: boolean) => void>) => {
    if (opts.canWrite && !opts.canWrite()) {
      opts.onBlocked?.();
      for (const done of settle) done(false);
      return;
    }
    let attempt: Promise<void>;
    try {
      attempt = opts.write(value);
    } catch (err) {
      attempt = Promise.reject(err);
    }
    running = attempt
      .then(
        () => true,
        (err) => {
          opts.onError?.(err);
          return false;
        },
      )
      .then((ok) => {
        running = null;
        settle.forEach((done,i) => done(ok && i === settle.length-1));
        const next = waiting;
        waiting = null;
        if (next && !suspended) start(next.value, next.settle);
        else if (next) for (const done of next.settle) done(false);
        notify();
      });
  };

  const commit = (value: T): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      if (suspended) {
        resolve(false);
        return;
      }
      if (running) {
        const settle = waiting ? [...waiting.settle, resolve] : [resolve];
        waiting = { value, settle };
      } else {
        start(value, [resolve]);
      }
      notify();
    });

  const idle = async (): Promise<void> => {
    while (running) await running;
  };

  return {
    request: async value => { await commit(value); },
    commit,
    pending,
    flush: idle,
    async suspend() {
      suspended = true;
      const dropped = waiting;
      waiting = null;
      if (dropped) for (const done of dropped.settle) done(false);
      notify();
      await idle();
    },
    resume() {
      suspended = false;
    },
  };
}
