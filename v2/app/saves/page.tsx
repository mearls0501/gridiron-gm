"use client";

import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { Button, Card, Empty, Pill, TeamMark } from "@/components/ui";
import { PHASE_LABEL } from "@/components/Shell";
import { GameState } from "@/lib/core/types";
import { computeRecords, recordString } from "@/lib/core/select";
import { exportSave, importSave, mergeSaveList } from "@/lib/store/save";
import { markGuideStep } from "@/lib/view/guideProgress";

/**
 * Save management. Export/import exists so a franchise is never trapped in one
 * browser profile — clearing site data shouldn't cost someone ten seasons.
 */
export default function SavesPage() {
  const { state, saves, load, remove, setError } = useGame();
  const [disk, setDisk] = useState<GameState[] | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let dead = false;
    saves()
      .then((rows) => {
        if (dead) return;
        setDisk(rows);
        const live = useGame.getState().state;
        if (live && !rows.some((row) => row.id === live.id)) {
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
  }, [saves, state?.id, setError]);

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
              const team = s.teams?.[s.userTeamId];
              if (!team) return null;
              const rec = computeRecords(s).get(team.id)!;
              const active = state?.id === s.id;
              return (
                <div key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <TeamMark team={team} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">{s.name}</span>
                      {active && <Pill tone="accent">Current</Pill>}
                    </div>
                    <div className="text-xs text-[var(--color-muted)] tnum truncate">
                      {team.city} {team.name} · {s.season} {PHASE_LABEL[s.phase] ?? s.phase} · {recordString(rec)}
                      {" · saved "}
                      {new Date(s.updatedAt).toLocaleString()}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!active && (
                      <Button size="sm" onClick={() => void load(s.id)}>Load</Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => { exportSave(state?.id === s.id ? state : s); markGuideStep(s.id, "backup"); }}
                    >
                      Export
                    </Button>
                    {confirmId === s.id ? (
                      <>
                        <Button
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
                      <Button size="sm" variant="danger" onClick={() => setConfirmId(s.id)}>Delete</Button>
                    )}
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
