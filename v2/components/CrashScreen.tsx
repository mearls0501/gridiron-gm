"use client";

import { useEffect, useState } from "react";
import { READ_ONLY_HINT, useCanWrite, useGame } from "@/lib/store/game";
import {
  downloadBugReport,
  exportRawLastSave,
  forgetLastSave,
  lastSaveId,
  readBackupSummary,
  type BackupSummary,
} from "@/lib/store/save";
import { describeBackup } from "./backupLabel";
import { buildLabel, recordError } from "@/lib/view/bugReport";

/**
 * What a render crash shows instead of a blank page. Used by `app/error.tsx`
 * (a screen threw; the nav still works) and `app/global-error.tsx` (the
 * shell itself threw).
 *
 * Every action reads the stored save directly, so it works even when the
 * loaded franchise is the thing that is broken. Nothing is deleted.
 */
export function CrashScreen({ error, reset }: { error: Error & { digest?: string }; reset?: () => void }) {
  const [status, setStatus] = useState<string | null>(null);
  const canWrite = useCanWrite();
  /** The backup offered for restore, once the player has asked for it. */
  const [backup, setBackup] = useState<BackupSummary | null>(null);

  useEffect(() => {
    recordError("boundary", [error], typeof window === "undefined" ? "" : window.location.pathname);
  }, [error]);

  const run = (label: string, fn: () => Promise<unknown>) => {
    setStatus(`${label}…`);
    fn().then(
      (result) => setStatus(result === false ? "No saved franchise was found in this browser." : null),
      (e) => setStatus(e instanceof Error ? e.message : "That did not work."),
    );
  };

  const btn =
    "border rounded-lg px-3.5 py-1.5 text-sm cursor-pointer transition-colors border-[var(--color-line)] bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] text-[var(--color-text)] disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div role="alert" className="max-w-xl mx-auto my-12 px-4">
      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-5 space-y-4">
        <div>
          <h1 className="text-lg font-semibold">Something went wrong on this screen</h1>
          <p className="text-sm text-[var(--color-muted)] mt-1">
            Your franchise is still saved in this browser. Nothing has been deleted. Export a copy first, then try again.
          </p>
        </div>
        <pre className="text-xs whitespace-pre-wrap break-words bg-[var(--color-surface-2)] rounded-lg p-3 text-[var(--color-bad)]">
          {error.message || "Unknown error"}
          {error.digest ? `\n(digest ${error.digest})` : ""}
        </pre>
        <div className="flex flex-wrap gap-2">
          {reset && (
            <button type="button" className={btn} onClick={() => reset()}>
              Try Again
            </button>
          )}
          <button type="button" className={btn} onClick={() => run("Exporting", exportRawLastSave)}>
            Export Save File
          </button>
          <button
            type="button"
            className={btn}
            onClick={() => run("Building the report", () => downloadBugReport(useGame.getState().state))}
          >
            Download Bug Report
          </button>
          <button
            type="button"
            className={btn}
            onClick={() =>
              run("Looking for the previous save", async () => {
                const id = useGame.getState().state?.id ?? (await lastSaveId());
                const found = id ? await readBackupSummary(id) : null;
                if (!found) throw new Error("There is no previous save for this franchise.");
                setBackup(found);
              })
            }
          >
            Restore Previous Save
          </button>
          <button
            type="button"
            className={btn}
            onClick={() =>
              run("Opening the franchise list", async () => {
                await forgetLastSave();
                window.location.assign("/");
              })
            }
          >
            Open a Different Franchise
          </button>
        </div>
        {backup && (
          <div className="rounded-lg border border-[var(--color-line)] p-3 space-y-2" data-restore-confirm>
            <p className="text-sm">
              Go back to the save from {describeBackup(backup)}? The save that crashed becomes the backup, so you can undo this.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className={btn}
                disabled={!canWrite}
                title={canWrite ? undefined : READ_ONLY_HINT}
                onClick={() =>
                  run("Restoring", async () => {
                    const ok = await useGame.getState().restorePrevious(backup.id);
                    if (!ok) {
                      throw new Error(
                        useGame.getState().readOnly
                          ? "This franchise is open in another tab. Restore it from there."
                          : "There is no previous save for this franchise.",
                      );
                    }
                    // Start clean from the restored copy.
                    window.location.assign("/");
                  })
                }
              >
                Restore It
              </button>
              <button type="button" className={btn} onClick={() => setBackup(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {status && <p className="text-xs text-[var(--color-muted)]" role="status">{status}</p>}
        <p className="text-xs text-[var(--color-faint)]">
          The bug report holds this save, the game version and the recent errors. It stays on your device until you send it.
          Build {buildLabel()}.
        </p>
      </div>
    </div>
  );
}
