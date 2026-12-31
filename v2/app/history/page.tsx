"use client";

import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useGame } from "@/lib/store/game";
import {
  HofReason,
  presentFranchiseHistory,
  presentLeagueHall,
  reasonLine,
} from "@/lib/core/hallOfFame";
import { retireUserNumber, userRetireCandidates } from "@/lib/core/jersey";
import { DifficultyHistory } from "@/components/DifficultyPanel";
import { DecisionLedger } from "@/components/DecisionLedger";
import {
  Button, Card, Cell, Empty, Pill, PlayerLink, PosBadge, Row, Stat, Table, TeamMark,
} from "@/components/ui";

/**
 * Franchise archive, league Hall of Fame, and the retired-numbers wall.
 *
 * Induction writes happen in recap. Retiring a number is the one user
 * write on this page — one per season.
 */

function L(label: string) {
  return <span className="block text-left">{label}</span>;
}

function reasonTone(r: HofReason): "good" | "accent" | "warn" | "default" {
  if (r.kind === "champion") return "good";
  if (r.kind === "award") return "accent";
  if (r.kind === "leader") return "default";
  return "default";
}

export default function HistoryPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const [career, setCareer] = useState(false);
  const [retireId, setRetireId] = useState<string>("");

  const team = state?.teams[state.userTeamId];
  const retired = useMemo(
    () => (team?.retiredNumbers ?? []).slice().sort((a, b) => a.number - b.number),
    [team?.retiredNumbers, rev],
  );
  const candidates = useMemo(
    () => (state ? userRetireCandidates(state) : []),
    [state, rev],
  );

  // A link from Statistics should land on the archived leaders, even after hydration.
  useEffect(() => {
    if (!team) return;
    function revealSeason() {
      const hash = window.location.hash.slice(1);
      if (!/^season-\d+$/.test(hash)) return;
      const row = document.getElementById(hash);
      const details = row?.querySelector("details");
      if (details) details.open = true;
      row?.scrollIntoView({block: "start"});
    }
    revealSeason();
    window.addEventListener("hashchange", revealSeason);
    return () => window.removeEventListener("hashchange", revealSeason);
  }, [team?.id]);

  if (!state || !team) return null;
  void rev;

  const history = career ? { ...state, history: state.history.filter(row => row.gmTeamId != null) } : state;
  const view = presentFranchiseHistory(history, state.userTeamId, career ? "career" : "club");
  const clubLabel = (id?: number) => id == null ? "Unknown club" : state.teams[id].abbr;
  const league = presentLeagueHall(state);
  const selected = candidates.find(p => p.id === Number(retireId));
  const wearer = selected && state.players.find(p => p.teamId === state.userTeamId && p.number === selected.number);
  const retireUsed = state.jerseyRetireSeason === state.season;

  const span =
    view.firstSeason != null && view.lastSeason != null
      ? view.firstSeason === view.lastSeason
        ? `${view.firstSeason} season`
        : `${view.firstSeason}–${view.lastSeason} seasons`
      : "no seasons archived";

  return (
    <TeamScreen team={state.teams[state.userTeamId]} title="Franchise History"
      links={<>
        <DeskLink href="/standings">Standings</DeskLink>
        <DeskLink href="/recap">Recap</DeskLink>
      </>}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>

          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            {career ? "GM Career" : view.city + " " + view.name} · {span}
            {career && history.history.length < state.history.length && " · Years with no recorded GM club omitted"}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link href="/records" className="text-link">
            Record Book
          </Link>
          <Link href="/league" className="text-link">
            League archive
          </Link>
        </div>
      </div>

      <div className="flex gap-2">
        <Button size="sm" variant={career ? "ghost" : "primary"} onClick={() => setCareer(false)}>Club History</Button>
        <Button size="sm" variant={career ? "primary" : "ghost"} onClick={() => setCareer(true)}>GM Career</Button>
      </div>
      {career && <DifficultyHistory state={state} />}
      {view.years.length > 0 && <div className="season-strip" aria-label="Recent seasons">
        {view.years.slice(0,5).reverse().map(y => (
          <a key={y.season} href={`#season-${y.season}`}>
            <span>{clubLabel(y.standing?.teamId)} · {y.season}</span><strong>{y.record ?? "—"}</strong>
            <span>{y.champion ? "Champion" : y.finish ?? "—"}</span>
          </a>
        ))}
      </div>}

      <Card
        title="Seasons"
        subtitle={
          view.years.some((y) => y.pending)
            ? "The season on the review is the live champion. It is written when you continue."
            : "Records, finish, awards, and league leaders from the archive"
        }
        padded={false}
      >
        {view.emptyHistory ? (
          <Empty
            title="No seasons in the books yet."
            hint="Finish a season to start the archive. Awards and leaders are taken from that year's history row — nothing is invented here."
            action={
              <Link href="/" className="text-xs text-[var(--color-info)] hover:underline">
                Back to Hub
              </Link>
            }
          />
        ) : (
          <div className="divide-y divide-[var(--color-line-soft)]">
            {view.years.map(y => {
              const champ = state.teams[y.championId];
              return (
                <div key={y.season} id={`season-${y.season}`} className="scroll-mt-32 px-4 py-3 text-sm">
                  <div className="flex flex-wrap gap-x-4 gap-y-1 items-center">
                    <Link href={`/standings?season=${y.season}`} className="text-link">{y.season} ↗</Link>
                    <strong>{clubLabel(y.standing?.teamId)}</strong>
                    <strong className="tnum">{y.record ?? "—"}</strong>
                    <span>{y.finish ?? "—"}</span>
                    {(career || y.pending || state.history.find(r => r.season === y.season)?.gmTeamId === state.userTeamId) &&
                      <a className="text-link text-xs" href={`/history?season=${y.season}#ledger`}>GM decisions →</a>}
                    {y.pending && <Pill>Season Review</Pill>}
                    {y.champion ? <Pill tone="good">Champion</Pill> : y.runnerUp && <Pill>Runner-up</Pill>}
                  </div>
                  {y.awards.filter(a => a.teamId === y.standing?.teamId && a.player).map(a =>
                    <div key={a.key} className="mt-1 text-xs text-[var(--color-good)]">{a.label} · {a.player?.firstName} {a.player?.lastName}</div>)}
                  <details className="decision-filters mt-1">
                    <summary>League awards and leaders{champ && ` · Champion ${champ.abbr}`}</summary>
                    <div className="grid sm:grid-cols-2 gap-3 pt-3">
                    {y.awards.length === 0 ? (
                      <span className="text-[var(--color-faint)]">—</span>
                    ) : (
                      <span className="flex flex-wrap gap-x-2 gap-y-1">
                        {y.awards.map((a) => {
                          const club = a.teamId != null ? state.teams[a.teamId] : null;
                          return (
                            <span key={`${y.season}-${a.key}`} className="flex items-center gap-1 min-w-0">
                              <Pill tone="accent">{a.label}</Pill>
                              {a.player && <PlayerLink p={a.player} className="text-xs" />}
                              {club && (
                                <span className="inline-flex items-center gap-1 shrink-0">
                                  <TeamMark team={club} size={14} />
                                  <span className="text-[11px] text-[var(--color-faint)]">{club.abbr}</span>
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </span>
                    )}
                    {y.leaders.length === 0 ? (
                      <span className="text-[var(--color-faint)]">—</span>
                    ) : (
                      <span className="flex flex-col gap-0.5">
                        {y.leaders.map((l) => {
                          const club = l.teamId != null ? state.teams[l.teamId] : null;
                          return (
                            <span key={`${y.season}-${l.key}`} className="text-xs text-[var(--color-muted)] inline-flex flex-wrap items-center gap-1">
                              <span>
                                {l.label}
                                {l.value ? ` ${l.value}` : ""}
                                {l.player ? " · " : ""}
                              </span>
                              {l.player && <PlayerLink p={l.player} className="text-xs" />}
                              {club && (
                                <span className="inline-flex items-center gap-1 shrink-0">
                                  <TeamMark team={club} size={14} />
                                  <span className="text-[11px] text-[var(--color-faint)]">{club.abbr}</span>
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </span>
                    )}
                    </div>
                  </details>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <details className="decision-filters" open={!league.empty}>
        <summary>League Hall of Fame · {league.inducteeCount} inducted · {view.championships} {career ? "GM" : "club"} titles</summary>
      <Card
        title="League Hall of Fame"
        subtitle="One class a year, five seasons after retirement"
        padded={false}
      >
        {league.empty ? (
          <Empty
            title="No one has been inducted yet."
            hint={league.rule}
          />
        ) : (
          <ul className="divide-y divide-[var(--color-line-soft)]">
            {league.classes.map((clas) => (
              <li key={clas.season} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3 mb-2">
                  <h2 className="text-sm font-semibold">Class of {clas.season}</h2>
                  <span className="text-xs text-[var(--color-faint)] tnum">
                    {clas.inductees.length} inductee{clas.inductees.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {clas.inductees.map(({ entry, player }) => (
                    <div key={entry.playerId} className="flex items-center gap-2 min-w-0">
                      {player ? <PosBadge pos={player.pos} /> : null}
                      {player ? (
                        <PlayerLink p={player} className="min-w-0 text-sm" />
                      ) : (
                        <span className="text-xs text-[var(--color-faint)]">#{entry.playerId}</span>
                      )}
                      <span className="text-xs text-[var(--color-muted)] tnum ml-auto shrink-0">
                        {entry.firstSeason != null && entry.lastSeason != null
                          ? `${entry.firstSeason}–${entry.lastSeason}`
                          : "—"}
                        {entry.championships > 0
                          ? ` · ${entry.championships} title${entry.championships === 1 ? "" : "s"}`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {!league.empty && (
          <p className="px-4 py-3 text-xs text-[var(--color-faint)] border-t border-[var(--color-line-soft)]">
            {league.rule}
          </p>
        )}
      </Card>

      </details>

      {!view.emptyHistory && (
        <details className="decision-filters">
          <summary>Full timeline · {view.timeline.length} seasons</summary>
          <ul className="divide-y divide-[var(--color-line-soft)]">
            {view.timeline.map((beat) => (
              <li key={beat.season} className="flex items-start gap-3 px-4 py-2.5">
                <span className="text-xs font-semibold tnum shrink-0 w-12">{beat.season}</span>
                <span className="text-xs text-[var(--color-muted)] min-w-0">{clubLabel(view.years.find(y => y.season === beat.season)?.standing?.teamId)} · {beat.text}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <DecisionLedger state={state} />

      <Card
        title={view.city + " " + view.name + " Hall of Fame"}
        subtitle="Club legends from the threshold below — the ring as computed today"
        padded={false}
      >
        {view.emptyHof ? (
          <Empty
            title="No one has qualified yet."
            hint={view.hofRule}
          />
        ) : (
          <Table
            head={[
              L("Player"),
              "Seasons",
              L("Years"),
              L("Why"),
            ]}
          >
            {view.hallOfFame.map((row) => (
              <Row key={row.player.id}>
                <Cell align="left">
                  <span className="flex items-center gap-2 min-w-0">
                    <PosBadge pos={row.player.pos} />
                    <PlayerLink p={row.player} className="min-w-0" />
                  </span>
                </Cell>
                <Cell className="tnum">{row.seasons}</Cell>
                <Cell align="left" className="text-[var(--color-muted)] tnum">
                  {row.firstSeason != null && row.lastSeason != null
                    ? `${row.firstSeason}–${row.lastSeason}`
                    : "—"}
                </Cell>
                <Cell align="left">
                  <span className="flex flex-wrap gap-1">
                    {row.reasons.map((r) => (
                      <Pill key={reasonLine(r)} tone={reasonTone(r)}>
                        {reasonLine(r)}
                      </Pill>
                    ))}
                  </span>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
        {!view.emptyHof && (
          <p className="px-4 py-3 text-xs text-[var(--color-faint)] border-t border-[var(--color-line-soft)]">
            {view.hofRule}
          </p>
        )}
      </Card>

      <Card
        title="Retired Numbers"
        subtitle="Numbers this club will not issue again. One retirement per season. Former players without a known club number are omitted."
      >
        {retired.length === 0 ? (
          <Empty
            title="No numbers have been retired yet."
            hint="A Hall inductee with eight seasons at this club goes on the wall automatically. You may also retire one number yourself each season."
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
            {retired.map((row) => {
              const wearer = state.players.find((p) => p.id === row.playerId);
              return (
                <div
                  key={`${row.number}-${row.playerId}`}
                  className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-3 text-center"
                >
                  <div className="text-2xl font-semibold tnum">{row.number}</div>
                  <div className="mt-1 text-xs text-[var(--color-muted)] truncate">
                    {wearer ? (
                      <PlayerLink p={wearer} className="text-xs" />
                    ) : (
                      `${row.firstName} ${row.lastName}`
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                    {row.pos} · {row.season} · {row.reason === "user" ? "Club" : "Hall"}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="min-w-[220px] flex-1">
            <span className="block text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1">
              Retire a number
            </span>
            <select
              value={retireId}
              onChange={(e) => setRetireId(e.target.value)}
              disabled={retireUsed || candidates.length === 0}
              className="w-full bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-1.5 text-sm outline-none focus:border-[var(--color-accent)]"
            >
              <option value="">
                {retireUsed
                  ? "Already used this season"
                  : candidates.length === 0
                    ? "No eligible numbers"
                    : "Choose a player"}
              </option>
              {candidates.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  #{p.number} {p.firstName} {p.lastName} ({p.pos})
                </option>
              ))}
            </select>
          </label>
          <Button writes
            size="sm"
            disabled={retireUsed || !selected}
            onClick={() => {
              const id = Number(retireId);
              if (!selected) return;
              const worn = selected.worn?.[state.userTeamId];
              const year = worn && worn[1] === selected.number ? ` Worn here in ${worn[0]}.` : "";
              const change = wearer ? ` ${wearer.firstName} ${wearer.lastName} will be renumbered.` : "";
              if (!window.confirm(`Permanently retire #${selected.number} for ${selected.firstName} ${selected.lastName}?${year}${change}`)) return;
              apply((s) => {
                const res = retireUserNumber(s, id);
                if (!res.ok) return res.reason;
                setRetireId("");
                return `Retired ${res.ok ? `#${res.number}` : "number"}`;
              });
            }}
          >
            Retire
          </Button>
        </div>
      </Card>
    </TeamScreen>
  );
}
