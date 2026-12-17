"use client";

import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { Button, Card, Empty, Pill, TeamMark } from "@/components/ui";
import { phaseHeading } from "@/lib/view/leagueYear";
import { exportSave, exportStoredSave, importSave, mergeSaveList, type SaveSummary } from "@/lib/store/save";
import { markGuideStep } from "@/lib/view/guideProgress";

/**
 * Save management. Export/import exists so a franchise is never trapped in one
 * browser profile — clearing site data shouldn't cost someone ten seasons.
 *
 * The list paints from the small summary row stored with each save, never the
 * saves themselves: three long careers decoded at once took ~400 ms and ~290 MB
 * of heap. A save is read in full only to load or export it.
 */
export default function SavesPage() {
  const { state, saves, load, remove, setError, savePending } = useGame();
  const [disk, setDisk] = useState<SaveSummary[] | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestedSave = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let dead = false;
    // Older saves without a row show a placeholder that fills in.
    saves((rows) => {
      if (!dead) setDisk(rows);
    })
      .then((rows) => {
        if (dead) return;
        setDisk(rows);
        const live = useGame.getState().state;
        if (live && !savePending && requestedSave.current !== live.id && !rows.some((row) => row.id === live.id)) {
          requestedSave.current = live.id;
          // Through the save queue: tracked as pending, failures reported there.
          void useGame.getState().saveNow();
        }
      })
      .catch((err) => {
        if (dead) return;
        setDisk([]);
        setError(err instanceof Error ? err.message : "Could not read saved games.");
      });
    return () => {
      dead = true;
    };
  }, [saves, state?.id, setError, savePending]);

  const list = mergeSaveList(state, disk ?? []);
  const showEmpty = disk !== null && list.length === 0;

  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="sr-only">Saves</h1>
      <Card
        title="Saved Franchises"
        subtitle="Stored in this browser. Export a file to keep a backup or move devices."
        actions={
          <>
            {/* The button opens the picker itself. Inside a <label> the button
                was the labelled control, so a click never reached the input. */}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? "Importing…" : "Import"}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              tabIndex={-1}
              aria-hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setBusy(true);
                try {
                  const s = await importSave(f);
                  await load(s.id);
                  setDisk(await saves());
                } catch (err) {
                  setError(err instanceof Error ? err.message : "That file could not be imported.");
                } finally {
                  setBusy(false);
                  e.target.value = "";
                }
              }}
            />
          </>
        }
        padded={false}
      >
        {showEmpty ? (
          <Empty title="No saves yet" />
        ) : disk === null && list.length === 0 ? (
          <Empty title="Loading saves…" />
        ) : (
          <div className="divide-y divide-[var(--color-line-soft)]">
            {list.map((s) => {
              const team = s.team;
              if (!team && !s.pending) return null;
              const active = state?.id === s.id;
              return (
                <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3" aria-busy={s.pending ? true : undefined}>
                  {team ? (
                    <TeamMark team={team} size={32} />
                  ) : (
                    <span aria-hidden className="w-8 h-8 rounded shrink-0 bg-[var(--color-surface-2)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium break-all">{s.name}</span>
                      {active && <Pill tone="accent">Current</Pill>}
                    </div>
                    <div className="text-xs text-[var(--color-muted)] tnum break-words">
                      {team ? (
                        <>
                          {team.city} {team.name} · {phaseHeading(s.season, s.phase)}{s.phase === "regular" && ` · Week ${s.week}`}
                          {s.record ? ` · ${s.record}` : ""}
                          {active && savePending ? " · Saving…" : ` · saved ${new Date(s.updatedAt).toLocaleString()}`}
                        </>
                      ) : (
                        "Older save: reading its details once…"
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap max-sm:w-full">
                    {!active && (
                      <Button size="sm" onClick={() => void load(s.id)}>Load</Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (state?.id === s.id) exportSave(state);
                        else {
                          void exportStoredSave(s.id).catch((err) =>
                            setError(err instanceof Error ? err.message : "Could not export that save."),
                          );
                        }
                        markGuideStep(s.id, "backup");
                      }}
                    >
                      Export
                    </Button>
                    <details className="decision-filters" onToggle={e => {
                      if (!e.currentTarget.open && confirmId === s.id) setConfirmId(null);
                    }}>
                    <summary>Manage</summary>
                    {confirmId === s.id ? (
                      <>
                        <p className="text-sm break-all my-2">Delete {s.name} · {s.season} · Week {s.week}?</p>
                        <Button
                          writes={state?.id === s.id}
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            await remove(s.id);
                            setConfirmId(null);
                            setDisk(await saves());
                          }}
                        >
                          Delete for good
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>Cancel</Button>
                      </>
                    ) : (
                      <Button writes={state?.id === s.id} size="sm" variant="danger" onClick={() => setConfirmId(s.id)}>Delete</Button>
                    )}
                    </details>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Start Over" subtitle="Create a second franchise. Your existing saves are kept.">
        <Button href="/new">New Franchise</Button>
      </Card>
    </div>
  );
}
