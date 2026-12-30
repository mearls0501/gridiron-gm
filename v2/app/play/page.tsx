"use client";

import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import { gameSky } from "@/lib/view/atmosphere";
import { Broadcast, LiveField } from "@/components/GameDay";
import { GameRead } from "@/components/GameRead";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { READ_ONLY_HINT, useCanWrite, useGame } from "@/lib/store/game";
import { Button, Card, Empty, Help, Pill, TeamMark } from "@/components/ui";
import { isOnBye, userNextGame } from "@/lib/core/season/engine";
import {
  AGGRESSION_AGGRESSIVE, AGGRESSION_CONSERVATIVE, PASS_LEAN_PASS, PASS_LEAN_RUN,
  boxAttempts, callSheetView, setCallSheet,
} from "@/lib/core/callSheet";
import { resumeLiveGame, writeSealedLive, type LiveView } from "@/lib/core/liveGame";
import {
  SNAP_INTENT_CHOICES, resolveSnapIntent, snapSendWord,
} from "@/lib/core/snapIntent";
import { SnapCall } from "@/lib/core/types";
import { playerMap } from "@/lib/core/select";
import { PlayArt } from "@/components/PlayArt";
import {
  clockLabel, downDistance, driveBar, driveResultLabelFor, driveResultTone,
  formatVisiblePlay, playedResultLine, quarterLabel, spotLabel, visiblePlays, wentToOvertime,
} from "@/lib/view/playByPlay";
import { fmtSigned } from "@/lib/view/format";

/**
 * Play-the-Game: user-club offensive snaps only.
 *
 * CPU games stay auto. Bulk-sim never waits here. Each hand call, and every
 * auto snap from Let the coach finish, is written onto the call sheet
 * immediately; a reload replays that list. A situation call resolves to
 * run, pass, or auto before it is stored. When the game reaches the
 * whistle, that result is sealed. Play Week commits the seal. A week
 * with no seal still sims.
 */
export default function PlayPage() {
  const canWrite = useCanWrite();
  const state = useGame((s) => s.state);
  const apply = useGame((s) => s.apply);
  const advance = useGame((s) => s.advance);

  const [view, setView] = useState<LiveView | null>(null);
  const [session, setSession] = useState<ReturnType<typeof resumeLiveGame> | null>(null);
  const [committed, setCommitted] = useState(false);
  const [boundGameId, setBoundGameId] = useState<number | null>(null);
  const [driveNumber, setDriveNumber] = useState<number | null>(null);
  const [lastSend, setLastSend] = useState<string | null>(null);
  const [restarted, setRestarted] = useState(false);
  const committedRef = useRef(false);
  const heldFranchise = useRef<string | null>(null);

  const game = state ? userNextGame(state) : undefined;
  const onBye = state ? isOnBye(state, state.userTeamId) : false;
  const canPlay =
    !!state &&
    !!game &&
    !game.played &&
    !onBye &&
    (state.phase === "regular" || state.phase === "playoffs");

  useEffect(() => {
    const s = useGame.getState().state;
    if (!s) return;
    // Play Week advances state.week. Keep the finished game up; the next
    // kickoff is a new visit to this page.
    if (committedRef.current && heldFranchise.current === s.id) return;
    committedRef.current = false;
    if (s.phase !== "regular" && s.phase !== "playoffs") return;
    if (isOnBye(s, s.userTeamId)) return;
    const g = userNextGame(s);
    if (!g || g.played) return;
    const live = resumeLiveGame(s, g.id);
    // A stale called game is void: drop its snaps so Play Week does not
    // replay them on a different game.
    if (live.stale && !useGame.getState().readOnly) useGame.getState().apply((x) => { setCallSheet(x, { snaps: [] }); });
    setRestarted(live.stale);
    setBoundGameId(g.id);
    setSession(live);
    setView(live.peek());
    setCommitted(false);
    setLastSend(null);
    setDriveNumber(null);
  }, [state?.id, state?.season, state?.week, state?.phase]);

  if (!state) return null;

  const keepResult = committed && !!view?.done;

  if (onBye && !keepResult) {
    return (
      <TeamScreen team={state.teams[state.userTeamId]} title="Game Day" links={<DeskLink href="/schedule">Schedule</DeskLink>}>
        <Card title="Play the Game">
          <Empty title="Bye week" hint="No call sheet and no snaps. The rest of the league plays on." />
          <div className="pt-3">
            <Link href="/week"><Button size="sm">Back to This Week</Button></Link>
          </div>
        </Card>
      </TeamScreen>
    );
  }

  if (!canPlay && !view?.done) {
    return (
      <TeamScreen team={state.teams[state.userTeamId]} title="Game Day" links={<DeskLink href="/schedule">Schedule</DeskLink>}>
        <Card title="Play the Game">
          <Empty title="No game to call" hint="Play-the-Game is the user club's game only, before Play Week." />
          <div className="pt-3">
            <Link href="/week"><Button size="sm">Back to This Week</Button></Link>
          </div>
        </Card>
      </TeamScreen>
    );
  }

  const bound = boundGameId != null ? state.games.find((g) => g.id === boundGameId) : undefined;
  const liveGame = view?.done && bound ? bound : game;
  const oppId = liveGame
    ? (liveGame.homeId === state.userTeamId ? liveGame.awayId : liveGame.homeId)
    : state.userTeamId;
  const opp = state.teams[oppId];
  const us = state.teams[state.userTeamId];
  const userIsHome = liveGame ? liveGame.homeId === state.userTeamId : true;
  const players = playerMap(state);
  const nameOf = (id: number) => {
    const p = players.get(id);
    return p ? p.lastName : "";
  };
  const playSides = liveGame
    ? {
        abbr: (id: number) => state.teams[id]?.abbr ?? "?",
        homeId: liveGame.homeId,
        awayId: liveGame.awayId,
      }
    : undefined;
  const ourPlays = view?.plays.filter(p => p.offenseId === us.id) ?? [];
  const shownPlays = view ? visiblePlays(view.plays) : [];
  const lastShown = shownPlays.length > 0 ? shownPlays[shownPlays.length - 1] : null;
  const headline = view?.lastSnap
    ? view.lastSnap.kind === "downs" && lastShown
      ? lastShown
      : { event: view.lastSnap, turnoverOnDowns: false as const }
    : null;
  const sheet = callSheetView(us);
  const sheetBits: string[] = [];
  if (sheet.passLean === PASS_LEAN_RUN) sheetBits.push("run-heavy");
  else if (sheet.passLean === PASS_LEAN_PASS) sheetBits.push("pass-heavy");
  if (sheet.aggression === AGGRESSION_CONSERVATIVE) sheetBits.push("conservative on fourth down");
  else if (sheet.aggression === AGGRESSION_AGGRESSIVE) sheetBits.push("aggressive on fourth down");

  const persistSnaps = (calls: SnapCall[]) => {
    const sealed = session?.seal() ?? null;
    apply((s) => {
      setCallSheet(s, { snaps: calls, snapsKey: session?.key() });
      if (sealed) writeSealedLive(s, sealed);
    }, {liveSnap:true});
    setRestarted(false);
  };

  const pick = (c: SnapCall, via?: string) => {
    if (!session) return;
    setDriveNumber(null);
    setView(session.call(c));
    persistSnaps(session.snaps());
    setLastSend(via ? `${via} → ${snapSendWord(c)}` : snapSendWord(c));
  };

  const finish = () => {
    if (!session) return;
    setDriveNumber(null);
    setView(session.finishAuto());
    persistSnaps(session.snaps());
  };

  const playWeek = () => {
    if (!session || !view?.done) return;
    const sealed = session.seal();
    apply((s) => {
      setCallSheet(s, { snaps: view.calls, snapsKey: session.key() });
      if (sealed && !s.sealedLive) writeSealedLive(s, sealed);
      return "Play-the-Game calls set";
    });
    committedRef.current = true;
    heldFranchise.current = state.id;
    setCommitted(true);
    advance();
  };

  const resultLine = view?.done && liveGame
    ? playedResultLine({
        homeAbbr: state.teams[liveGame.homeId].abbr,
        awayAbbr: state.teams[liveGame.awayId].abbr,
        homeScore: view.result.homeScore,
        awayScore: view.result.awayScore,
        userIsHome,
        ot: wentToOvertime(view.result.box, view.result.plays),
      })
    : null;

  const selected = view?.drives.find(d => d.n === driveNumber);
  const log = selected && view ? visiblePlays(view.plays.slice(selected.from, selected.to)) : shownPlays;
  const hasLog = !!view && (view.drives.length > 0 || shownPlays.length > 0);

  const home = userIsHome ? us : opp;
  const away = userIsHome ? opp : us;
  const sky = liveGame && gameSky(liveGame, home, state.games);
  const latest = view?.drives.at(-1);
  // buildDrives closes an unfinished log with end_game at every pause.
  const active = view && !view.done && latest?.offenseId === us.id && latest.result === "end_game"
    ? latest : undefined;
  const previous = view?.drives.at(active ? -2 : -1);

  return (
    <div className="team-screen game-day space-y-4">
      {view && liveGame && sky && (
        <Broadcast sky={sky} title="Play the Game" home={home} away={away} game={liveGame}
          score={view.done ? view.result : view.info} info={view.done ? undefined : view.info}
          box={view.done ? view.result.box : undefined}
          links={<><DeskLink href="/week">Week</DeskLink><DeskLink href="/depth-chart">Depth Chart</DeskLink></>} />
      )}
      {view?.done && !committed && <p role="status" className="text-sm text-[var(--color-warn)]">
        Final score pending. Record this result below to update the standings and advance the {state.phase === "playoffs" ? "round" : "week"}.
      </p>}
      {restarted && (
          <p className="text-xs text-[var(--color-warn)] mt-1" data-testid="play-restarted">
            The saved lineup, game plan or kickoff conditions changed. The game restarted without the old calls.
          </p>
      )}

      <div className={hasLog ? "grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "max-w-3xl"}>
      <div className="space-y-4 min-w-0">

      {view && !view.done && (
        <Card
          title={`${quarterLabel(view.info.quarter)} · ${clockLabel(view.info.clock)}`}
          subtitle={`${view.info.down} & ${view.info.toGo} · ${spotLabel(view.info.yardLine)}`}
        >
          {sky && <LiveField info={view.info} sky={sky} offense={us} defense={opp} drive={active} />}
          {previous && <details key={previous.n} className="decision-filters my-2">
            <summary>Last drive · {state.teams[previous.offenseId].abbr} · {driveResultLabelFor(previous, view)} · {previous.plays} plays, {fmtSigned(previous.yards)} yd</summary>
            <ol className="space-y-1 my-2 max-h-48 overflow-auto">
              {visiblePlays(view.plays.slice(previous.from, previous.to)).map((row,i) =>
                <li key={i}>{clockLabel(row.event.clock)} · {formatVisiblePlay(row,nameOf,playSides)}</li>)}
            </ol>
          </details>}
          <div className="call-trend">
            {us.abbr} · All downs · Runs {ourPlays.filter(p => p.kind === "run").length}
            {" "}· Passes {ourPlays.filter(p => p.kind === "pass").length}
            {" "}· Sacks allowed {ourPlays.filter(p => p.kind === "sack").length}
          </div>
          {view.info.passAlert && (
            <div className="mb-3 rounded-lg border border-[var(--color-warn)] px-3 py-2 text-sm" role="status">
              <strong>Defense expects a pass.</strong>
              <p>You called {view.info.readPasses} passes on {view.info.readSnaps} qualifying early downs.</p>
              {view.info.runCovered ? (
                <p>They’ve seen you run against this look. Expect more run support alongside the pass rush.
                  The coach is back to the usual mix.</p>
              ) : <p>Expect extra pressure. The coach now favors the run more than usual
                {view.info.toGo >= 8 ? ", but a short gain could leave a long conversion." : " against fewer defenders near the line."}</p>}
            </div>
          )}
          {view.info.down === 4 && (
            <p className="text-xs text-[var(--color-muted)] mb-3">
              The staff already sent the offense out on fourth down. This desk calls the snap.
            </p>
          )}
          <div className="call-controls">
            <Button writes size="lg" className="min-w-24" onClick={() => pick("run")}>Run</Button>
            <Button writes size="lg" className="min-w-24" onClick={() => pick("pass")}>Pass</Button>
            <Button writes size="lg" onClick={() => pick("auto", "Coach this snap")}>Coach this snap</Button>
            <span className="flex-1" />
            <Button writes variant="ghost" onClick={finish}>Let the coach finish</Button>
          </div>
          {lastSend && (
            <p className="text-xs mt-3">Last call: {lastSend}</p>
          )}
          {headline && (
            <div className="mb-3 px-3 py-2 rounded-lg bg-[var(--color-surface-2)] border border-[var(--color-line-soft)]">
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-0.5">
                Last Snap
              </div>
              <p className="text-sm">
                {quarterLabel(headline.event.q)} {clockLabel(headline.event.clock)}
                {" · "}
                {downDistance(headline.event)}
                {" · "}
                {formatVisiblePlay(headline, nameOf, playSides)}
              </p>
              <div className="mt-1.5">
                <PlayArt event={headline.event} leftTeamId={state.userTeamId} />
              </div>
            </div>
          )}
          {!headline && view.plays[0]?.kind === "kickoff" && (
            <div className="mb-3 px-3 py-2 rounded-lg bg-[var(--color-surface-2)] border border-[var(--color-line-soft)]" data-testid="opening-kick">
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-0.5">
                Opening kickoff
              </div>
              <p className="text-sm">
                {formatVisiblePlay({ event: view.plays[0], turnoverOnDowns: false }, nameOf, playSides)}
                {view.plays[0].kickerId !== undefined && nameOf(view.plays[0].kickerId) && (
                  <span className="text-xs text-[var(--color-muted)]"> · kicked by {nameOf(view.plays[0].kickerId)}</span>
                )}
              </p>
              <div className="mt-1.5">
                <PlayArt event={view.plays[0]} leftTeamId={state.userTeamId} label="Opening kickoff" />
              </div>
            </div>
          )}
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">
            Call by situation
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SNAP_INTENT_CHOICES.map((choice) => {
              const resolved = resolveSnapIntent(choice.id, view.info);
              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={!canWrite}
                  title={canWrite ? undefined : READ_ONLY_HINT}
                  onClick={() => pick(resolved.call, choice.label)}
                  className="text-left border rounded-lg px-3 py-2 bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] border-[var(--color-line)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{choice.label}</span>
                    <span className="text-xs text-[var(--color-muted)] shrink-0">
                      Sends{" "}
                      <span className="font-semibold text-[var(--color-info)]">{snapSendWord(resolved.call)}</span>
                    </span>
                  </div>
                  <p className="text-xs text-[var(--color-muted)] mt-0.5">{resolved.because}</p>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[var(--color-muted)] mt-3 tnum">{snapMix(view.calls)}</p>
          <Help label="What each call does" className="mt-1">
          <ul className="space-y-1.5">
            {SNAP_INTENT_CHOICES.map((choice) => (
              <li key={choice.id}>
                <span className="text-[var(--color-text)]">{choice.label}.</span> {choice.rule}
              </li>
            ))}
          </ul>
          <p>
            Run forces a run. Pass forces a pass. Coach this snap is the staff mix for the down, the distance, the score, and the clock.
            {sheetBits.length > 0 ? ` This week's sheet is ${sheetBits.join(" and ")}, and the coach's snaps follow it.` : ""}
            {" "}Let the coach finish uses that mix for the snaps that are left.
            {" "}The coach chooses formations and automatically takes a knee to close out a win.
          </p>
          {state.economyVersion === 2 && (
            <p>
              Both defenses watch first and second downs with more than two yards to go.
              A pass call counts even if the quarterback scrambles or takes a sack.
              The totals above show the outcome of every down.
              Repeated passes gradually increase pressure, make completions harder and open up the run.
              When the warning appears, both coaching staffs respond the same way on offense.
              They lean toward running, especially with fewer yards to go. Repeated runs into this look
              bring defenders back to the line. A pass against that look or a run on another qualifying
              down can ease that response. You can still force either call.
              This adjustment pauses in the last two minutes of each half, in overtime and
              when the fourth-quarter margin exceeds eight points.
            </p>
          )}
          </Help>
        </Card>
      )}

      {view && view.done && resultLine && (
        <Card title={committed ? "Week played" : "Game called"}>
          <p className="text-sm font-medium mb-3">{resultLine}</p>
          {(() => {
            const a = boxAttempts(view.result.box, state.userTeamId);
            return (
              <p className="text-sm mb-3">
                Your box: {a.passAtt} pass attempts · {a.rushAtt} rush attempts
              </p>
            );
          })()}
          <GameRead box={view.result.box} home={userIsHome ? us : opp} away={userIsHome ? opp : us} focus={us.id} />
          {!committed ? (
            <div className="flex flex-wrap gap-2">
              <Button writes variant="primary" onClick={playWeek}>{state.phase === "playoffs" ? "Record result and finish round" : "Play Week with these calls · Record result"}</Button>
              <Link href="/week"><Button size="sm">Return without recording</Button></Link>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Link href={`/game/${liveGame?.id ?? ""}`}><Button variant="primary">Box score</Button></Link>
              <Link href="/week"><Button size="sm">This Week</Button></Link>
            </div>
          )}
        </Card>
      )}

      {view && headline && view.done && (
        <Card title="Last Snap">
          <p className="text-sm">{formatVisiblePlay(headline, nameOf, playSides)}</p>
          <div className="mt-1.5">
            <PlayArt event={headline.event} leftTeamId={state.userTeamId} />
          </div>
        </Card>
      )}

      </div>

      {hasLog && (
      <div className="space-y-4 min-w-0">
      {view && view.drives.length > 0 && (
        <Card title="Drive Log" subtitle={`${view.drives.length} possessions · select a drive to see its plays`} padded={false}>
          <div className="divide-y divide-[var(--color-line-soft)] max-h-56 overflow-y-auto" tabIndex={0}>
            {view.drives.slice().reverse().map((d) => {
              const t = state.teams[d.offenseId];
              const bar = driveBar(d);
              return (
                <button key={d.n} type="button" className={d === active ? "drive-row current" : "drive-row"}
                  aria-pressed={d === selected} aria-controls="snap-log"
                  onClick={() => {
                    setDriveNumber(d === selected ? null : d.n);
                    document.getElementById("snap-log")?.scrollIntoView({ block: "nearest" });
                  }}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <TeamMark team={t} size={18} />
                    <span>{t.abbr}</span>
                    <span className="text-xs text-[var(--color-muted)] tnum">
                      {quarterLabel(d.q)} · {spotLabel(d.startYl)}
                    </span>
                    <span className="ml-auto flex items-center gap-2">
                      <span className="text-xs tnum text-[var(--color-muted)]">
                        {d.plays} · {fmtSigned(d.yards)}
                      </span>
                      {d === active ? <Pill tone="good">In progress</Pill> : <Pill tone={driveResultTone(d.result)}>{driveResultLabelFor(d, { plays: view.plays, drives: view.drives })}</Pill>}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-[var(--color-surface-3)] relative overflow-hidden">
                    <div
                      className="absolute inset-y-0 rounded-full opacity-80"
                      style={{ left: `${bar.left}%`, width: `${bar.width}%`, background: `color-mix(in srgb, ${t.primary} 60%, white)` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {view && shownPlays.length > 0 && (
        <Card id="snap-log" title="Play by Play" subtitle={`${log.length} snaps${selected ? ` · Drive ${selected.n}` : ""}`}
          actions={selected && <Button size="sm" onClick={() => setDriveNumber(null)}>All snaps</Button>} padded={false}>
          <div key={selected?.n ?? "all"} className="divide-y divide-[var(--color-line-soft)] max-h-80 lg:max-h-[30rem] overflow-y-auto" tabIndex={0}>
            {log.map((row, i) => (
              <div
                key={i}
                className={`px-3 py-1.5 text-sm flex gap-3 ${
                  headline && row.event === headline.event ? "bg-[var(--color-accent-dim)]/40" : ""
                }`}
              >
                <span className="text-xs text-[var(--color-faint)] tnum whitespace-nowrap w-16">
                  {quarterLabel(row.event.q)} {clockLabel(row.event.clock)}
                </span>
                <span className="text-xs text-[var(--color-muted)] tnum whitespace-nowrap w-14">
                  {downDistance(row.event)}
                </span>
                <span className="min-w-0 flex-1">{formatVisiblePlay(row, nameOf, playSides)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
      </div>
      )}
      </div>
    </div>
  );
}

function snapMix(calls: SnapCall[]): string {
  let run = 0, pass = 0, coach = 0;
  for (const c of calls) {
    if (c === "run") run++;
    else if (c === "pass") pass++;
    else coach++;
  }
  const n = calls.length;
  return `${n} snap${n === 1 ? "" : "s"} · ${run} run · ${pass} pass · ${coach} coach`;
}
