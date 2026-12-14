/**
 * Persistent storage for the save database.
 *
 * By default a browser may evict a site's storage under disk pressure, and
 * Safari deletes script-written storage after seven days without a visit.
 * `navigator.storage.persist()` asks the browser to keep it. Chrome decides
 * silently (usually yes for a site the player uses), Firefox asks the player,
 * Safari grants it for a home-screen app. A refusal changes nothing else:
 * the game keeps saving, and Settings says the browser may clear the saves
 * so an exported file matters more.
 */

export type PersistState =
  /** The browser has agreed to keep the saves. */
  | "persisted"
  /** Best effort: the browser may clear the saves (refused, or not asked yet). */
  | "best-effort"
  /** This browser has no StorageManager (or it threw). */
  | "unsupported";

/** The slice of `StorageManager` this uses. */
export interface StorageLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export function browserStorage(): StorageLike | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as Navigator & { storage?: StorageLike }).storage ?? null;
}

/** Where storage stands now, without asking the player anything. */
export async function persistenceState(storage: StorageLike | null = browserStorage()): Promise<PersistState> {
  if (!storage || typeof storage.persisted !== "function") return "unsupported";
  try {
    return (await storage.persisted()) ? "persisted" : "best-effort";
  } catch {
    return "unsupported";
  }
}

/**
 * Ask the browser to keep the saves. Never throws and never blocks play:
 * a refusal, a dismissed prompt or a missing API all resolve to a state.
 * Already-persisted storage is not asked again (Firefox would prompt).
 */
export async function requestPersistence(storage: StorageLike | null = browserStorage()): Promise<PersistState> {
  const now = await persistenceState(storage);
  if (now !== "best-effort") {
    if (now === "unsupported" && storage && typeof storage.persist === "function") {
      try {
        return (await storage.persist()) ? "persisted" : "best-effort";
      } catch {
        return "unsupported";
      }
    }
    return now;
  }
  if (!storage || typeof storage.persist !== "function") return "best-effort";
  try {
    return (await storage.persist()) ? "persisted" : "best-effort";
  } catch {
    return "best-effort";
  }
}

/** Settings copy for each state. */
export function persistenceLabel(state: PersistState | null): string {
  switch (state) {
    case "persisted":
      return "Kept: the browser will not clear saves on its own";
    case "best-effort":
      return "Not guaranteed: the browser may clear saves when space runs low or after a long break";
    case "unsupported":
      return "Unknown: this browser does not say";
    default:
      return "Checking…";
  }
}
