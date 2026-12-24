"use client";

import { newGame } from "@/lib/core/newGame";
import { DifficultyPanel } from "./DifficultyPanel";
import { preset } from "@/lib/core/difficulty";
import { StadiumTour } from "./StadiumTour";
import { ClubPreview } from "./ClubPreview";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { FRANCHISES, DIVISIONS, divisionName } from "@/lib/core/names";
import { Button, Card, TeamMark, cx } from "./ui";
import { importSave, type SaveSummary } from "@/lib/store/save";
import { phaseHeading } from "@/lib/view/leagueYear";
import { PRIVACY_LINE, PRIVACY_PAGE } from "@/lib/view/betaNotes";

/**
 * First-run screen. A new franchise is created entirely in the browser — there
 * is no database to seed and no account to create, so "New Game" always works.
 */
export function NewGameScreen({ onDone }: { onDone?: () => void } = {}) {
  const { startNew, load, saves, busy, error } = useGame();
  const [teamId, setTeamId] = useState(0);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("team");
    const id = FRANCHISES.findIndex(t => t.abbr === code);
    if (id >= 0) setTeamId(id);
  }, []);
  const [name, setName] = useState("My Franchise");
  const [existing, setExisting] = useState<SaveSummary[]>([]);
  const [importing, setImporting] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [seedText, setSeedText] = useState("");
  const [difficulty, setDifficulty] = useState(() => preset(2));
  const [clevelandDome, setClevelandDome] = useState(true);
  const [firing, setFiring] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  // Blank means "surprise me". Anything numeric is used verbatim, so a friend
  // entering the same seed gets the identical league, draft classes and all.
  const startPanel = useRef<HTMLDivElement>(null);
  const parsedSeed = /^\d{1,10}$/.test(seedText.trim()) && Number(seedText.trim()) <= 2147483646
    ? Number(seedText.trim())
    : undefined;
  const seedInvalid = seedText.trim().length > 0 && parsedSeed === undefined;

  // Keep the randomly generated league fixed while browsing teams. Nothing
  // reaches IndexedDB until Start Franchise uses this same league seed.
  const [preview, setPreview] = useState<ReturnType<typeof newGame> | null>(null);
  const randomSeed = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (seedInvalid) return;
    const timer = window.setTimeout(() => {
      const league = newGame({ economyVersion: 2, seed: parsedSeed ?? randomSeed.current, userTeamId: teamId, clevelandDome });
      if (parsedSeed === undefined) randomSeed.current = league.seed;
      setPreview(league);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [parsedSeed, seedInvalid, teamId, clevelandDome]);
  const ready = !seedInvalid && preview && preview.seed === (parsedSeed ?? randomSeed.current) && preview.userTeamId === teamId;

  // Summary rows only (see `listSaves`): the picker never decodes a save.
  useEffect(() => {
    let dead = false;
    const show = (rows: SaveSummary[]) => {
      if (!dead) setExisting(rows);
    };
    saves(show).then(show, () => show([]));
    return () => {
      dead = true;
    };
  }, [saves]);
  // Same guard as the Saves page: a save whose club can't be read is
  // skipped rather than crashing the picker (the crash screen's way out).
  // An older save still being summarised shows as a placeholder.
  const readable = existing.filter((s) => s.team || s.pending);

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-4xl space-y-4">
        <div className="text-center mb-6">
          <h1 className="text-3xl font-bold tracking-tight">Gridiron GM</h1>
          <p className="text-sm text-[var(--color-muted)] mt-1.5">
            Take over a franchise. Draft, sign, scheme, and win.
          </p>
          <p className="text-xs text-[var(--color-muted)] mt-2">
            {PRIVACY_LINE}{" "}
            <Link href={PRIVACY_PAGE} className="text-link whitespace-nowrap">
              Privacy
            </Link>
          </p>
        </div>

        {readable.length > 0 && (
          <Card title="Continue">
            <div className="space-y-2">
              {readable
                .slice(0, 4)
                .map((s) => (
                  <button
                    key={s.id}
                    onClick={() => void load(s.id).then(onDone)}
                    aria-busy={s.pending ? true : undefined}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] transition-colors text-left cursor-pointer"
                  >
                    {s.team ? (
                      <TeamMark team={s.team} size={32} />
                    ) : (
                      <span className="w-8 h-8 rounded shrink-0 bg-[var(--color-surface-3)]" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium truncate">{s.name}</span>
                      <span className="block text-xs text-[var(--color-muted)] tnum">
                        {s.team ? `${s.team.city} ${s.team.name} · ${phaseHeading(s.season, s.phase)}` : "Older save: reading its details once…"}
                      </span>
                    </span>
                    {s.team && (
                      <span className="text-xs text-[var(--color-faint)] shrink-0">
                        {new Date(s.updatedAt).toLocaleDateString()}
                      </span>
                    )}
                  </button>
                ))}
            </div>
          </Card>
        )}

        <div ref={startPanel} className="scroll-mt-3" />
        <Card
          title="New Franchise"
          subtitle="Pick the team you want to run."
          actions={
            <Button
              variant="primary"
              disabled={busy || !ready}
              onClick={() =>
                void startNew({
                  userTeamId: teamId, name, seed: preview?.seed, clevelandDome,
                  settings: { firingEnabled: firing, difficulty, balanceTravel: true, pauseOnStarterHoldout:true },
                }).then(onDone)
              }
            >
              {busy ? "Building the league…" : "Start Franchise"}
            </Button>
          }
        >
          {ready && preview ? <ClubPreview league={{ ...preview, settings: { ...preview.settings!, difficulty } }} id={teamId} /> :
            <div className="club-preview">{seedInvalid ? "Check the league seed below." : "Evaluating the roster…"}</div>}
          {ready && preview && <div className="mb-4"><StadiumTour key={teamId} club={preview.teams[teamId]} /></div>}
          <div className="mb-4"><DifficultyPanel value={difficulty} onChange={setDifficulty} /></div>
          <label className="block mb-4">
            <span className="text-xs text-[var(--color-muted)]">Franchise name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
            />
          </label>

          <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1" tabIndex={0}>
            {DIVISIONS.map((div) => (
              <div key={div}>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">{divisionName(div)}</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {FRANCHISES.map((f, i) => ({ f, i }))
                    .filter(({ f }) => f.division === div)
                    .map(({ f, i }) => (
                      <button
                        key={f.abbr}
                        type="button"
                        aria-pressed={teamId === i}
                        onClick={() => {
                          setTeamId(i);
                          if (window.matchMedia("(max-width: 639px)").matches) {
                            startPanel.current?.scrollIntoView({ block: "start" });
                          }
                        }}
                        className={cx(
                          "flex items-center gap-2 px-2 py-2 rounded-lg border text-left transition-colors cursor-pointer",
                          teamId === i
                            ? "border-[var(--color-accent)] bg-[var(--color-accent-dim)]"
                            : "border-[var(--color-line)] bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)]"
                        )}
                      >
                        <TeamMark team={f} size={24} />
                        <span className="min-w-0">
                          <span className="block text-xs text-[var(--color-muted)] truncate">{f.city}</span>
                          <span className="block text-xs font-medium truncate">{f.name}</span>
                          {ready && preview && <span className="block text-[11px] text-[var(--color-muted)]">
                            {preview.teams[i].seasonExpectedWins} win target
                          </span>}
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-3 border-t border-[var(--color-line-soft)]">
            <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">Game options</div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={!difficulty.commissioner && firing}
                disabled={difficulty.commissioner}
                onChange={(e) => setFiring(e.target.checked)}
                className="accent-[var(--color-accent)]"
              />
              <span className="text-sm">The owner can fire you</span>
              <span className="text-xs text-[var(--color-faint)]">{difficulty.commissioner ? "Job protected in Commissioner Mode" : "Fail for long enough and you're job hunting"}</span>
            </label>
          </div>

          <div className="mt-4">
            <button
              type="button"
              aria-expanded={advanced}
              onClick={() => setAdvanced(!advanced)}
              className="text-xs text-[var(--color-faint)] hover:text-[var(--color-muted)] cursor-pointer"
            >
              {advanced ? "▾" : "▸"} Advanced
            </button>
            {advanced && <label className="flex items-center gap-2 mt-3 text-sm">
              <input type="checkbox" checked={clevelandDome} onChange={e => setClevelandDome(e.target.checked)} />
              League setting · Cleveland plays indoors at Foundry Field when checked, outdoors in local weather when unchecked.
            </label>}
            {advanced && (
              <label className="block mt-2">
                <span className="block text-xs text-[var(--color-muted)]">
                  League seed (optional) — the same seed always builds the identical league
                </span>
                <input
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value)}
                  placeholder="Leave blank for a random league"
                  inputMode="numeric"
                  className={cx(
                    "mt-1 w-full sm:w-72 bg-[var(--color-surface-2)] border rounded-lg px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]",
                    seedInvalid ? "border-[var(--color-bad)]" : "border-[var(--color-line)]"
                  )}
                />
                {seedInvalid && (
                  <span className="block text-xs text-[var(--color-bad)] mt-1">
                    Enter a whole number from 0 to 2,147,483,646 using up to 10 digits.
                  </span>
                )}
              </label>
            )}
          </div>

          <div className="flex items-center gap-2 mt-5">
            {/* A real button opens the picker: a display:none input inside a
                label can't take keyboard focus. */}
            <button
              type="button"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
              className="text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] cursor-pointer px-3 py-2"
            >
              {importing ? "Importing…" : "Import save"}
            </button>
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
                setImporting(true);
                try {
                  const s = await importSave(f);
                  await load(s.id);
                  onDone?.();
                } catch (err) {
                  useGame.getState().setError(
                    err instanceof Error ? err.message : "That file could not be imported."
                  );
                } finally {
                  setImporting(false);
                  e.target.value = "";
                }
              }}
            />
          </div>

          {error && <p className="text-xs text-[var(--color-bad)] mt-3">{error}</p>}
        </Card>
      </div>
    </div>
  );
}
