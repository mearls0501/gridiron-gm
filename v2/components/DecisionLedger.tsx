"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GameState } from "@/lib/core/types";
import { playerName } from "@/lib/core/ratings";
import {
  groupLedgerRows, LEDGER_GROUP_LABEL, LedgerFilter, LedgerGroup, LedgerItem, LedgerRowView, presentLedger,
} from "@/lib/view/ledger";
import { Button, Card, Empty, Pill } from "@/components/ui";

const PAGE = 25;

/**
 * The decision ledger on /history: your moves, the game's moves for your
 * club, and holdout / trade-request lifecycles. Reads `?season=` and
 * `?player=` so other screens can link straight to a season or a player.
 */
export function DecisionLedger({ state }: { state: GameState }) {
  const [filter, setFilter] = useState<LedgerFilter>({ season: "all", group: "all", by: "all", player: null });
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const season = Number(q.get("season"));
    const player = Number(q.get("player"));
    if (season || player) {
      setFilter((f) => ({ ...f, season: season || f.season, player: player || null }));
    }
    if (window.location.hash === "#ledger") {
      requestAnimationFrame(() => document.getElementById("ledger")?.scrollIntoView());
    }
  }, []);

  const view = presentLedger(state, filter);
  // Weekly gameday bookkeeping folds into one line per season, unless that
  // is what you asked to see (Depth and gameday, or one player's file).
  const items: LedgerItem[] = filter.group === "gameday" || filter.player != null
    ? view.rows.map((row) => ({ kind: "row", row }))
    : groupLedgerRows(view.rows);
  const set = (patch: Partial<LedgerFilter>) => { setFilter((f) => ({ ...f, ...patch })); setShown(PAGE); };
  const focus = filter.player != null ? state.players.find((p) => p.id === filter.player) : undefined;
  const select = "bg-[var(--color-surface-2)] p-2 rounded text-sm max-w-full";
  const toggle = (key: string) => setOpen((o) => {
    const next = new Set(o);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  return (
    <section id="ledger">
      <Card title="Decision ledger" subtitle="What you did, what the game did for your club, and why demands ended">
        <div className="flex flex-wrap gap-2 mb-3">
          <label className="text-xs flex flex-col gap-1">
            Season
            <select aria-label="Ledger season" className={select} value={String(filter.season)}
              onChange={(e) => set({ season: e.target.value === "all" ? "all" : Number(e.target.value) })}>
              <option value="all">All seasons</option>
              {view.seasons.map((y) => <option key={y} value={y}>{y} season</option>)}
            </select>
          </label>
          <label className="text-xs flex flex-col gap-1">
            Kind
            <select aria-label="Ledger kind" className={select} value={filter.group}
              onChange={(e) => set({ group: e.target.value as LedgerGroup | "all" })}>
              <option value="all">Everything</option>
              {(Object.keys(LEDGER_GROUP_LABEL) as LedgerGroup[]).map((g) => (
                <option key={g} value={g}>{LEDGER_GROUP_LABEL[g]}</option>
              ))}
            </select>
          </label>
          <label className="text-xs flex flex-col gap-1">
            Who acted
            <select aria-label="Ledger actor" className={select} value={filter.by}
              onChange={(e) => set({ by: e.target.value as LedgerFilter["by"] })}>
              <option value="all">You and the game</option>
              <option value="You">You</option>
              <option value="Game">The game, for your club</option>
            </select>
          </label>
        </div>
        {filter.player != null && (
          <p className="text-xs mb-3 flex flex-wrap items-center gap-2" data-ledger-player={filter.player}>
            <span>Showing entries for {focus ? playerName(focus) : `player #${filter.player}`}.</span>
            <Button size="sm" variant="ghost" onClick={() => set({ player: null })}>Show everyone</Button>
          </p>
        )}

        {view.empty ? (
          <Empty title={view.empty} />
        ) : (
          <ol className="space-y-2" data-ledger-rows={view.rows.length}>
            {items.slice(0, shown).map((item) =>
              item.kind === "row" ? (
                <LedgerLine key={item.row.key} r={item.row} showSeason={filter.season === "all"} />
              ) : (
                <li key={item.key} className="border border-dashed border-[var(--color-line)] rounded-lg text-sm" data-ledger-routine={item.rows.length}>
                  <button
                    type="button"
                    aria-expanded={open.has(item.key)}
                    onClick={() => toggle(item.key)}
                    className="w-full flex flex-wrap items-center gap-x-2 gap-y-1 p-2.5 text-left cursor-pointer hover:bg-[var(--color-surface-2)] rounded-lg"
                  >
                    {filter.season === "all" && <span className="text-xs tnum text-[var(--color-muted)]">{item.campaign}</span>}
                    <Pill>Game</Pill>
                    <span className="min-w-0">{item.label}</span>
                    <span className="text-xs text-[var(--color-muted)]">{item.span} · scratches and depth bumps</span>
                    <span className="ml-auto text-xs text-[var(--color-accent)]">
                      {open.has(item.key) ? "Hide ▴" : `Show ${item.rows.length} ▾`}
                    </span>
                  </button>
                  {open.has(item.key) && (
                    <ol className="space-y-2 px-2.5 pb-2.5">
                      {item.rows.map((r) => <LedgerLine key={r.key} r={r} showSeason={false} />)}
                    </ol>
                  )}
                </li>
              )
            )}
          </ol>
        )}
        {items.length > shown && (
          <Button size="sm" className="mt-2" onClick={() => setShown((n) => n + PAGE * 2)}>
            Show more ({items.length - shown} left)
          </Button>
        )}
        <p className="mt-3 text-xs text-[var(--color-faint)]">{view.bounds}</p>
      </Card>
    </section>
  );
}

function LedgerLine({ r, showSeason }: { r: LedgerRowView; showSeason: boolean }) {
  return (
    <li className="border border-[var(--color-line-soft)] rounded-lg p-2.5 text-sm break-words" data-ledger-kind={r.group}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-muted)]">
        {showSeason && <span className="tnum">{r.campaign}</span>}
        <span>{r.when}</span>
        <Pill tone={r.by === "You" ? "accent" : "warn"}>{r.by === "You" ? "You" : "Game"}</Pill>
        {r.cause && <span>{r.cause}</span>}
      </div>
      <p className="mt-1">{r.text}</p>
      {r.note && <p className="mt-1 text-xs text-[var(--color-muted)]">{r.note}</p>}
      {r.players.length > 0 && (
        <p className="mt-1 text-xs flex flex-wrap gap-x-3 gap-y-1">
          {r.players.map((p) => (
            <Link key={p.id} href={`/player/${p.id}`} className="text-[var(--color-accent)] hover:underline">
              {playerName(p)} →
            </Link>
          ))}
        </p>
      )}
    </li>
  );
}
