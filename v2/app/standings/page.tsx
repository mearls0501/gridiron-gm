"use client";

import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import type { ColumnPriority } from "@/lib/view/tableColumns";
import { Fragment, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useGame } from "@/lib/store/game";
import { TeamRecord } from "@/lib/core/types";
import { recordString, winPct } from "@/lib/core/select";
import {
  divisionStandings, conferenceStandings, leagueStandings, computeSeeds,
  seasonHasResults,
} from "@/lib/core/season/standings";
import { CONFERENCES, DIVISIONS, conferenceName, divisionName } from "@/lib/core/names";
import { Card, Cell, Pill, Row, Table, Tabs, TeamMark, cx } from "@/components/ui";
import { fmtSigned } from "@/lib/view/format";
import { standingsCaption } from "@/lib/view/leagueYear";

/**
 * Standings by division, conference (with the seven-seed playoff cut) and the
 * whole league. Everything is derived from game results on every render, so it
 * cannot drift from the schedule.
 */

type Tab = "division" | "conference" | "league";

function L(label: string) {
  return <span className="block text-left">{label}</span>;
}

function pct(r: TeamRecord): string {
  return winPct(r).toFixed(3).replace(/^0/, "");
}

/** One set of column floors for all eight division tables, so the columns line up card to card. */
const DIVISION_WIDTHS = ["100%", "2.5rem", "2.5rem", "2.5rem", "3.5rem", "3.25rem", "3.25rem", "3.5rem", "4.25rem", "4.25rem"];

function diff(r: TeamRecord): string {
  return fmtSigned(r.pf - r.pa);
}

function subRecord(w: number, l: number, t: number): string {
  return t > 0 ? `${w}-${l}-${t}` : `${w}-${l}`;
}

export default function StandingsPage() {
  return (
    <Suspense fallback={null}>
      <StandingsBody />
    </Suspense>
  );
}

function StandingsBody() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const [tab, setTab] = useState<Tab>("division");
  const router = useRouter();
  const params = useSearchParams();

  if (!state) return null;
  void rev; // re-render on every mutation; GameState is mutated in place

  const pastSeasons = state.history
    .map((h) => h.season)
    .filter((s) => s !== state.season)
    .sort((a, b) => b - a);
  const requested = Number(params.get("season"));
  const viewingSeason =
    pastSeasons.includes(requested) ? requested : state.season;
  const archived = viewingSeason !== state.season;

  const userId = state.userTeamId;
  const showSeeds = seasonHasResults(state, viewingSeason);
  const seeds = showSeeds
    ? new Map(computeSeeds(state, viewingSeason).map((s) => [s.teamId, s.seed]))
    : new Map<number, number>();

  const fullHead = [
    L("Team"), "W", "L", "T", "PCT", "PF", "PA", "DIFF", "DIV", "CONF",
  ];
  // Phone: name, W, L, PCT and the differential; the rest from 640px.
  const fullCols: ColumnPriority[] = ["key", "key", "key", "sm", "key", "sm", "sm", "key", "sm", "sm"];

  function teamCell(teamId: number, prefix?: string) {
    const t = state!.teams[teamId];
    return (
      <span className="flex items-center gap-2">
        {prefix !== undefined && (
          <span className="w-4 shrink-0 text-[var(--color-faint)] text-xs tnum">{prefix}</span>
        )}
        <TeamMark team={t} size={20} />
        <span className="truncate">
          <span className="max-sm:hidden">{t.city} </span>{t.name}
        </span>
        {teamId === userId && <Pill tone="accent">You</Pill>}
      </span>
    );
  }

  function fullRow(r: TeamRecord, prefix?: string) {
    return (
      <Row key={r.teamId} highlight={r.teamId === userId}>
        <Cell align="left">{teamCell(r.teamId, prefix)}</Cell>
        <Cell>{r.w}</Cell>
        <Cell>{r.l}</Cell>
        <Cell>{r.t}</Cell>
        <Cell>{pct(r)}</Cell>
        <Cell>{r.pf}</Cell>
        <Cell>{r.pa}</Cell>
        <Cell className={r.pf - r.pa > 0 ? "text-[var(--color-good)]" : r.pf - r.pa < 0 ? "text-[var(--color-bad)]" : ""}>
          {diff(r)}
        </Cell>
        <Cell>{subRecord(r.divW, r.divL, r.divT)}</Cell>
        <Cell>{subRecord(r.confW, r.confL, r.confT)}</Cell>
      </Row>
    );
  }

  return (
    <TeamScreen team={state.teams[state.userTeamId]} title="Standings"
      links={<>
        <DeskLink href="/playoffs">Playoffs</DeskLink>
        <DeskLink href="/schedule">Schedule</DeskLink>
        <DeskLink href="/stats">Stats</DeskLink>
      </>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>

          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            {archived
              ? `${viewingSeason} season · final`
              : state.phase === "regular" ? standingsCaption({ ...state, week: Math.max(0, state.week - 1) }).replace("through week 0", "before Week 1")
              : standingsCaption(state)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pastSeasons.length > 0 && (
            <select
              value={viewingSeason}
              onChange={(e) => {
                const next = Number(e.target.value);
                router.replace(next === state.season ? "/standings" : `/standings?season=${next}`);
              }}
              className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-2 py-1.5 text-xs outline-none focus:border-[var(--color-accent)] cursor-pointer"
              title="Season"
              aria-label="Season"
            >
              <option value={state.season}>{state.season}</option>
              {pastSeasons.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          )}
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: "division", label: "Division" },
              { value: "conference", label: "Conference" },
              { value: "league", label: "League" },
            ]}
          />
        </div>
      </div>

      {!showSeeds && viewingSeason === state.season &&
        <p className="text-sm text-[var(--color-muted)]">Order is provisional until the first results come in.</p>}
      {tab === "division" && (
        <div className="grid gap-4 lg:grid-cols-2">
          {[...DIVISIONS].sort((a,b) => Number(b === state.teams[userId].division) - Number(a === state.teams[userId].division)).map((d) => (
            <Card key={d} title={divisionName(d)} padded={false}>
              <Table head={fullHead} cols={fullCols} widths={DIVISION_WIDTHS}>
                {divisionStandings(state, d, viewingSeason).map((r) => fullRow(r))}
              </Table>
            </Card>
          ))}
        </div>
      )}

      {tab === "conference" && (
        <div className="grid gap-4 xl:grid-cols-2">
          {CONFERENCES.map((conf) => {
            const rows = conferenceStandings(state, conf, viewingSeason);
            return (
              <Card key={conf} title={conferenceName(conf)} subtitle="Top seven seeds make the playoffs" padded={false}>
                <Table head={[L("Team"), "Rec", "PCT", "PF", "PA", "DIFF", "CONF"]} cols={["key", "key", "key", "sm", "sm", "key", "sm"]} widths={["100%", "4.5rem", "3.5rem", "3.25rem", "3.25rem", "3.5rem", "4.25rem"]}>
                  {rows.map((r, i) => {
                    const node = (
                      <Row key={r.teamId} highlight={r.teamId === userId}>
                        <Cell align="left">{teamCell(r.teamId, String(i + 1))}</Cell>
                        <Cell>{recordString(r)}</Cell>
                        <Cell>{pct(r)}</Cell>
                        <Cell>{r.pf}</Cell>
                        <Cell>{r.pa}</Cell>
                        <Cell
                          className={
                            r.pf - r.pa > 0
                              ? "text-[var(--color-good)]"
                              : r.pf - r.pa < 0
                                ? "text-[var(--color-bad)]"
                                : ""
                          }
                        >
                          {diff(r)}
                        </Cell>
                        <Cell>{subRecord(r.confW, r.confL, r.confT)}</Cell>
                      </Row>
                    );
                    if (i !== 6) return node;
                    return (
                      <Fragment key={`seg-${r.teamId}`}>
                        {node}
                        <tr className="bg-[var(--color-surface-2)]">
                          <td
                            colSpan={7}
                            className="py-1 px-2.5 text-[11px] uppercase tracking-wider text-[var(--color-faint)] border-y border-dashed border-[var(--color-accent)]/50"
                          >
                            Playoff cut line
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </Table>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "league" && (
        <Card title="League" subtitle="All 32 teams by record" padded={false}>
          <Table
            head={
              showSeeds
                ? [L("Team"), "Seed", "W", "L", "T", "PCT", "PF", "PA", "DIFF", "DIV", "CONF"]
                : [L("Team"), "W", "L", "T", "PCT", "PF", "PA", "DIFF", "DIV", "CONF"]
            }
            cols={showSeeds ? ["key", "key", ...fullCols.slice(1)] : fullCols}
          >
            {leagueStandings(state, viewingSeason).map((r, i) => {
              const seed = seeds.get(r.teamId);
              return (
                <Row key={r.teamId} highlight={r.teamId === userId}>
                  <Cell align="left">{teamCell(r.teamId, String(i + 1))}</Cell>
                  {showSeeds && (
                    <Cell>
                      {seed !== undefined ? (
                        <Pill tone="good">{seed}</Pill>
                      ) : (
                        <span className="text-[var(--color-faint)]">—</span>
                      )}
                    </Cell>
                  )}
                  <Cell>{r.w}</Cell>
                  <Cell>{r.l}</Cell>
                  <Cell>{r.t}</Cell>
                  <Cell>{pct(r)}</Cell>
                  <Cell>{r.pf}</Cell>
                  <Cell>{r.pa}</Cell>
                  <Cell
                    className={cx(
                      r.pf - r.pa > 0 && "text-[var(--color-good)]",
                      r.pf - r.pa < 0 && "text-[var(--color-bad)]"
                    )}
                  >
                    {diff(r)}
                  </Cell>
                  <Cell>{subRecord(r.divW, r.divL, r.divT)}</Cell>
                  <Cell>{subRecord(r.confW, r.confL, r.confT)}</Cell>
                </Row>
              );
            })}
          </Table>
        </Card>
      )}
    </TeamScreen>
  );
}
