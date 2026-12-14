"use client";

import { useEffect, useMemo, useState } from "react";
import { useGame } from "@/lib/store/game";
import { autoSortDepthChart, depthList, markDepthManual } from "@/lib/core/generate";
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
  Cell,
  Empty,
  OvrBadge,
  Pill,
  PlayerLink,
  Row,
  Table,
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
    requestAnimationFrame(() => document.getElementById(`depth-${focusPos}`)?.scrollIntoView({ block: "start" }));
  }, [focusPos]);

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
    apply((s) => {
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
    <div className="space-y-4">
      <h1 className="sr-only">Depth Chart</h1>
      <Card
        title={<Term k="depthChart">Depth Chart</Term>}
        subtitle={`${team.city} ${team.name} — ${team.depthChartManual ? "your order at edited positions" : "auto-sorted by rating"}`}
        actions={
          <Button writes
            size="sm"
            onClick={autoSort}
            title="Rank every position by overall rating, dropping injured players to the bottom"
          >
            Auto-sort by rating
          </Button>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-[var(--color-muted)]">
            This order is who takes the snap. Injured players are skipped and the next man up plays.
          </p>
          <Help label="How the engine reads this chart">
            <p>{DEPTH_CHART_HELP}</p>
          </Help>
          <div className="flex flex-wrap items-center gap-2">
            <span className="max-sm:hidden"><Pill tone="info">Starter</Pill></span>
            <span className="sm:hidden inline-block w-2 h-2 rounded-full bg-[var(--color-info)]" aria-hidden />
            <span className="text-xs text-[var(--color-muted)]">
              Starters: highlighted rows are on the field for a normal snap.
            </span>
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
          <Tabs value={side} onChange={setSide} options={SIDE_OPTIONS} />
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
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sections.map(({ pos, players }) => {
            const starters = STARTERS[pos];
            return (
              <div key={pos} id={`depth-${pos}`} className="scroll-mt-4 min-w-0">
              <Card
                title={pos}
                subtitle={`${players.length} player${players.length === 1 ? "" : "s"} · ${starterCountLabel(starters)}`}
                padded={false}
              >
                {players.length === 0 ? (
                  <Empty title={`No ${pos} on the roster`} hint="The simulation will borrow the best available body here." />
                ) : (
                  <Table head={["#", "Player", "OVR", <span key="act" className="sr-only">Promote</span>]}>
                    {players.map((p, i) => (
                      <Row key={p.id} highlight={i < starters}>
                        {/* Reorder controls lead the row so a phone never clips them. */}
                        <Cell align="left" className="w-[5.5rem] whitespace-nowrap pr-0!">
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] text-[var(--color-faint)] tnum w-4 shrink-0">
                              {i + 1}
                            </span>
                            <Button writes
                              size="sm"
                              variant="ghost"
                              disabled={i === 0}
                              title="Move up"
                              className="px-2!"
                              onClick={() => move(pos, i, -1)}
                            >
                              ↑
                            </Button>
                            <Button writes
                              size="sm"
                              variant="ghost"
                              disabled={i === players.length - 1}
                              title="Move down"
                              className="px-2!"
                              onClick={() => move(pos, i, 1)}
                            >
                              ↓
                            </Button>
                          </div>
                        </Cell>
                        {/* Takes the slack and truncates, so the row never overflows sideways. */}
                        <Cell align="left" className="w-full max-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <PlayerLink p={p} className="font-medium min-w-0" />
                            {i < starters && (
                              // A phone keeps the name readable: a dot there, the word from sm up.
                              <span className="shrink-0">
                                <span className="sm:hidden inline-block w-2 h-2 rounded-full bg-[var(--color-info)]" title="Starter" role="img" aria-label="Starter" />
                                <span className="max-sm:hidden"><Pill tone="info">Starter</Pill></span>
                              </span>
                            )}
                            {p.id === focusId && <span data-depth-focus={p.id}><Pill tone="neutral">Selected</Pill></span>}
                          </div>
                          {/* Injury on its own line: a pill beside the name crushed it to a few letters. */}
                          {p.injuryWeeks > 0 && (
                            <div className="text-[11px] text-[var(--color-warning)] mt-0.5 whitespace-normal">
                              {p.injuryDesc ?? "Injured"} · {p.injuryWeeks}w
                            </div>
                          )}
                        </Cell>
                        <Cell>
                          <OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" />
                        </Cell>
                        <Cell className="w-[4.5rem]">
                          {i >= starters && p.injuryWeeks === 0 && !p.status && (
                            <Button writes
                              size="sm"
                              variant="ghost"
                              title="Promote to starter: move to the top of this position. Everyone else keeps their order."
                              className="whitespace-nowrap"
                              onClick={() => move(pos, i, -i)}
                            >
                              Start
                            </Button>
                          )}
                        </Cell>
                      </Row>
                    ))}
                  </Table>
                )}
              </Card>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
