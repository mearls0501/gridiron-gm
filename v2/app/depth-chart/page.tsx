"use client";

import { labelCase } from "@/lib/view/labels";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PlayerIdentity, TeamScreen } from "@/components/TeamScreen";
import { useGame } from "@/lib/store/game";
import { autoSortDepthChart, depthList, markDepthManual, positionIsManual } from "@/lib/core/generate";
import {
  DEFENSE,
  GameState,
  OFFENSE,
  POSITIONS,
  Player,
  Position,
  SPECIALISTS,
  STARTERS,
  Team,
} from "@/lib/core/types";
import {
  Button,
  Card,
  Empty,
  OvrBadge,
  Pill,
  Tabs, Help } from "@/components/ui";
import { DEPTH_CHART_HELP, starterCountLabel } from "@/lib/view/depthChartCopy";
import { presentedOvr } from "@/lib/core/ratings";
import { Term } from "@/components/Term";

/**
 * Editable depth chart.
 *
 * The order here is not cosmetic: `buildStarters` in the game simulation walks
 * `team.depthChart[pos]` from the top and takes the first healthy bodies it
 * finds, so whoever sits at the top of each list is who actually plays.
 */

const POSITION_NAMES: Record<Position, string> = {
  QB: "Quarterbacks", RB: "Running backs", WR: "Wide receivers", TE: "Tight ends",
  OT: "Offensive tackles", OG: "Offensive guards", C: "Centers", EDGE: "Edge rushers",
  DT: "Defensive tackles", LB: "Linebackers", CB: "Cornerbacks", S: "Safeties",
  K: "Kickers", P: "Punters",
};

type Side = "all" | "off" | "def" | "st";

const SIDE_OPTIONS: { value: Side; label: string }[] = [
  { value: "all", label: "All" },
  { value: "off", label: "Offense" },
  { value: "def", label: "Defense" },
  { value: "st", label: "Special Teams" },
];

/**
 * The chart as the weekly refresh will write it. Edited positions keep their
 * relative order and slot newcomers by rating. The index a button sees is the
 * index the mutation writes.
 */
function orderedFor(state: GameState, team: Team, pos: Position): Player[] {
  return depthList(state, team, pos).filter((p) => !p.prospect);
}

export default function DepthChartPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);

  const [undo, setUndo] = useState<{
    rev: number; pos: Position; index: number; order: number[]; manual: Team["depthChartManual"]; at: Team["depthChartManualAt"];
  } | null>(null);
  const [side, setSide] = useState<Side>("all");
  // `?player=` (Review cover / Review role on the hub): that player's position,
  // scrolled into view with his row marked.
  const [focusId, setFocusId] = useState<number | null>(null);
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get("player"));
    if (id) setFocusId(id);
  }, []);
  const focusPos = focusId !== null ? state?.players.find((p) => p.id === focusId)?.pos ?? null : null;
  useEffect(() => {
    if (!focusPos) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector(`[data-depth-focus="${focusId}"]`)?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusPos, focusId]);

  const chart = useMemo<{ pos: Position; players: Player[] }[]>(() => {
    if (!state) return [];
    const team = state.teams[state.userTeamId];
    return POSITIONS.map((pos) => ({ pos, players: orderedFor(state, team, pos) }));
    // rev changes on every mutation; the state object itself is mutated in place.
  }, [state, rev]);

  if (!state) return null;

  const team = state.teams[state.userTeamId];
  const visible: readonly Position[] =
    side === "off" ? OFFENSE : side === "def" ? DEFENSE : side === "st" ? SPECIALISTS : POSITIONS;
  const sections = chart.filter((c) => visible.includes(c.pos));
  const totalPlayers = chart.reduce((n, c) => n + c.players.length, 0);

  function move(pos: Position, index: number, delta: number) {
    const snapshot = { rev: rev + 1, pos, index: index + delta, order: team.depthChart[pos].slice(),
      manual: team.depthChartManual, at: team.depthChartManualAt?.slice() };
    if (apply((s) => {
      const t = s.teams[s.userTeamId];
      const order = orderedFor(s, t, pos).map((p) => p.id);
      const j = index + delta;
      if (index < 0 || index >= order.length || j < 0 || j >= order.length) return;
      // Lift him to slot j and shift everyone between down one. For a
      // one-slot move this is the same as a swap.
      const [moved] = order.splice(index, 1);
      order.splice(j, 0, moved);
      t.depthChart[pos] = order;
      markDepthManual(t, pos);
      const p = s.players.find((x) => x.id === moved);
      return p ? `${p.lastName} moved to ${pos}${j + 1}` : `${pos} depth chart updated`;
    })) setUndo(snapshot);
  }

  function undoMove() {
    if (!undo || undo.rev !== rev) return;
    apply(s => {
      const t = s.teams[s.userTeamId];
      t.depthChart[undo.pos] = undo.order;
      t.depthChartManual = undo.manual;
      t.depthChartManualAt = undo.at;
      return `${undo.pos} order restored`;
    });
  }

  function autoSort() {
    apply((s) => {
      const t = s.teams[s.userTeamId];
      autoSortDepthChart(s, t);
      t.depthChartManual = false;
      return "Depth chart auto-sorted by rating";
    });
  }

  return (
    <TeamScreen team={team} title="Depth Chart" links={
      <>
        <Link href="/roster">← Roster</Link>
        {state.phase === "offseason-final" && <Link href="/roster#battles">Position Battles</Link>}
        <Link href="/week">Game Preparation →</Link>
      </>
    }>
      <Card
        className="depth-tools"
        title={<Term k="depthChart">Lineup order</Term>}
        subtitle={team.depthChartManual ? "Auto-sort clears all manual position orders" : "Auto-sorted by rating"}
        actions={<>
          {undo?.rev === rev && <Button writes size="sm" onClick={undoMove}>Undo {undo.pos} move</Button>}
          <Button writes
            size="sm"
            onClick={autoSort}
            title="Rank every position by overall rating, dropping injured players to the bottom"
          >
            Auto-sort by rating
          </Button></>
        }
      >
        <div className="space-y-3">
          <div className="depth-filters">
            <Tabs value={side} onChange={setSide} options={SIDE_OPTIONS} />
            <Help label="How the engine reads this chart">
              <p>{DEPTH_CHART_HELP}</p>
            </Help>
          </div>
          <div className="depth-legend">
            <span>Highlighted slots are starters. Injured players are skipped. Ratings show overall ability.</span>
            {team.depthChartManual && (
              <>
                <Pill tone="neutral">Manual</Pill>
                <span className="text-xs text-[var(--color-muted)]">
                  {team.depthChartManualAt && team.depthChartManualAt.length > 0
                    ? `Your order is kept at ${team.depthChartManualAt.join(", ")}. New players slot in by rating. Every other position still auto-sorts each week.`
                    : "Your order is kept. New players slot in by rating instead of sitting at the bottom."}
                </span>
              </>
            )}
          </div>
          <nav aria-label="Jump to position" className="depth-jump">
            {sections.map(({ pos }) => <a key={pos} href={`#depth-${pos}`}>{pos}</a>)}
          </nav>
        </div>
      </Card>

      {totalPlayers === 0 ? (
        <Card>
          <Empty
            title="No players on the roster"
            hint="Sign or auto-fill players on the Roster page and they will appear here."
          />
        </Card>
      ) : (
        <div className="depth-grid">
          {sections.map(({ pos, players }) => {
            const starters = STARTERS[pos];
            const displaced = players.filter(p => !p.status && !p.injuryWeeks)[starters - 1];
            return (
              <div key={pos} id={`depth-${pos}`} className="team-anchor min-w-0">
              <Card
                title={<><b>{pos}</b> {POSITION_NAMES[pos]}{positionIsManual(team, pos) && " · Manual"}</>}
                subtitle={`${players.length} player${players.length === 1 ? "" : "s"} · ${starterCountLabel(starters)}`}
                padded={false}
              >
                {players.length === 0 ? (
                  <Empty title={`No ${pos} on the roster`} hint="The simulation will borrow the best available body here." />
                ) : (
                  <ol aria-label={POSITION_NAMES[pos]}>
                    {players.map((p, i) => (
                      <li key={p.id} data-starter={i < starters && !p.status || undefined} data-depth-focus={p.id === focusId ? p.id : undefined}>
                        <span className="depth-rank">{i + 1}</span>
                        <PlayerIdentity player={p}>
                          <small>
                            {typeof p.number === "number" && `#${p.number} · `}
                            {p.status === "ir" ? "Injured reserve" : p.status === "ps" ? "Practice squad" : i < starters ? "Starter" : "Backup"}
                            {p.id === focusId && " · Selected"}
                          </small>
                          {displaced && i > players.indexOf(displaced) && !p.status && !p.injuryWeeks && (
                            <small>Start replaces {displaced.lastName} · {presentedOvr(pos,p.ovr) >= presentedOvr(pos,displaced.ovr) ? "+" : ""}{presentedOvr(pos,p.ovr) - presentedOvr(pos,displaced.ovr)} OVR</small>
                          )}
                          {p.injuryWeeks > 0 && <small className="depth-out">{labelCase(p.injuryDesc ?? "Injured")} · {p.injuryWeeks}w</small>}
                        </PlayerIdentity>
                        <span title="Overall rating">
                          <span className="sr-only">OVR </span>
                          <OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" />
                        </span>
                        <div className="depth-moves" role="group" aria-label={`Reorder ${p.firstName} ${p.lastName}`}>
                          {undo?.rev === rev && undo.pos === pos && i === undo.index &&
                            <Button writes size="sm" variant="ghost" className="depth-wide" onClick={undoMove}>Undo</Button>}
                          <Button writes size="sm" variant="ghost" disabled={i === 0} title="Move up"
                            onClick={() => move(pos, i, -1)}>↑</Button>
                          <Button writes size="sm" variant="ghost" disabled={i === players.length - 1} title="Move down"
                            onClick={() => move(pos, i, 1)}>↓</Button>
                          {i >= starters && p.injuryWeeks === 0 && !p.status && (
                            <Button writes size="sm" variant="ghost"
                              className="depth-wide" title="Promote to starter: move to the top of this position. Everyone else keeps their order."
                              onClick={() => move(pos, i, -i)}>Start</Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
              </div>
            );
          })}
        </div>
      )}
    </TeamScreen>
  );
}
