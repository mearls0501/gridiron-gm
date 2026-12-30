"use client";

import { changeCareerRules } from "@/lib/core/difficultyHistory";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { READ_ONLY_HINT, useGame } from "@/lib/store/game";
import { Button, Card, TeamMark } from "@/components/ui";
import { phaseHeading } from "@/lib/view/leagueYear";
import { downloadBugReport, exportSave, readBackupSummary, type BackupSummary } from "@/lib/store/save";
import { persistenceLabel, persistenceState } from "@/lib/store/persist";
import { describeBackup } from "@/components/backupLabel";
import { buildLabel } from "@/lib/view/bugReport";
import { encodeSave } from "@/lib/store/codec";
import { CareerDifficulty } from "@/components/DifficultyPanel";
import { commissioner } from "@/lib/core/difficulty";
import { defaultSettings } from "@/lib/core/types";
import { BETA_PAGE, BUG_REPORT_URL, PRIVACY_NOTE, PRIVACY_PAGE } from "@/lib/view/betaNotes";
import { markGuideStep } from "@/lib/view/guideProgress";

export default function SettingsPage() {
  const router = useRouter();
  const { state, apply, remove, persistState, requestPersist, restorePrevious, readOnly } = useGame();
  const [name, setName] = useState(state?.name ?? "");
  useEffect(() => {
    setName(state?.name ?? "");
    setConfirming(false);
  }, [state?.id, state?.name, readOnly]);
  const [versions,setVersions] = useState<string[]>([]);
  useEffect(() => {
    try { setVersions(JSON.parse(localStorage.getItem("ggm:versions:" + state?.id) ?? "[]")); }
    catch { setVersions([]); }
  },[state?.id]);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState("");
  const [reporting, setReporting] = useState(false);
  const [backup, setBackup] = useState<BackupSummary | null | "none" | "loading">(null);
  const [restoring, setRestoring] = useState(false);

  // Read where storage stands without prompting; asking is the button below.
  useEffect(() => {
    if (persistState) return;
    let dead = false;
    void persistenceState().then((st) => {
      if (!dead && !useGame.getState().persistState) useGame.setState({ persistState: st });
    });
    return () => {
      dead = true;
    };
  }, [persistState]);

  // Measured from the encoded (on-disk) form, which is what IndexedDB stores.
  const sizeMb = useMemo(() => {
    if (!state) return null;
    try {
      return JSON.stringify(encodeSave(state)).length / (1024 * 1024);
    } catch {
      return null;
    }
  }, [state]);

  if (!state) return null;
  const team = state.teams[state.userTeamId];
  const dirty = name.trim() !== state.name && name.trim().length > 0;
  const settings = state.settings ?? defaultSettings();

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="sr-only">Settings</h1>
      <Card title="Franchise" subtitle="How this save appears on the saves screen.">
        <div className="flex items-center gap-3 mb-4">
          <TeamMark team={team} size={40} />
          <div>
            <div className="text-sm font-semibold">
              {state.name} · {team.city} {team.name}
            </div>
            <div className="text-xs text-[var(--color-muted)]">
              {phaseHeading(state.season, state.phase)}
            </div>
          </div>
        </div>
        <label className="block">
          <span className="text-xs text-[var(--color-muted)]">Franchise name</span>
          <div className="mt-1 flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              className="flex-1 bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
            />
            <Button writes
              variant="primary"
              disabled={!dirty}
              onClick={() =>
                apply((s) => {
                  s.name = name.trim();
                  return "Franchise renamed";
                })
              }
            >
              Rename
            </Button>
          </div>
        </label>
      </Card>

      <CareerDifficulty key={state.id} state={state} />

      <Card
        title="This League"
        subtitle="Identifying numbers for this save. The seed reproduces the entire league — include it when reporting a bug."
        padded={false}
      >
        <div className="divide-y divide-[var(--color-line-soft)] text-sm">
          {(
            [
              ["League seed", String(state.seed)],
              ["Season", phaseHeading(state.season, state.phase, " · ")],
              ["Created", new Date(state.createdAt).toLocaleDateString()],
              ["Last saved", new Date(state.updatedAt).toLocaleString()],
              ["Save size", sizeMb == null ? "—" : `${sizeMb.toFixed(1)} MB on disk`],
              ["Game version", buildLabel()],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex items-center justify-between px-4 py-2.5">
              <span className="text-xs text-[var(--color-muted)]">{label}</span>
              <span className="tnum text-xs">{value}</span>
            </div>
          ))}
        </div>
      </Card>

      <details className="text-sm">
        <summary className="cursor-pointer">Version history for this save on this device</summary>
        {versions.map((line,i)=><p key={i}>{line}</p>)}
      </details>
      <Card
        title="Gameplay"
        subtitle="Choose job security and when to pause a simulation."
      >
        <div className="space-y-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={!!settings.balanceTravel} disabled={readOnly}
              onChange={e => {
                const balanceTravel = e.target.checked;
                apply(s => { s.settings = { ...(s.settings ?? defaultSettings()), balanceTravel }; });
              }} />
            <span className="text-sm">Reduce long stretches at home or on the road when the next schedule is generated</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={!commissioner(state) && settings.firingEnabled}
              disabled={readOnly || commissioner(state)}
              title={readOnly ? READ_ONLY_HINT : undefined}
              onChange={(e) => {
                const on = e.target.checked;
                apply((s) => {
                  changeCareerRules(s, { firingEnabled: on });
                  return on ? "GM firing enabled" : "Job Security: Guaranteed";
                });
              }}
              className="accent-[var(--color-accent)]"
            />
            <span className="text-sm">The owner can fire you{commissioner(state) && " (disabled in Commissioner Mode)"}</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.pauseOnStartingQb !== false}
              disabled={readOnly}
              title={readOnly ? READ_ONLY_HINT : undefined}
              onChange={(e) => {
                const on = e.target.checked;
                apply((s) => {
                  s.settings = { ...(s.settings ?? defaultSettings()), pauseOnStartingQb: on };
                  return on
                    ? "Sim stops if your starting quarterback is out 8 or more weeks"
                    : "Sim runs to the stop you pick";
                });
              }}
              className="accent-[var(--color-accent)]"
            />
            <span className="text-sm">Stop when your starting quarterback is out 8 or more weeks</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.pauseOnStarterHoldout === true}
              disabled={readOnly}
              title={readOnly ? READ_ONLY_HINT : undefined}
              onChange={(e) => {
                const on = e.target.checked;
                apply((s) => {
                  s.settings = { ...(s.settings ?? defaultSettings()), pauseOnStarterHoldout: on };
                  return on
                    ? "Sim stops when a starter begins a holdout"
                    : "Sim runs through new holdouts";
                });
              }}
              className="accent-[var(--color-accent)]"
            />
            <span className="text-sm">Stop when one of your starters begins a holdout</span>
          </label>
          <p className="text-xs text-[var(--color-muted)]">
            Only new starter holdouts pause the sim. Existing holdouts remain on the Hub.
          </p>
          <p className="text-xs text-[var(--color-muted)]">
            Sim on the Hub runs to the stop you pick. A trade call or any other injury does not end it early.
          </p>
        </div>
      </Card>

      <Card
        title="Help"
        subtitle="Plain definitions for the cap, contract, roster and draft terms the game uses."
      >
        <Link href="/glossary" className="text-sm text-[var(--color-info)] hover:underline" data-glossary-link>
          Open the glossary →
        </Link>
      </Card>

      <div id="save-data" className="scroll-mt-20">
      <Card
        title="Save Data"
        subtitle="Saves live in this browser and write automatically after every action. Export a file to keep a backup or move devices."
      >
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { exportSave(state); markGuideStep(state.id, "backup"); }}>
            Export Save File
          </Button>
          <Button variant="ghost" onClick={() => router.push("/saves")}>
            Manage Saves
          </Button>
        </div>
        <div className="mt-4 space-y-1" data-storage-state={persistState ?? "checking"}>
          <div className="text-xs text-[var(--color-muted)]">Browser storage</div>
          <div className="text-sm">{persistenceLabel(persistState)}</div>
          {persistState === "best-effort" && (
            <div className="pt-1 space-y-1">
              <Button variant="ghost" onClick={() => void requestPersist()}>
                Ask the Browser to Keep Saves
              </Button>
              <p className="text-xs text-[var(--color-muted)]">
                Some browsers ask you; others decide on their own (Safari keeps storage for an app added to the home screen).
                If it says no, keep exporting a save file now and then.
              </p>
            </div>
          )}
        </div>
        <div className="mt-4 space-y-2">
          <div className="text-xs text-[var(--color-muted)]">Previous save</div>
          <p className="text-xs text-[var(--color-muted)]">
            Every save keeps the copy it replaced. If something went wrong in your last move, you can go back one save.
          </p>
          {backup === null || backup === "loading" ? (
            <Button
              variant="ghost"
              disabled={backup === "loading" || readOnly}
              onClick={() => {
                setBackup("loading");
                readBackupSummary(state.id).then(
                  (b) => setBackup(b ?? "none"),
                  () => setBackup("none"),
                );
              }}
            >
              Restore Previous Save…
            </Button>
          ) : backup === "none" ? (
            <p className="text-sm">There is no earlier save for this franchise yet.</p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm">
                Go back to the save from {describeBackup(backup)}? The current save becomes the backup, so you can undo this.
              </p>
              <div className="flex gap-2">
                <Button writes
                  variant="danger"
                  disabled={restoring}
                  onClick={() => {
                    setRestoring(true);
                    void restorePrevious(state.id)
                      .then((ok) => {
                        if (ok) setName(useGame.getState().state?.name ?? "");
                        else useGame.getState().setError("There was no previous save to restore.");
                      })
                      .finally(() => {
                        setRestoring(false);
                        setBackup(null);
                      });
                  }}
                >
                  {restoring ? "Restoring…" : "Restore It"}
                </Button>
                <Button variant="ghost" disabled={restoring} onClick={() => setBackup(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
      </div>

      <Card
        title="Report a Problem"
        subtitle="Downloads one file with this save, the game version, your browser and the last errors the game logged. Nothing is sent anywhere; attach the file to your bug report."
      >
        <label className="block">
          <span className="text-xs text-[var(--color-muted)]">What happened? (optional, goes in the file)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={4000}
            className="mt-1 w-full bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
          />
        </label>
        <div className="mt-2">
          <Button
            disabled={reporting}
            onClick={() => {
              setReporting(true);
              void downloadBugReport(state, note)
                .catch((e) =>
                  useGame.getState().setError(e instanceof Error ? e.message : "Could not build the report.")
                )
                .finally(() => setReporting(false));
            }}
          >
            {reporting ? "Building…" : "Download Bug Report"}
          </Button>
        </div>
        <p className="mt-3 text-sm">
          <a
            href={BUG_REPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link"
          >
            Then open a bug report on GitHub ↗
          </a>
        </p>
        <p className="mt-1 text-xs text-[var(--color-muted)]">
          Attach the file there. GitHub needs a free account, and reports are public, so leave out anything private.
        </p>
      </Card>

      <Card title="Beta">
        <p className="text-sm">{PRIVACY_NOTE}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href={BETA_PAGE} className="text-link">
            What&apos;s new and known issues
          </Link>
          <Link href={PRIVACY_PAGE} className="text-link">
            Privacy
          </Link>
        </div>
      </Card>

      <Card
        title="Danger Zone"
        subtitle="Deleting this franchise removes it from this browser. An exported file is the only way back."
      >
        {confirming ? (
          <div className="flex items-center gap-2">
            <Button writes
              variant="danger"
              disabled={deleting}
              onClick={() => {
                setDeleting(true);
                void remove(state.id).then(removed => {
                  if (removed) router.replace("/");
                  else setDeleting(false);
                });
              }}
            >
              {deleting ? "Deleting…" : `Delete “${state.name}” Forever`}
            </Button>
            <Button variant="ghost" disabled={deleting} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button writes variant="danger" onClick={() => setConfirming(true)}>
            Delete This Franchise
          </Button>
        )}
      </Card>
    </div>
  );
}
