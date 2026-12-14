"use client";

import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import { GameRead } from "@/components/GameRead";
import { divisionName } from "@/lib/core/names";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ReactNode, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import {
  PlayerGameStat, SeasonStatLine, Team, TeamGameStats, isHarsh, weatherLabel,
} from "@/lib/core/types";
import { roundLabel } from "@/lib/core/season/playoffs";
import {
  clockString, fgPct, krAverage, passerRating, prAverage, puntAverage, ypc, ypr,
} from "@/lib/core/season/stats";
import { playerMap } from "@/lib/core/select";
import { PlayArt } from "@/components/PlayArt";
import {
  Card, Cell, Empty, Pill, PlayerLink, PosBadge, Row, Stat, Table, Tabs, TeamMark, cx,
} from "@/components/ui";
import {
  clockLabel, downDistance, driveBar, drivePlays, driveResultLabelFor, driveResultTone,
  formatVisiblePlay, quarterLabel, spotLabel, visiblePlays,
} from "@/lib/view/playByPlay";
import { fmtInt, fmtSigned } from "@/lib/view/format";

/**
 * Full box score for a single game.
 *
 * Everything on this page is read out of `game.boxScore` — the same object the
 * simulation wrote when the game was played — so a recap can never disagree
 * with the season totals that were folded from it.
 */

/** Left-aligned header cell (Table right-aligns everything after column 0). */
function L(label: string) {
  return <span className="block text-left">{label}</span>;
}

/** DOM id shared by a Drive Chart row and its Play-by-Play group. */
function pbpDriveId(n: number): string {
  return `pbp-drive-${n}`;
}

/**
 * Put `target` at the top of the play-by-play scroller, then bring that
 * scroller below the sticky shell header when it is off screen.
 */
function revealDriveSnaps(scroller: HTMLElement, target: HTMLElement) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
  const top =
    target.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop;
  scroller.scrollTo({ top, behavior });
  const headerH = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
  const pad = headerH + 12;
  const rect = scroller.getBoundingClientRect();
  if (rect.top < pad || rect.bottom > window.innerHeight - 12) {
    window.scrollTo({
      top: Math.max(0, rect.top + window.scrollY - pad),
      behavior,
    });
  }
}

/** Rest is only worth mentioning when it is not an ordinary week. */
function restLabel(days: number): string | null {
  if (days >= 13) return "off a bye";
  if (days <= 4) return "short week";
  return null;
}

/**
 * Derived-stat helpers are written against a season line; a single game's line
 * is the same shape minus the season bookkeeping, so widen rather than
 * duplicate the formulas.
 */
function asLine(gs: PlayerGameStat): SeasonStatLine {
  return { ...gs, season: 0, teamId: gs.teamId, games: 1, gamesStarted: gs.started ? 1 : 0 };
}

interface Group {
  key: string;
  label: string;
  head: ReactNode[];
  qualifies: (s: PlayerGameStat) => boolean;
  rank: (s: PlayerGameStat) => number;
  cells: (s: PlayerGameStat) => ReactNode;
}

/** Header gloss for an abbreviation. `blk` is field goals and extra points only. */
function HeaderTip({ label, tip }: { label: string; tip: string }) {
  return (
    <abbr title={tip} className="no-underline cursor-help">
      {label}
    </abbr>
  );
}

const GROUPS: Group[] = [
  {
    key: "passing",
    label: "Passing",
    head: ["Cmp/Att", "Yds", "TD", "INT", "Lng", "Sk", "Rtg"],
    qualifies: (s) => s.passAtt > 0,
    rank: (s) => s.passYds,
    cells: (s) => (
      <>
        <Cell>{s.passCmp}/{s.passAtt}</Cell>
        <Cell className="font-semibold">{fmtInt(s.passYds)}</Cell>
        <Cell>{s.passTd}</Cell>
        <Cell>{s.passInt}</Cell>
        <Cell>{s.passLong > 0 ? s.passLong : "—"}</Cell>
        <Cell>{s.sacked}-{s.sackYds}</Cell>
        <Cell>{passerRating(asLine(s)).toFixed(1)}</Cell>
      </>
    ),
  },
  {
    key: "rushing",
    label: "Rushing",
    head: ["Att", "Yds", "YPC", "TD", "Lng", "Fum/Lost"],
    qualifies: (s) => s.rushAtt > 0,
    rank: (s) => s.rushYds,
    cells: (s) => (
      <>
        <Cell>{s.rushAtt}</Cell>
        <Cell className="font-semibold">{fmtInt(s.rushYds)}</Cell>
        <Cell>{ypc(asLine(s)).toFixed(1)}</Cell>
        <Cell>{s.rushTd}</Cell>
        <Cell>{s.rushLong > 0 ? s.rushLong : "—"}</Cell>
        <Cell>{s.fumbles}/{s.fumblesLost}</Cell>
      </>
    ),
  },
  {
    key: "receiving",
    label: "Receiving",
    head: ["Tgt", "Rec", "Yds", "YPR", "TD", "Lng"],
    qualifies: (s) => s.targets > 0,
    rank: (s) => s.recYds,
    cells: (s) => (
      <>
        <Cell>{s.targets}</Cell>
        <Cell>{s.rec}</Cell>
        <Cell className="font-semibold">{fmtInt(s.recYds)}</Cell>
        <Cell>{ypr(asLine(s)).toFixed(1)}</Cell>
        <Cell>{s.recTd}</Cell>
        <Cell>{s.recLong > 0 ? s.recLong : "—"}</Cell>
      </>
    ),
  },
  {
    key: "defense",
    label: "Defense",
    head: [
      "Tkl", "TFL", "Sacks", "INT", "INT Yds", "PD", "FF", "FR",
      <HeaderTip key="blk" label="Blk" tip="Blocked kicks (FG, PAT)" />,
      "TD",
    ],
    qualifies: (s) =>
      s.tackles > 0 || s.sacks > 0 || s.ints > 0 || s.tfl > 0 ||
      s.passDef > 0 || s.ff > 0 || s.fr > 0 || s.defTd > 0 || s.blk > 0,
    rank: (s) => s.tackles + s.sacks * 3 + s.ints * 4 + s.defTd * 6,
    cells: (s) => (
      <>
        <Cell className="font-semibold">{s.tackles}</Cell>
        <Cell>{s.tfl}</Cell>
        <Cell>{s.sacks.toFixed(1)}</Cell>
        <Cell>{s.ints}</Cell>
        <Cell>{s.intYds}</Cell>
        <Cell>{s.passDef}</Cell>
        <Cell>{s.ff}</Cell>
        <Cell>{s.fr}</Cell>
        <Cell>{s.blk ?? 0}</Cell>
        <Cell>{s.defTd}</Cell>
      </>
    ),
  },
  {
    key: "kicking",
    label: "Kicking",
    head: ["FG", "Pct", "Long", "XP"],
    qualifies: (s) => s.fga > 0 || s.xpa > 0,
    rank: (s) => s.fgm * 3 + s.xpm,
    cells: (s) => (
      <>
        <Cell className="font-semibold">{s.fgm}/{s.fga}</Cell>
        <Cell>{s.fga > 0 ? fgPct(asLine(s)).toFixed(1) : "—"}</Cell>
        <Cell>{s.longFg > 0 ? s.longFg : "—"}</Cell>
        <Cell>{s.xpm}/{s.xpa}</Cell>
      </>
    ),
  },
  {
    key: "punting",
    label: "Punting",
    head: ["Punts", "Yds", "Avg", "Lng", "In20"],
    qualifies: (s) => s.punts > 0,
    rank: (s) => s.punts,
    cells: (s) => (
      <>
        <Cell className="font-semibold">{s.punts}</Cell>
        <Cell>{fmtInt(s.puntYds)}</Cell>
        <Cell>{puntAverage(asLine(s)).toFixed(1)}</Cell>
        <Cell>{s.puntLong > 0 ? s.puntLong : "—"}</Cell>
        <Cell>{s.puntsInside20}</Cell>
      </>
    ),
  },
  {
    key: "returns",
    label: "Returns",
    head: [
      "KR", "KR Yds", "KR Avg", "KR Lng", "KR TD",
      "PR", "PR Yds", "PR Avg", "PR Lng", "PR TD",
    ],
    qualifies: (s) => s.kr > 0 || s.pr > 0,
    rank: (s) => s.krYds + s.prYds,
    cells: (s) => (
      <>
        <Cell className="font-semibold">{s.kr}</Cell>
        <Cell>{fmtInt(s.krYds)}</Cell>
        <Cell>{s.kr > 0 ? krAverage(asLine(s)).toFixed(1) : "—"}</Cell>
        <Cell>{s.krLong > 0 ? s.krLong : "—"}</Cell>
        <Cell>{s.krTd}</Cell>
        <Cell className="font-semibold">{s.pr}</Cell>
        <Cell>{fmtInt(s.prYds)}</Cell>
        <Cell>{s.pr > 0 ? prAverage(asLine(s)).toFixed(1) : "—"}</Cell>
        <Cell>{s.prLong > 0 ? s.prLong : "—"}</Cell>
        <Cell>{s.prTd}</Cell>
      </>
    ),
  },
];

interface ComparisonRow {
  label: string;
  value: (t: TeamGameStats) => string | number;
  /** Positive means the away team had the better of it; 0 means neither side. */
  edge: (a: TeamGameStats, h: TeamGameStats) => number;
}

const COMPARISON: ComparisonRow[] = [
  { label: "Total Yards", value: (t) => t.totalYards, edge: (a, h) => a.totalYards - h.totalYards },
  { label: "Passing Yards", value: (t) => t.passYards, edge: (a, h) => a.passYards - h.passYards },
  { label: "Rushing Yards", value: (t) => t.rushYards, edge: (a, h) => a.rushYards - h.rushYards },
  { label: "First Downs", value: (t) => t.firstDowns, edge: (a, h) => a.firstDowns - h.firstDowns },
  {
    label: "— Pass / Rush / Penalty",
    value: (t) => `${t.passFirstDowns}-${t.rushFirstDowns}-${t.penaltyFirstDowns}`,
    edge: () => 0,
  },
  {
    label: "Third Down",
    value: (t) => `${t.thirdDownConv}/${t.thirdDownAtt}`,
    edge: (a, h) => rate(a.thirdDownConv, a.thirdDownAtt) - rate(h.thirdDownConv, h.thirdDownAtt),
  },
  {
    label: "Fourth Down",
    value: (t) => `${t.fourthDownConv}/${t.fourthDownAtt}`,
    edge: (a, h) => rate(a.fourthDownConv, a.fourthDownAtt) - rate(h.fourthDownConv, h.fourthDownAtt),
  },
  {
    label: "Red Zone (TD/Trips)",
    value: (t) => `${t.redZoneTd}/${t.redZoneAtt}`,
    edge: (a, h) => rate(a.redZoneTd, a.redZoneAtt) - rate(h.redZoneTd, h.redZoneAtt),
  },
  {
    label: "Sacks Allowed",
    value: (t) => `${t.sacksAllowed}-${t.sackYardsAllowed}`,
    edge: (a, h) => h.sacksAllowed - a.sacksAllowed,
  },
  { label: "Turnovers", value: (t) => t.turnovers, edge: (a, h) => h.turnovers - a.turnovers },
  { label: "Giveaways", value: (t) => t.giveaways, edge: (a, h) => h.giveaways - a.giveaways },
  { label: "Takeaways", value: (t) => t.takeaways, edge: (a, h) => a.takeaways - h.takeaways },
  { label: "Total Plays", value: (t) => t.plays, edge: (a, h) => a.plays - h.plays },
  { label: "Possessions", value: (t) => t.possessions, edge: () => 0 },
  {
    label: "Time of Possession",
    value: (t) => clockString(t.timeOfPossession),
    edge: (a, h) => a.timeOfPossession - h.timeOfPossession,
  },
  {
    label: "Penalties",
    value: (t) => `${t.penalties}-${t.penaltyYards}`,
    edge: (a, h) => h.penaltyYards - a.penaltyYards,
  },
];

/** Conversion rate guarding against the zero-attempt case. */
function rate(made: number, att: number): number {
  return att === 0 ? 0 : made / att;
}

/**
 * A box score is three reads: how the game went, how each drive went, and who
 * did what. One at a time, so the page is a screen or two and not ten.
 */
type BoxView = "summary" | "drives" | "players";

export default function GamePage() {
  const params = useParams<{ id: string }>();
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const raw = params?.id;
  const id = Number(Array.isArray(raw) ? raw[0] : raw);
  const [driveFocus, setDriveFocus] = useState<{ gameId: number; n: number } | null>(null);
  const [view, setView] = useState<BoxView>("summary");
  const [artKey, setArtKey] = useState<string | null>(null);
  const pbpScroller = useRef<HTMLDivElement>(null);
  const driveNodes = useRef(new Map<number, HTMLDivElement>());
  const selectedDrive = driveFocus?.gameId === id ? driveFocus.n : null;

  if (!state) return null;
  void rev; // re-render on every mutation; GameState is mutated in place
  const game = Number.isFinite(id) ? state.games.find((g) => g.id === id) : undefined;

  if (!game) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Box Score</h1>
        <Card>
          <Empty
            title="That game is not in this franchise."
            hint="Only the current season's games are kept in full. Older results live in the league history."
            action={
              <Link href="/schedule" className="text-xs text-[var(--color-info)] hover:underline">
                Back to the schedule
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const home = state.teams[game.homeId];
  const away = state.teams[game.awayId];

  if (!game.played || !game.boxScore) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">
          {away.city} {away.name} at {home.city} {home.name}
        </h1>
        <Card>
          <Empty
            title="This game has not been played yet."
            hint={`Scheduled for ${game.playoffRound ? roundLabel(game.playoffRound) : `week ${game.week}`}. Advance the season to play it.`}
            action={
              <Link href="/schedule" className="text-xs text-[var(--color-info)] hover:underline">
                Back to the schedule
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const box = game.boxScore;
  const conditions = game.conditions;
  const homeRest = conditions ? restLabel(conditions.homeRest) : null;
  const awayRest = conditions ? restLabel(conditions.awayRest) : null;
  const players = playerMap(state);
  const nameOf = (id: number) => {
    const p = players.get(id);
    return p ? p.lastName : "";
  };
  const playSides = {
    abbr: (pid: number) => state.teams[pid]?.abbr ?? "?",
    homeId: game.homeId,
    awayId: game.awayId,
  };
  const shownPlays = box.plays ? visiblePlays(box.plays) : [];
  const userTeamId = state.userTeamId;
  const homeWon = game.homeScore > game.awayScore;
  const awayWon = game.awayScore > game.homeScore;

  const periods = Math.max(box.quarters.home.length, box.quarters.away.length, 4);
  const periodLabels = Array.from({ length: periods }, (_, i) => quarterLabel(i + 1));
  const pbpLinked = !!box.plays?.length;
  const hasDrives = !!(box.drives?.length || box.plays?.length);
  const driveSource = {
    plays: box.plays,
    scoringPlays: box.scoringPlays,
    drives: box.drives,
  };
  const shown: BoxView = !hasDrives && view === "drives" ? "summary" : view;

  function jumpToDrive(n: number) {
    setDriveFocus({ gameId: id, n });
    const scroller = pbpScroller.current;
    const target = driveNodes.current.get(n);
    if (scroller && target) revealDriveSnaps(scroller, target);
  }

  function teamHeading(t: Team, score: number, won: boolean) {
    return (
      <div className="flex items-center gap-3 min-w-0">
        <TeamMark team={t} size={40} />
        <div className="min-w-0">
          <div
            className={cx(
              "text-sm truncate",
              won && "font-semibold",
              t.id === userTeamId && "text-[var(--color-info)]"
            )}
          >
            {t.city} {t.name}
          </div>
          <div className="text-xs text-[var(--color-faint)] uppercase tracking-wider">
            {divisionName(t.division)}
          </div>
        </div>
        <div className={cx("text-2xl tnum ml-3", won ? "font-semibold" : "text-[var(--color-muted)]")}>
          {score}
        </div>
      </div>
    );
  }

  function rowsFor(grp: Group, teamId: number) {
    return box.players
      .filter((s) => s.teamId === teamId && grp.qualifies(s))
      .sort((a, b) => grp.rank(b) - grp.rank(a) || a.playerId - b.playerId);
  }

  function GroupTable({ grp, rows }: { grp: Group; rows: PlayerGameStat[] }) {
    return (
      <Table head={[L("Player"), ...grp.head]}>
        {rows.map((s) => {
          const p = players.get(s.playerId);
          return (
            <Row key={`${grp.key}-${s.playerId}`}>
              <Cell align="left">
                {p ? (
                  <span className="flex items-center gap-2 min-w-0">
                    <PosBadge pos={p.pos} />
                    <PlayerLink p={p} className="min-w-0" />
                    {s.started && <Pill tone="info" title="Started the game">Starter</Pill>}
                    {s.twoPtAtt > 0 && (
                      <Pill tone={s.twoPtMade > 0 ? "good" : "default"}>
                        2PT {s.twoPtMade}/{s.twoPtAtt}
                      </Pill>
                    )}
                  </span>
                ) : (
                  <span className="text-[var(--color-faint)]">Unknown player</span>
                )}
              </Cell>
              {grp.cells(s)}
            </Row>
          );
        })}
      </Table>
    );
  }

  function TeamPlayerStats({ t }: { t: Team }) {
    const rows = box.players.filter((s) => s.teamId === t.id);
    if (rows.length === 0) {
      return (
        <Card title={`${t.city} ${t.name}`} padded={false}>
          <Empty title="No individual stats were recorded for this team." />
        </Card>
      );
    }
    // Returns carries a kick column and a punt column. Beside the other club
    // that table is wider than the card, so PR Lng scrolls out of sight.
    // It renders once, full width, under both clubs.
    const sections = GROUPS.filter((grp) => grp.key !== "returns")
      .map((grp) => ({ grp, rows: rowsFor(grp, t.id) }))
      .filter((s) => s.rows.length > 0);

    return (
      <Card
        title={
          <span className="flex items-center gap-2">
            <TeamMark team={t} size={20} />
            {t.city} {t.name}
          </span>
        }
        subtitle={`${rows.length} players with snaps`}
        actions={t.id === userTeamId ? <Pill tone="accent">Your team</Pill> : undefined}
        padded={false}
      >
        {sections.length === 0 ? (
          <Empty title="Nobody recorded a counting stat in this game." />
        ) : (
          sections.map(({ grp, rows: group }) => (
            <div key={grp.key} className="border-b border-[var(--color-line-soft)] last:border-0">
              <div className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                {grp.label}
              </div>
              <GroupTable grp={grp} rows={group} />
            </div>
          ))
        )}
        {(() => {
          const scratches = (box.inactives ?? [])
            .map((id) => players.get(id))
            .filter((p): p is NonNullable<typeof p> => !!p && p.teamId === t.id);
          if (scratches.length === 0) return null;
          return (
            <div className="border-t border-[var(--color-line-soft)]">
              <div className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                Inactive · 0 snaps
              </div>
              <div className="divide-y divide-[var(--color-line-soft)]">
                {scratches.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <PosBadge pos={p.pos} />
                    <PlayerLink p={p} className="min-w-0" />
                    <Pill>inactive</Pill>
                    <span className="ml-auto text-xs text-[var(--color-muted)] tnum">0 snaps</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </Card>
    );
  }

  function ReturnsBoard() {
    const grp = GROUPS.find((g) => g.key === "returns");
    if (!grp) return null;
    const blocks = [away, home]
      .map((t) => ({ t, rows: rowsFor(grp, t.id) }))
      .filter((b) => b.rows.length > 0);
    if (blocks.length === 0) return null;
    return (
      <Card title="Returns" subtitle="Kickoff and punt returns" padded={false}>
        {blocks.map(({ t, rows }) => (
          <div
            key={t.id}
            className="border-b border-[var(--color-line-soft)] last:border-0"
            data-box-group="returns"
          >
            <div className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-[var(--color-faint)] flex items-center gap-2">
              <TeamMark team={t} size={16} />
              <span className={cx(t.id === userTeamId && "text-[var(--color-info)]")}>{t.abbr}</span>
              <span className="normal-case tracking-normal">{t.city} {t.name}</span>
            </div>
            <GroupTable grp={grp} rows={rows} />
          </div>
        ))}
      </Card>
    );
  }

  return (
    <TeamScreen team={away} title="Box Score" opponent={home} venue={home} compact
      links={<>
        <DeskLink href="/week">Week</DeskLink>
        <DeskLink href="/stats">Stats</DeskLink>
      </>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>

          <p className="text-xs text-[var(--color-muted)] mt-0.5 tnum">
            {game.season} ·{" "}
            {game.playoffRound ? roundLabel(game.playoffRound) : `Week ${game.week}`} · Final
          </p>
        </div>
        <Link href="/schedule" className="text-xs text-[var(--color-info)] hover:underline">
          Full schedule
        </Link>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          {teamHeading(away, game.awayScore, awayWon)}
          <span className="text-xs text-[var(--color-faint)] uppercase tracking-wider">at</span>
          {teamHeading(home, game.homeScore, homeWon)}
        </div>
        {conditions && (
          <div className="mt-3 pt-3 border-t border-[var(--color-line-soft)] flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--color-muted)]">
            <span className="tnum">{weatherLabel(conditions.weather)}</span>
            {isHarsh(conditions.weather) && <Pill tone="warn">Tough conditions</Pill>}
            {awayRest && <span>{away.abbr} {awayRest}</span>}
            {homeRest && <span>{home.abbr} {homeRest}</span>}
          </div>
        )}
      </Card>

      <Tabs
        value={shown}
        onChange={setView}
        options={[
          { value: "summary" as BoxView, label: "Summary" },
          ...(hasDrives ? [{ value: "drives" as BoxView, label: "Drives & plays" }] : []),
          { value: "players" as BoxView, label: "Player stats" },
        ]}
      />

      {shown === "summary" && (<>
      <GameRead box={box} home={home} away={away} focus={userTeamId} />
      <Card title="Linescore" padded={false}>
        <Table head={[L("Team"), ...periodLabels, "T"]}>
          {[
            { t: away, line: box.quarters.away, total: game.awayScore, won: awayWon },
            { t: home, line: box.quarters.home, total: game.homeScore, won: homeWon },
          ].map(({ t, line, total, won }) => (
            <Row key={t.id} highlight={t.id === userTeamId}>
              <Cell align="left">
                <span className="flex items-center gap-2">
                  <TeamMark team={t} size={20} />
                  <span className={cx("truncate", won && "font-semibold")}>{t.abbr}</span>
                </span>
              </Cell>
              {periodLabels.map((_, i) => (
                <Cell key={i}>{line[i] ?? 0}</Cell>
              ))}
              <Cell className={cx(won && "font-semibold")}>{total}</Cell>
            </Row>
          ))}
        </Table>
      </Card>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Stat
          label="Total Yards"
          value={`${box.away.totalYards} — ${box.home.totalYards}`}
          sub={`${away.abbr} — ${home.abbr}`}
        />
        <Stat
          label="Turnovers"
          value={`${box.away.turnovers} — ${box.home.turnovers}`}
          sub={`${away.abbr} — ${home.abbr}`}
        />
        <Stat
          label="Third Down"
          value={`${box.away.thirdDownConv}/${box.away.thirdDownAtt} — ${box.home.thirdDownConv}/${box.home.thirdDownAtt}`}
          sub={`${away.abbr} — ${home.abbr}`}
        />
        <Stat
          label="Plays"
          value={`${box.away.plays} — ${box.home.plays}`}
          sub={`${away.abbr} — ${home.abbr}`}
        />
        <Stat
          label="Time of Poss."
          value={`${clockString(box.away.timeOfPossession)} — ${clockString(box.home.timeOfPossession)}`}
          sub={`${away.abbr} — ${home.abbr}`}
        />
      </div>

      <Card title="Team Stats" padded={false}>
        <Table head={[L("Stat"), away.abbr, home.abbr]} widths={["100%", "7rem", "7rem"]} className="max-w-3xl">
          {COMPARISON.map((c) => {
            const diff = c.edge(box.away, box.home);
            return (
              <Row key={c.label}>
                <Cell align="left" className="text-[var(--color-muted)]">{c.label}</Cell>
                <Cell className={cx(diff > 0 && "font-semibold text-[var(--color-good)]")}>
                  {c.value(box.away)}
                </Cell>
                <Cell className={cx(diff < 0 && "font-semibold text-[var(--color-good)]")}>
                  {c.value(box.home)}
                </Cell>
              </Row>
            );
          })}
        </Table>
      </Card>

      <Card title="Scoring Summary" padded={false}>
        {box.scoringPlays.length === 0 ? (
          <Empty title="Nobody scored in this game." hint="A scoreless final is rare, but it counts." />
        ) : (
          <Table head={[L("Time"), L("Play"), away.abbr, home.abbr]}>
            {box.scoringPlays.map((sp, i) => {
              const t = state.teams[sp.teamId];
              return (
                <Row key={i} highlight={sp.teamId === userTeamId}>
                  <Cell align="left" className="whitespace-nowrap text-[var(--color-muted)]">
                    {quarterLabel(sp.q)} {clockLabel(sp.clock)}
                  </Cell>
                  <Cell align="left">
                    <span className="flex items-center gap-2 min-w-0">
                      <TeamMark team={t} size={20} />
                      <span className="truncate">{sp.desc}</span>
                    </span>
                  </Cell>
                  <Cell className={cx(sp.teamId === away.id && "font-semibold")}>{sp.awayScore}</Cell>
                  <Cell className={cx(sp.teamId === home.id && "font-semibold")}>{sp.homeScore}</Cell>
                </Row>
              );
            })}
          </Table>
        )}
      </Card>

      </>)}

      {shown === "drives" && (
      <div className="grid gap-4 items-start xl:grid-cols-2">
      {(box.drives?.length || box.plays?.length) ? (
        <Card
          title="Drive Chart"
          subtitle={
            box.drives
              ? `${box.drives.length} possessions${pbpLinked ? " · select a possession to jump to its snaps" : ""}`
              : "Built from the play log"
          }
          padded={false}
        >
          {(box.drives ?? []).length === 0 ? (
            <Empty title="No drives were recorded for this game." />
          ) : (
            <div className="divide-y divide-[var(--color-line-soft)]" data-drive-chart={pbpLinked ? "linked" : "static"}>
              {(box.drives ?? []).map((d) => {
                const t = state.teams[d.offenseId];
                const bar = driveBar(d);
                const tone = driveResultTone(d.result);
                const tag = driveResultLabelFor(d, driveSource);
                const selected = pbpLinked && selectedDrive === d.n;
                const row = (
                  <>
                    <div className="flex items-center gap-2 text-sm">
                      <span className={cx("text-xs tnum w-6", selected ? "text-[var(--color-info)]" : "text-[var(--color-faint)]")}>
                        {d.n}
                      </span>
                      <TeamMark team={t} size={18} />
                      <span className="font-medium">{t.abbr}</span>
                      <span className="text-xs text-[var(--color-muted)] tnum">
                        {quarterLabel(d.q)} {clockLabel(d.clock)} · {spotLabel(d.startYl)}
                      </span>
                      <span className="ml-auto flex items-center gap-2">
                        <span className="text-xs tnum text-[var(--color-muted)]">
                          {d.plays} play{d.plays === 1 ? "" : "s"} · {fmtSigned(d.yards)}
                        </span>
                        <Pill tone={tone}>{tag}</Pill>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-[var(--color-surface-3)] relative overflow-hidden">
                      <div
                        className="absolute inset-y-0 rounded-full opacity-80"
                        style={{ left: `${bar.left}%`, width: `${bar.width}%`, background: t.primary }}
                      />
                    </div>
                  </>
                );
                const rowClass = cx(
                  "px-3 py-2.5 text-left",
                  selected
                    ? "bg-[var(--color-accent-dim)] shadow-[inset_3px_0_0_var(--color-accent)]"
                    : d.offenseId === userTeamId
                      ? "bg-[var(--color-accent-dim)]/30"
                      : "bg-transparent",
                );
                if (!pbpLinked) {
                  return (
                    <div key={d.n} className={rowClass}>
                      {row}
                    </div>
                  );
                }
                return (
                  <button
                    key={d.n}
                    type="button"
                    className={cx(
                      rowClass,
                      "block w-full border-0 font-[inherit] text-[var(--color-text)] cursor-pointer",
                      !selected && "hover:bg-[var(--color-surface-2)]",
                      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-accent)]",
                    )}
                    aria-current={selected ? "true" : undefined}
                    aria-controls={pbpDriveId(d.n)}
                    aria-label={`Drive ${d.n}, ${t.abbr}, ${tag}, ${d.plays} plays. Show snaps in play by play`}
                    data-drive-n={d.n}
                    data-selected={selected ? "true" : "false"}
                    onClick={() => jumpToDrive(d.n)}
                  >
                    {row}
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      ) : null}

      {box.plays && box.plays.length > 0 ? (
        <Card
          title="Play by Play"
          subtitle={`${shownPlays.length} snaps`}
          padded={false}
          className="xl:sticky xl:top-28"
        >
          <div
            ref={pbpScroller}
            className="divide-y divide-[var(--color-line-soft)] max-h-[32rem] xl:max-h-[calc(100vh-14rem)] overflow-y-auto"
            tabIndex={0}
          >
            {(box.drives ?? []).length > 0
              ? (box.drives ?? []).map((d) => {
                  const t = state.teams[d.offenseId];
                  const snaps = visiblePlays(drivePlays(box.plays!, d));
                  const on = selectedDrive === d.n;
                  return (
                    <div
                      key={`pbp-${d.n}`}
                      id={pbpDriveId(d.n)}
                      ref={(el) => {
                        if (el) driveNodes.current.set(d.n, el);
                        else driveNodes.current.delete(d.n);
                      }}
                      data-drive-n={d.n}
                      data-selected={on ? "true" : "false"}
                    >
                      <div
                        className={cx(
                          "px-3 py-1.5 text-[11px] uppercase tracking-wider flex items-center gap-2",
                          on
                            ? "text-[var(--color-info)] bg-[var(--color-accent-dim)] shadow-[inset_3px_0_0_var(--color-accent)]"
                            : "text-[var(--color-faint)] bg-[var(--color-surface-2)]",
                        )}
                      >
                        <TeamMark team={t} size={16} />
                        Drive {d.n} · {t.abbr} · {driveResultLabelFor(d, driveSource)}
                      </div>
                      {snaps.map((row, i) => (
                        <div key={`${d.n}-${i}`}>
                        <div
                          data-snap="true"
                          role="button"
                          tabIndex={0}
                          aria-expanded={artKey === `${d.n}-${i}`}
                          onClick={() => setArtKey(artKey === `${d.n}-${i}` ? null : `${d.n}-${i}`)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Enter" || ev.key === " ") {
                              ev.preventDefault();
                              setArtKey(artKey === `${d.n}-${i}` ? null : `${d.n}-${i}`);
                            }
                          }}
                          className={cx(
                            "px-3 py-1.5 text-sm flex gap-3 cursor-pointer",
                            on
                              ? "bg-[var(--color-accent-dim)] shadow-[inset_3px_0_0_var(--color-accent)]"
                              : row.event.offenseId === userTeamId && "bg-[var(--color-accent-dim)]/20",
                          )}
                        >
                          <span className="text-xs text-[var(--color-faint)] tnum whitespace-nowrap w-16">
                            {quarterLabel(row.event.q)} {clockLabel(row.event.clock)}
                          </span>
                          <span className="text-xs text-[var(--color-muted)] tnum whitespace-nowrap w-16">
                            {downDistance(row.event)}
                          </span>
                          <span className="min-w-0 truncate">{formatVisiblePlay(row, nameOf, playSides)}</span>
                        </div>
                        {artKey === `${d.n}-${i}` && (
                          <div className="px-3 pb-2">
                            <PlayArt event={row.event} leftTeamId={game.awayId} />
                          </div>
                        )}
                        </div>
                      ))}
                    </div>
                  );
                })
              : shownPlays.map((row, i) => (
                  <div key={i} className="px-3 py-1.5 text-sm flex gap-3">
                    <span className="text-xs text-[var(--color-faint)] tnum whitespace-nowrap">
                      {quarterLabel(row.event.q)} {clockLabel(row.event.clock)}
                    </span>
                    <span className="min-w-0 truncate">{formatVisiblePlay(row, nameOf, playSides)}</span>
                  </div>
                ))}
          </div>
        </Card>
      ) : null}
      </div>
      )}

      {shown === "players" && (
      <div className="space-y-4">
        <div className="grid gap-4 xl:grid-cols-2">
          <TeamPlayerStats t={away} />
          <TeamPlayerStats t={home} />
        </div>
        <ReturnsBoard />
      </div>
      )}
    </TeamScreen>
  );
}
