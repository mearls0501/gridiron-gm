"use client";

import { useEffect } from "react";
import { flushSaves, savePending, useGame } from "@/lib/store/game";

/**
 * Keeps the last action from being lost when the tab goes away.
 *
 * - While a write is pending (and only then), `beforeunload` asks the browser
 *   to confirm leaving. Firefox aborts an uncommitted IndexedDB write on
 *   unload; the prompt holds the page open long enough for it to commit. With
 *   nothing pending there is no listener at all, so navigation stays smooth
 *   and the page stays eligible for the back/forward cache.
 * - `visibilitychange` → hidden and `pagehide` flush the queue: a write
 *   waiting behind the running one goes straight after it.
 * - `<html data-save-pending>` mirrors the state for tests and debugging.
 */
export function useSaveGuard(): void {
  useEffect(() => {
    const root = document.documentElement;
    const warn = (e: BeforeUnloadEvent) => {
      if (!savePending()) return;
      e.preventDefault();
      // Older Chrome and Safari still need returnValue set.
      e.returnValue = "";
    };
    // Subscribe synchronously so a reload in the same turn is covered.
    const sync = (pending: boolean) => {
      if (pending) {
        root.dataset.savePending = "1";
        window.addEventListener("beforeunload", warn);
      } else {
        delete root.dataset.savePending;
        window.removeEventListener("beforeunload", warn);
      }
    };
    sync(savePending());
    const unsubscribe = useGame.subscribe((next, prev) => {
      if (next.savePending !== prev.savePending) sync(next.savePending);
    });
    return () => { unsubscribe(); sync(false); };
  }, []);

  useEffect(() => {
    const flush = () => {
      if (savePending()) void flushSaves();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, []);
}

/**
 * Shown while another tab owns the franchise. Every action that would be
 * refused here is disabled (`Button writes`), and the phase action is
 * replaced by the same take-over prompt (playtest 3 m7).
 */
export function ReadOnlyBanner() {
  const readOnly = useGame((s) => s.readOnly);
  const reason = useGame((s) => s.readOnlyReason);
  const busy = useGame((s) => s.busy);
  const takeOver = useGame((s) => s.takeOver);
  if (!readOnly) return null;
  return (
    <div
      role="alert"
      data-read-only
      className="border-b border-[var(--color-line)] bg-[var(--color-surface-2)]"
    >
      <div className="max-w-[1400px] mx-auto px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <span className="flex-1 min-w-[14rem]">
          <span className="font-medium" data-read-only-question>
            {reason === "taken-over"
              ? "Another tab took this franchise over. Take over here?"
              : "This franchise is open in another tab. Take over here?"}
          </span>{" "}
          <span className="text-[var(--color-muted)]">
            Until you do, this tab is read-only and its actions are switched off, so the two tabs cannot overwrite each other.
          </span>
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void takeOver()}
          className="border rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer border-[var(--color-accent)] text-[var(--color-text)] bg-[var(--color-accent-dim)] disabled:opacity-60"
        >
          {busy ? "Taking over…" : "Take over here"}
        </button>
      </div>
    </div>
  );
}
