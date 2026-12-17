"use client";

import { nightGame } from "@/lib/view/atmosphere";
import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import Link from "next/link";
import { useState } from "react";
import { useGame } from "@/lib/store/game";
import { Game, GameState, REGULAR_SEASON_WEEKS, TRADE_DEADLINE_WEEK, weatherLabel } from "@/lib/core/types";
import { computeRecords, recordString } from "@/lib/core/select";
import { weekGames, userNextGame } from "@/lib/core/season/engine";
import { preseasonFor } from "@/lib/core/preseason";
import { roundLabel } from "@/lib/core/season/playoffs";
import {
  Card, Cell, Empty, Pill, Row, Stat, Table, Tabs, TeamMark, cx,
} from "@/components/ui";
import { fmtSigned } from "@/lib/view/format";

/**
 * Schedule: the user's 18-week season on one tab, the full league slate by week
 * on the other. Playoff weeks (19+) are folded into both once they exist.
 */

type Tab = "team" | "league";

/** Left-aligned header cell (Table right-aligns everything after column 0). */
function L(label: string) {
  return <span className="block text-left">{label}</span>;
}

interface Side {
  isHome: boolean;
  oppId: number;
  us: number;
  them: number;
  outcome: "W" | "L" | "T";
}

function sideFor(g: Game, teamId: number): Side {
  const isHome = g.homeId === teamId;
  const us = isHome ? g.homeScore : g.awayScore;
  const them = isHome ? g.awayScore : g.homeScore;
  return {
    isHome,
    oppId: isHome ? g.awayId : g.homeId,
    us,
    them,
    outcome: us > them ? "W" : us < them ? "L" : "T",
  };
}

function outcomeTone(o: Side["outcome"]): "good" | "bad" | "neutral" {
  return o === "W" ? "good" : o === "L" ? "bad" : "neutral";
}

/** Compact forecast for a schedule row; older saves have no conditions. */
function ConditionsNote({ g, games }: { g: Game; games: Game[] }) {
  if (!g.conditions) return null;
  return (
    <span className="text-xs text-[var(--color-faint)] tnum shrink-0">
      {nightGame(g, games) && "Night · "}{weatherLabel(g.conditions.weather)}
    </span>
  );
}

function weekLabel(state: GameState, week: number): string {
  const g = state.games.find(
    (x) => x.season === state.season && x.week === week && x.playoffRound !== null
  );
  return g && g.playoffRound ? roundLabel(g.playoffRound) : `Week ${week}`;
}

export default function SchedulePage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const [tab, setTab] = useState<Tab>("team");
  const [week, setWeek] = useState<number | null>(null);

  if (!state) return null;
  void rev; // re-render on every mutation; GameState is mutated in place

  const weekSet = new Set<number>();
  for (const g of state.games) if (g.season === state.season) weekSet.add(g.week);
  const weeks = [...weekSet].sort((a, b) => a - b);

  const teamId = state.userTeamId;
  const team = state.teams[teamId];
  const rec = computeRecords(state).get(teamId)!;
  const next = userNextGame(state);

  const userGames = state.games
    .filter((g) => g.season === state.season && (g.homeId === teamId || g.awayId === teamId))
    .sort((a, b) => a.week - b.week);

  const regularWeeks = Array.from({ length: REGULAR_SEASON_WEEKS }, (_, i) => i + 1);
  const userPlayoffGames = userGames.filter((g) => g.playoffRound !== null);

  const activeWeek = week ?? (weeks.includes(state.week) ? state.week : weeks[0] ?? 1);
  const slate = weekGames(state, activeWeek);

  return (
    <TeamScreen team={team} title="Schedule"
      links={<>
        <DeskLink href="/week">Week</DeskLink>
        <DeskLink href="/standings">Standings</DeskLink>
        <DeskLink href="/playoffs">Playoffs</DeskLink>
      </>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>

          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            {state.phase === "offseason-final" ? state.season + 1 : state.season} season · {team.city} {team.name}
          </p>
        </div>
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: "team", label: "My Team" },
            { value: "league", label: "League" },
          ]}
        />
      </div>

      {(() => {
        // Camp's preseason, before the season's slate exists. Results only; they do not count.
        const ps = preseasonFor(state);
        if (!ps || ps.games.length === 0) return null;
        const rows = tab === "team"
          ? ps.games.filter((g) => g.homeId === team.id || g.awayId === team.id)
          : ps.games;
        return (
          <Card title="Preseason" subtitle={`${ps.week} of 3 weeks played · results do not count`} padded={false}>
            <div className="divide-y divide-[var(--color-line-soft)]">
              {[...rows].sort((a, b) => a.week - b.week || a.homeId - b.homeId).map((g, i) => {
                const home = state.teams[g.homeId];
                const away = state.teams[g.awayId];
                return (
                  <div key={i} className="flex items-center gap-2 px-4 py-2 text-sm tnum">
                    <span className="w-14 shrink-0 text-xs text-[var(--color-muted)]">Week {g.week}</span>
                    <TeamMark team={away} size={18} />
                    <span className="min-w-0 truncate">{away.abbr} {g.awayScore}</span>
                    <span className="text-[var(--color-faint)]">at</span>
                    <TeamMark team={home} size={18} />
                    <span className="min-w-0 truncate">{home.abbr} {g.homeScore}</span>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })()}

      {!weeks.length || state.phase === "offseason-final" ? (
        <Card title="Schedule pending" subtitle="Start the season to generate opponents, dates and your bye week.">
          <DeskLink href="/depth-chart">Review starters →</DeskLink>
        </Card>
      ) : tab === "team" ? (
        <div className="space-y-4">
          {userGames.some(g => g.played) && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="Record" value={recordString(rec)} />
            <Stat label="Points For" value={rec.pf} />
            <Stat label="Points Against" value={rec.pa} />
            <Stat
              label="Point Diff"
              value={fmtSigned(rec.pf - rec.pa)}
              tone={rec.pf - rec.pa > 0 ? "good" : rec.pf - rec.pa < 0 ? "bad" : undefined}
            />
          </div>}

          <Card
            title="Regular Season"
            actions={next && next.week === state.week && <Link className="text-link" href="/week">Game Prep →</Link>}
            subtitle={
              next
                ? `Next: ${weekLabel(state, next.week)} ${sideFor(next, teamId).isHome ? "vs" : "at"} ${
                    state.teams[sideFor(next, teamId).oppId].abbr
                  }`
                : "No games remaining"
            }
            padded={false}
          >
            <Table cols={["key","key","key","sm","sm"]} head={["Wk", L("Opponent"), "Result", "Score", ""]}>
              {regularWeeks.map((w) => {
                const g = userGames.find((x) => x.week === w && x.playoffRound === null);
                if (!g) {
                  return (
                    <Row key={`bye-${w}`}>
                      <Cell align="left" className="text-[var(--color-faint)]">{w}{w === TRADE_DEADLINE_WEEK && <small className="block whitespace-normal max-sm:w-12">Trade deadline</small>}</Cell>
                      <Cell align="left" className="text-[var(--color-faint)]">Bye</Cell>
                      <Cell>—</Cell>
                      <Cell>—</Cell>
                      <Cell>{""}</Cell>
                    </Row>
                  );
                }
                const s = sideFor(g, teamId);
                const opp = state.teams[s.oppId];
                return (
                  <Row key={g.id} highlight={next?.id === g.id}>
                    <Cell align="left">{w}{w === TRADE_DEADLINE_WEEK && <small className="block whitespace-normal max-sm:w-12">Trade deadline</small>}</Cell>
                    <Cell align="left">
                      <span className="flex items-center gap-2">
                        <span className="text-[var(--color-faint)] w-5 shrink-0">
                          {s.isHome ? "vs" : "@"}
                        </span>
                        <TeamMark team={opp} size={20} />
                        <span className="truncate"><span className="max-sm:hidden">{opp.city} </span>{opp.name}</span>
                        <span className="max-sm:hidden"><ConditionsNote g={g} games={state.games} /></span>
                      </span>
                    </Cell>
                    <Cell>
                      {g.played ? <>
                        <Pill tone={outcomeTone(s.outcome)}>{s.outcome}</Pill>
                        <Link href={`/game/${g.id}`} className="sm:hidden text-link ml-1">{s.us}–{s.them} ↗</Link>
                      </> : "—"}
                    </Cell>
                    <Cell>{g.played ? `${s.us}-${s.them}` : "—"}</Cell>
                    <Cell>
                      {g.played ? (
                        <Link
                          href={`/game/${g.id}`}
                          className="text-xs text-[var(--color-info)] hover:underline"
                        >
                          Recap
                        </Link>
                      ) : (
                        ""
                      )}
                    </Cell>
                  </Row>
                );
              })}
            </Table>
          </Card>

          {userPlayoffGames.length > 0 && (
            <Card title="Postseason" padded={false}>
              <Table head={["Round", L("Opponent"), "Result", "Score", ""]}>
                {userPlayoffGames.map((g) => {
                  const s = sideFor(g, teamId);
                  const opp = state.teams[s.oppId];
                  return (
                    <Row key={g.id}>
                      <Cell align="left">
                        <Pill tone="accent">{g.playoffRound ? roundLabel(g.playoffRound) : "—"}</Pill>
                      </Cell>
                      <Cell align="left">
                        <span className="flex items-center gap-2">
                          <span className="text-[var(--color-faint)] w-5 shrink-0">
                            {s.isHome ? "vs" : "@"}
                          </span>
                          <TeamMark team={opp} size={20} />
                          <span className="truncate"><span className="max-sm:hidden">{opp.city} </span>{opp.name}</span>
                          <span className="max-sm:hidden"><ConditionsNote g={g} games={state.games} /></span>
                        </span>
                      </Cell>
                      <Cell>
                        {g.played ? <Pill tone={outcomeTone(s.outcome)}>{s.outcome}</Pill> : "—"}
                      </Cell>
                      <Cell>{g.played ? `${s.us}-${s.them}` : "—"}</Cell>
                      <Cell>
                        {g.played ? (
                          <Link
                            href={`/game/${g.id}`}
                            className="text-xs text-[var(--color-info)] hover:underline"
                          >
                            Recap
                          </Link>
                        ) : (
                          ""
                        )}
                      </Cell>
                    </Row>
                  );
                })}
              </Table>
            </Card>
          )}
        </div>
      ) : (
        <Card
          title={weeks.length > 0 ? weekLabel(state, activeWeek) : "League Slate"}
          subtitle={`${slate.length} game${slate.length === 1 ? "" : "s"}`}
          padded={false}
        >
          {weeks.length === 0 ? (
            <Empty
              title="The schedule has not been drawn yet."
              hint="Advance out of the preseason to generate this year's slate."
            />
          ) : (
            <>
              <div className="flex gap-1 overflow-x-auto px-3 py-2.5 border-b border-[var(--color-line-soft)]">
                {weeks.map((w) => (
                  <button
                    key={w}
                    onClick={() => setWeek(w)}
                    className={cx(
                      "px-2.5 py-1 rounded-md text-xs font-medium tnum whitespace-nowrap transition-colors cursor-pointer",
                      w === activeWeek
                        ? "bg-[var(--color-surface-3)] text-[var(--color-text)]"
                        : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
                    )}
                  >
                    {w > REGULAR_SEASON_WEEKS ? weekLabel(state, w) : w}
                  </button>
                ))}
              </div>

              {slate.length === 0 ? (
                <Empty title="No games this week." />
              ) : (
                <Table head={[L("Away"), <span key="as" className="sr-only">Away score</span>, L("Home"), <span key="hs" className="sr-only">Home score</span>, "Status"]}>
                  {slate.map((g) => {
                    const away = state.teams[g.awayId];
                    const home = state.teams[g.homeId];
                    const isUser = g.homeId === teamId || g.awayId === teamId;
                    const awayWon = g.played && g.awayScore > g.homeScore;
                    const homeWon = g.played && g.homeScore > g.awayScore;
                    return (
                      <Row key={g.id} highlight={isUser}>
                        <Cell align="left">
                          <span className="flex items-center gap-2">
                            <TeamMark team={away} size={20} />
                            <span className={cx("truncate", awayWon && "font-semibold")}>
                              {away.city} {away.name}
                            </span>
                          </span>
                        </Cell>
                        <Cell className={cx(awayWon && "font-semibold")}>
                          {g.played ? g.awayScore : "—"}
                        </Cell>
                        <Cell align="left">
                          <span className="flex items-center gap-2">
                            <TeamMark team={home} size={20} />
                            <span className={cx("truncate", homeWon && "font-semibold")}>
                              {home.city} {home.name}
                            </span>
                          </span>
                        </Cell>
                        <Cell className={cx(homeWon && "font-semibold")}>
                          {g.played ? g.homeScore : "—"}
                        </Cell>
                        <Cell>
                          {nightGame(g, state.games) && <span className="night-slot">Night</span>}
                          {g.played ? (
                            <Link
                              href={`/game/${g.id}`}
                              className="text-xs text-[var(--color-info)] hover:underline"
                            >
                              Final
                            </Link>
                          ) : (
                            <span className="text-xs text-[var(--color-faint)]">Scheduled</span>
                          )}
                        </Cell>
                      </Row>
                    );
                  })}
                </Table>
              )}
            </>
          )}
        </Card>
      )}
    </TeamScreen>
  );
}
