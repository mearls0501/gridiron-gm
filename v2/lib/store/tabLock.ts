/**
 * One writer per franchise across browser tabs.
 *
 * Two tabs on the same franchise used to save over each other: whichever
 * wrote last won, and the other tab's moves were silently gone. Now the
 * first tab to open a franchise holds a Web Lock named after it
 * (`navigator.locks`, in every browser this game supports). A second tab
 * that finds the lock taken opens the franchise read-only and says so.
 *
 * "Take over here" first sends a BroadcastChannel message: the old tab stops
 * accepting moves at once and answers when its last pending write has
 * committed. The new tab waits for that answer (or a short timeout, if the
 * old tab is frozen) and then steals the lock; the browser hands it over
 * atomically, the old holder's lock request rejects and that tab stays
 * read-only. Only then does the new tab read the save from disk, so it
 * starts from the newest copy.
 *
 * A browser without Web Locks gets the old behaviour (every tab writes).
 * Every supported browser has them (Safari 15.4+, Firefox 96+, Chrome 69+),
 * so there is no localStorage heartbeat fallback to keep alive.
 */

export type TabRole = "none" | "writer" | "readonly";
/** Why a tab is read-only. */
export type ReadOnlyReason = "open-elsewhere" | "taken-over";

export interface TabLockStatus {
  id: string | null;
  role: TabRole;
  reason: ReadOnlyReason | null;
}

/** The slice of `LockManager` this uses. */
export interface LocksLike {
  request(
    name: string,
    options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown>;
}

/** The slice of `BroadcastChannel` this uses. */
export interface ChannelLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  close(): void;
}

export interface TabLockDeps {
  locks?: LocksLike | null;
  channel?: ((name: string) => ChannelLike) | null;
  /** Called whenever the status changes. */
  onChange?: (status: TabLockStatus) => void;
  /** Resolves once this tab has no write in flight. Used when another tab takes over. */
  drain?: () => Promise<void>;
  /** How long a takeover waits for the old tab to confirm. */
  handoffMs?: number;
}

export interface TabLock {
  status: () => TabLockStatus;
  /** Writes are allowed: this tab holds the lock, or locks are unavailable. */
  canWrite: () => boolean;
  /** Open `id` here. Resolves with this tab's role for it. */
  claim: (id: string) => Promise<TabRole>;
  /** Steal the lock for the franchise this tab has open. */
  takeOver: () => Promise<TabRole>;
  /** Let go of the franchise (another franchise opened, or the tab is closing). */
  release: () => void;
}

const CHANNEL = "gridiron-gm-tabs";
export const lockName = (id: string) => `gridiron-gm:franchise:${id}`;

/** A temporary delete lock must not give up the franchise on screen. */
export async function withDeleteLock(
  locks: LocksLike | null | undefined, id: string, remove: () => Promise<void>,
): Promise<boolean> {
  if (!locks) throw new Error("Open this franchise before deleting it. This browser cannot check other tabs.");
  let removed = false;
  await locks.request(lockName(id), { ifAvailable: true }, async lock => {
    if (!lock) return;
    await remove();
    removed = true;
  });
  return removed;
}

type Message =
  | { type: "takeover"; id: string; from: string }
  | { type: "released"; id: string; to: string };

export function browserTabLockDeps(): Pick<TabLockDeps, "locks" | "channel"> {
  if (typeof navigator === "undefined") return { locks: null, channel: null };
  const locks = (navigator as Navigator & { locks?: LocksLike }).locks ?? null;
  const channel =
    typeof BroadcastChannel === "function" ? (name: string) => new BroadcastChannel(name) as unknown as ChannelLike : null;
  return { locks, channel };
}

export function createTabLock(deps: TabLockDeps): TabLock {
  const locks = deps.locks ?? null;
  const tabId = `tab-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  let status: TabLockStatus = { id: null, role: "none", reason: null };
  /** Bumped on every claim/release so a stale lock callback cannot change the status. */
  let generation = 0;
  let releaseHeld: (() => void) | null = null;
  const handoffWaiters = new Map<string, () => void>();

  let channel: ChannelLike | null = null;
  try {
    channel = deps.channel ? deps.channel(CHANNEL) : null;
  } catch {
    channel = null;
  }

  const set = (next: TabLockStatus) => {
    if (next.id === status.id && next.role === status.role && next.reason === status.reason) return;
    status = next;
    deps.onChange?.(status);
  };

  const dropHeld = () => {
    const release = releaseHeld;
    releaseHeld = null;
    release?.();
  };

  if (channel) {
    channel.onmessage = (event) => {
      const msg = event.data as Message;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "takeover" && msg.id === status.id && msg.from !== tabId) {
        // Stop taking moves now, before the lock itself moves.
        const wasWriter = status.role === "writer";
        generation++;
        set({ id: status.id, role: "readonly", reason: "taken-over" });
        const answer = () => channel?.postMessage({ type: "released", id: msg.id, to: msg.from } satisfies Message);
        if (wasWriter && deps.drain) void deps.drain().then(answer, answer);
        else if (wasWriter) answer();
      } else if (msg.type === "released" && msg.to === tabId) {
        handoffWaiters.get(msg.id)?.();
      }
    };
  }

  /**
   * Ask for the lock. `steal` takes it from whoever holds it. Resolves true
   * once held, false if someone else has it (only without `steal`).
   */
  const acquire = (id: string, steal: boolean): Promise<boolean> => {
    if (!locks) return Promise.resolve(true);
    const gen = ++generation;
    return new Promise<boolean>((resolveAcquired) => {
      let answered = false;
      const options = steal ? { steal: true } : { ifAvailable: true };
      locks
        .request(lockName(id), options, (lock) => {
          answered = true;
          if (!lock) {
            resolveAcquired(false);
            return undefined;
          }
          if (gen !== generation) {
            // Superseded while waiting; let it go at once.
            resolveAcquired(false);
            return undefined;
          }
          resolveAcquired(true);
          return new Promise<void>((resolveHeld) => {
            releaseHeld = resolveHeld;
          });
        })
        .catch(() => {
          // Stolen by another tab (AbortError), or the request failed.
          if (!answered) {
            resolveAcquired(false);
            return;
          }
          if (gen === generation && status.id === id) {
            releaseHeld = null;
            set({ id, role: "readonly", reason: "taken-over" });
          }
        });
    });
  };

  const lock: TabLock = {
    status: () => status,
    canWrite: () => !locks || status.role !== "readonly",
    async claim(id) {
      if (status.id === id && status.role === "writer") return "writer";
      dropHeld();
      const got = await acquire(id, false);
      set(got ? { id, role: "writer", reason: null } : { id, role: "readonly", reason: "open-elsewhere" });
      return status.role;
    },
    async takeOver() {
      const id = status.id;
      if (!id) return status.role;
      if (status.role === "writer") return "writer";
      const handoffMs = deps.handoffMs ?? 1500;
      const handedOff = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, handoffMs);
        handoffWaiters.set(id, () => {
          clearTimeout(timer);
          resolve();
        });
      });
      // Tell the holder first and wait until it has drained (or the timeout),
      // then steal: its last write commits before this tab reads the save.
      if (channel) {
        channel.postMessage({ type: "takeover", id, from: tabId } satisfies Message);
        await handedOff;
      }
      handoffWaiters.delete(id);
      const got = await acquire(id, true);
      if (got && status.id === id) set({ id, role: "writer", reason: null });
      return status.role;
    },
    release() {
      generation++;
      dropHeld();
      set({ id: null, role: "none", reason: null });
    },
  };
  return lock;
}
