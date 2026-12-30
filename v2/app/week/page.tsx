"use client";

import { hasCalledGame } from "@/lib/core/liveGame";
import { sentenceStart } from "@/lib/view/labels";
import { gameSky } from "@/lib/view/atmosphere";
import { userNextGame } from "@/lib/core/season/engine";
import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import { GameRead, OpponentForm } from "@/components/GameRead";
import Link from "next/link";
import { franchiseCalendar } from "@/lib/view/franchiseCalendar";
import { useMemo, useState } from "react";
import { useGame } from "@/lib/store/game";
import { PostseasonStatus } from "@/components/PostseasonStatus";
import { PhaseAction } from "@/components/PhaseAction";
import { postseasonCardMode } from "@/lib/view/phaseAction";
import { Button, Card, Pill, PosBadge, NewsText } from "@/components/ui";
import { phaseHeading } from "@/lib/view/leagueYear";
import { DecisionInbox } from "@/components/DecisionInbox";
import { buildBriefing } from "@/lib/core/season/briefing";
import { OFFSEASON_STEPS } from "@/lib/core/offseason";
import { isActiveRoster, teamRoster } from "@/lib/core/select";
import { playerName, presentedOvr } from "@/lib/core/ratings";
import { POSITIONS } from "@/lib/core/types";
import {
  activateFromInactive, canSit, fillGamedayInactives, gamedayInactiveView, isSat, scratchCandidates, sitPlayer,
} from "@/lib/core/inactives";
import { presentNewsText } from "@/lib/view/draftYear";
import { presentNewsRatings } from "@/lib/view/newsRatings";
import { userGameOutlook } from "@/lib/core/franchiseContext";
import { Term } from "@/components/Term";
import {
  AGGRESSION_AGGRESSIVE, AGGRESSION_CONSERVATIVE, PASS_LEAN_PASS, PASS_LEAN_RUN,
  callSheetView, setCallSheet,
} from "@/lib/core/callSheet";
import { fmtSigned } from "@/lib/view/format";

/**
 * The weekly briefing: what just happened, what needs your decision, and
 * what's coming. This is the screen that turns a week of simulation into a
 * week of gameplay — read top to bottom, act on the red items, then play.
 */
export default function WeekPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const busy = useGame((s) => s.busy || s.simming);
  const [showAllInactives, setShowAllInactives] = useState(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const b = useMemo(() => (state ? buildBriefing(state) : null), [state, rev]);
  if (!state || !b) return null;

  const isOffseason = state.phase.startsWith("offseason");
  const step = isOffseason ? OFFSEASON_STEPS[state.phase] : null;
  // Game prep only when the club kicks off this week: not on a bye, not on
  // the Wild Card bye, not after elimination.
  const preparingGame = (state.phase === "regular" || state.phase === "playoffs") &&
    userGameOutlook(state).playsThisWeek;
  const next = preparingGame ? userNextGame(state) : undefined;
  const scratches = preparingGame ? scratchCandidates(state, state.userTeamId)
    .slice(0, gamedayInactiveView(state, state.userTeamId).stillNeed) : [];
  const postseasonMode = postseasonCardMode(state.phase);

  return (
    <TeamScreen team={state.teams[state.userTeamId]} title="This Week"
      sky={next && gameSky(next, state.teams[next.homeId], state.games)}
      venue={b.opponent && !b.opponent.home ? state.teams[b.opponent.teamId] : undefined}
      opponent={b.opponent ? state.teams[b.opponent.teamId] : undefined}
      links={<>
        {preparingGame && <a href="#call-sheet">Game Plan</a>}
        {preparingGame && <DeskLink href="/play">Call snaps</DeskLink>}
        <DeskLink href="/depth-chart">Depth Chart</DeskLink>
        <DeskLink href="/schedule">Schedule</DeskLink>
      </>}>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="min-w-0">

          <p className="text-xs text-[var(--color-muted)]">
            {state.phase === "offseason-final" ? `${state.season+1} Training camp` : phaseHeading(state.season, state.phase)}
            {state.phase === "regular" && ` · Week ${state.week}`}
          </p>
        </div>
        {preparingGame && <div className="text-sm">
          {hasCalledGame(state) ? <Link className="text-link" href="/play">
            {state.sealedLive ? "Review and record your saved result →" : "Resume game → Advancing lets the coach finish from your last snap."}
          </Link> : <>Play Week simulates with your saved plan. <Link className="text-link" href="/play">Call snaps →</Link></>}
          {scratches.length > 0 && <p className="text-xs text-[var(--color-muted)]">
            <a className="underline" href="#inactives">Automatic scratches</a> · {scratches.map(p => p.pos + " " + p.lastName).join(", ")}
          </p>}
        </div>}
        {/* The same phase action as the hub, so This Week can move the franchise on. */}
        <div className="sm:ml-auto">
          <PhaseAction state={state} />
        </div>
      </div>

      {postseasonMode !== "none" && <PostseasonStatus state={state} compact={postseasonMode === "compact"} />}

      {/* ---- Offseason: the current stage is the story --------------------- */}
      {isOffseason && step && (
        <Card title={franchiseCalendar(state).now} subtitle={franchiseCalendar(state).detail}>
          <p className="text-sm text-[var(--color-muted)]">
            <Link className="text-link mr-3" href={franchiseCalendar(state).href}>{franchiseCalendar(state).action} →</Link>{" "}
            <Link href="/" className="text-link">Open the Hub →</Link>
          </p>
        </Card>
      )}

      {(preparingGame || (b.opponent && !b.onBye)) && <div className="grid gap-3 lg:grid-cols-2 items-start">
      {/* ---- This week's call sheet --------------------------------------- */}
      {state && preparingGame && (() => {
          if (hasCalledGame(state)) return <Card id="call-sheet" title="Game Plan Locked">
            Finish and record the game before editing your plan or lineup. <Link className="text-link" href="/play">Return to game →</Link>
          </Card>;
          const sheet = callSheetView(state.teams[state.userTeamId]);
          const lean = sheet.passLean;
          const agg = sheet.aggression;
          return (
            <Card
              id="call-sheet"
              title="This Week's Call Sheet"
              subtitle={b.opponent ? `${b.opponent.home ? "Hosting" : "At"} ${b.opponent.name} · ${b.opponent.record}` : "Play Week and Auto use these settings."}
            >
              <div className="space-y-3">
                {b.opponent?.edges.map((edge, i) => <p className="text-sm" key={i}>{edge}</p>)}
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">
                    Run / pass lean
                    <span className="ml-2 normal-case tracking-normal">
                      Coach {fmtSigned(sheet.coachPassBias, 2)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button writes
                      size="sm"
                      pressed={lean === PASS_LEAN_RUN}
                      onClick={() => apply((s) => {
                        setCallSheet(s, { passLean: PASS_LEAN_RUN });
                        return "Call sheet: run-heavy";
                      })}
                    >
                      Run
                    </Button>
                    <Button writes
                      size="sm"
                      pressed={lean == null}
                      onClick={() => apply((s) => {
                        setCallSheet(s, { passLean: undefined });
                        return "Call sheet: coach mix";
                      })}
                    >
                      Coach
                    </Button>
                    <Button writes
                      size="sm"
                      pressed={lean === PASS_LEAN_PASS}
                      onClick={() => apply((s) => {
                        setCallSheet(s, { passLean: PASS_LEAN_PASS });
                        return "Call sheet: pass-heavy";
                      })}
                    >
                      Pass
                    </Button>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">
                    4th-down aggression
                    <span className="ml-2 normal-case tracking-normal">Coach {sheet.coachAggression}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button writes
                      size="sm"
                      pressed={agg === AGGRESSION_CONSERVATIVE}
                      onClick={() => apply((s) => {
                        setCallSheet(s, { aggression: AGGRESSION_CONSERVATIVE });
                        return "Call sheet: conservative 4th downs";
                      })}
                    >
                      Conservative
                    </Button>
                    <Button writes
                      size="sm"
                      pressed={agg == null}
                      onClick={() => apply((s) => {
                        setCallSheet(s, { aggression: undefined });
                        return "Call sheet: coach 4th downs";
                      })}
                    >
                      Coach
                    </Button>
                    <Button writes
                      size="sm"
                      pressed={agg === AGGRESSION_AGGRESSIVE}
                      onClick={() => apply((s) => {
                        setCallSheet(s, { aggression: AGGRESSION_AGGRESSIVE });
                        return "Call sheet: aggressive 4th downs";
                      })}
                    >
                      Aggressive
                    </Button>
                  </div>
                </div>
                <p className="pt-1 text-xs text-[var(--color-muted)]">
                  Play Week and Auto use these settings.
                </p>
              </div>
            </Card>
          );
        })()}


      {b.opponent && !b.onBye && (
        <Card
          title={`Next Up: ${b.opponent.name}`}
          subtitle={`${b.opponent.record} · ${b.opponent.standing} · ${b.opponent.form} in their last three · ${b.opponent.home ? "your building" : "on the road"}${b.opponent.weather ? ` · ${b.opponent.weather}` : ""}`}
        >
          <div className="space-y-2">
            {!preparingGame && b.opponent.edges.map((e, i) => (
              <p key={i} className="text-sm">{e}</p>
            ))}
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1">Their best</div>
                {b.opponent.stars.map((s) => (
                  <div key={s.name} className="text-sm">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-xs text-[var(--color-muted)]"> {s.pos} · {s.ovr} OVR</span>
                  </div>
                ))}
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1">They're missing</div>
                {b.opponent.out.length === 0 ? (
                  <div className="text-sm text-[var(--color-muted)]">No unavailable players listed</div>
                ) : (
                  b.opponent.out.map((s) => (
                    <div key={s.name} className="text-sm">
                      <span className="font-medium">{s.name}</span>
                      <span className="text-xs text-[var(--color-muted)]"> {s.pos} · {sentenceStart(s.reason)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="pt-2 flex flex-wrap gap-2">
              <Link href="/depth-chart"><Button size="sm">Set the Depth Chart</Button></Link>
              <Link href="/play"><Button size="sm">Call snaps</Button></Link>
            </div>
          </div>
        </Card>
      )}

      </div>}
      {preparingGame && b.opponent && <OpponentForm state={state} id={b.opponent.teamId} />}
      {/* ---- Needs your decision ------------------------------------------ */}
      <DecisionInbox
        compactCalendar={preparingGame}
        items={b.actionItems}
        state={state}
        subtitle={preparingGame ? undefined : "Handle these before you continue."}
      />

      {/* ---- Gameday inactives -------------------------------------------- */}
      {state && preparingGame && (() => {
          const gameday = gamedayInactiveView(state, state.userTeamId);
          const team = state.teams[state.userTeamId];
          const actives = teamRoster(state, state.userTeamId)
            .filter(isActiveRoster)
            .sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || b.ovr - a.ovr);
          const suggested = new Set(
            scratchCandidates(state, state.userTeamId).slice(0, gameday.stillNeed).map((p) => p.id)
          );
          const shortList = actives.filter(
            (p) => isSat(team, p.id) || p.injuryWeeks > 0 || suggested.has(p.id)
          );
          const shown = showAllInactives ? actives : shortList;
          return (
            <Card
              id="inactives"
              title={<Term k="gamedayInactives">Gameday Inactives</Term>}
              subtitle={`${gameday.cap} actives this week${gameday.eightOl ? ` · 8 OL (${gameday.ol})` : ` · ${gameday.ol} OL`} · sit at least ${gameday.need}. Injured on the 53 already count.`}
              padded={false}
              actions={
                shortList.length < actives.length ? (
                  <Button size="sm" variant="ghost" onClick={() => setShowAllInactives((v) => !v)}>
                    {showAllInactives ? "Suggested only" : "Show all"}
                  </Button>
                ) : undefined
              }
            >
              <div className="px-4 py-2.5 space-y-2 text-xs text-[var(--color-muted)] border-b border-[var(--color-line-soft)]">
                <p>
                  {gameday.injured} injured · {gameday.sat} sat · {gameday.credited} of {gameday.need} required
                  {gameday.stillNeed > 0
                    ? ` — declare ${gameday.stillNeed} more, or Play Week will scratch extras.`
                    : " — cap met. Sitting more healthy scratches is allowed."}
                </p>
                {gameday.stillNeed > 0 && (
                  <Button writes
                    size="sm"
                    disabled={busy}
                    title="Sit the same players Play Week would scratch. Your own selections stay."
                    onClick={() => apply((s) => {
                      fillGamedayInactives(s, s.userTeamId);
                      return "Remaining gameday scratches delegated for this week";
                    })}
                  >
                    Delegate remaining scratches
                  </Button>
                )}
              </div>
              <div className="divide-y divide-[var(--color-line-soft)]">
                {shown.map((p) => {
                  const sat = isSat(team, p.id);
                  return (
                    <div key={p.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                      <PosBadge pos={p.pos} />
                      <span className="font-medium min-w-0 truncate">{playerName(p)}</span>
                      <span className="text-xs text-[var(--color-faint)] tnum">{presentedOvr(p.pos, p.ovr)}</span>
                      {p.injuryWeeks > 0 && <Pill tone="warn">Out</Pill>}
                      {sat && <Pill tone="neutral">Inactive</Pill>}
                      {!sat && p.injuryWeeks <= 0 && suggested.has(p.id) && (
                        <Pill tone="neutral">Suggested</Pill>
                      )}
                      <span className="ml-auto">
                        {sat ? (
                          <Button writes
                            size="sm"
                            variant="ghost"
                            onClick={() => apply((s) => {
                              const res = activateFromInactive(s, p.id);
                              return res.ok ? `Activated ${playerName(p)}` : (res.reason ?? "Could not activate");
                            })}
                          >
                            Activate
                          </Button>
                        ) : (
                          <Button writes
                            size="sm"
                            variant="ghost"
                            disabled={!canSit(state, p) && p.injuryWeeks <= 0}
                            onClick={() => apply((s) => {
                              const res = sitPlayer(s, p.id);
                              return res.ok ? `Sat ${playerName(p)}` : (res.reason ?? "Could not sit");
                            })}
                          >
                            Sit
                          </Button>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })()}

      {/* ---- The week that was --------------------------------------------- */}
      {b.yourGame && (
        <Card
          title={b.yourGame.won ? "The Week That Was — a win" : "The Week That Was"}
          subtitle={b.yourGame.final}
          actions={
            <Link href={`/game/${b.yourGame.gameId}`} className="text-xs text-[var(--color-info)]">
              Full box score →
            </Link>
          }
        >
          {(() => {
            const g = state.games.find(g => g.id === b.yourGame?.gameId);
            return g?.boxScore && <GameRead box={g.boxScore} home={state.teams[g.homeId]} away={state.teams[g.awayId]} focus={state.userTeamId} />;
          })()}
          {b.yourGame.turningPoint && (
            <p className="text-sm mb-3">{b.yourGame.turningPoint}</p>
          )}
          {b.yourGame.stars.length > 0 && (
            <div className="mb-2">
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">Played well</div>
              <div className="space-y-1">
                {b.yourGame.stars.map((s) => (
                  <div key={s.playerId} className="flex items-center gap-2 text-sm">
                    <PosBadge pos={s.pos} />
                    <span className="font-medium">{s.name}</span>
                    <span className="text-xs text-[var(--color-faint)]">{s.teamAbbr}</span>
                    <span className="text-xs text-[var(--color-muted)] tnum ml-auto">{s.line}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {b.yourGame.duds.length > 0 && (
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">A week to forget</div>
              <div className="space-y-1">
                {b.yourGame.duds.map((s) => (
                  <div key={s.playerId} className="flex items-center gap-2 text-sm">
                    <PosBadge pos={s.pos} />
                    <span className="font-medium">{s.name}</span>
                    <span className="text-xs text-[var(--color-muted)] tnum ml-auto">{s.line}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* ---- Around the league -------------------------------------------- */}
      {b.headlines.length > 0 && (
        <Card title="Around the League" padded={false}>
          <div className="divide-y divide-[var(--color-line-soft)]">
            {b.headlines.map((h, i) => (
              <div key={i} className="px-4 py-2.5 text-sm"><NewsText text={presentNewsText(presentNewsRatings(state, h))} /></div>
            ))}
          </div>
        </Card>
      )}

      {/* ---- The week ahead ------------------------------------------------ */}
      {state.phase === "preseason" && (
        <Card title="The Season Ahead" subtitle="The schedule drops when the season starts.">
          <p className="text-sm text-[var(--color-muted)] mb-3">
            Camp is where seasons are won: settle the roster, order the depth
            chart, and use the film window before it closes.
          </p>
          <div className="flex gap-2">
            <Link href="/roster"><Button size="sm">Roster</Button></Link>
            <Link href="/depth-chart"><Button size="sm">Depth Chart</Button></Link>
            <Link href="/draft"><Button size="sm">Scout the Class</Button></Link>
          </div>
        </Card>
      )}
      {b.onBye && (
        <Card title="The Week Ahead" subtitle="Bye week — nobody gets hurt, everybody heals.">
          <p className="text-sm text-[var(--color-muted)]">
            A quiet week is a scouting week. The rest of the league plays on.
          </p>
        </Card>
      )}
      {/* ---- Your injury report -------------------------------------------- */}
      {b.injuries.length > 0 && (
        <Card title="Injury Report" subtitle="Your locker room." padded={false}>
          <div className="divide-y divide-[var(--color-line-soft)]">
            {b.injuries.map((inj) => (
              <div key={inj.name} className="flex items-center gap-2 px-4 py-2.5 text-sm">
                <PosBadge pos={inj.pos} />
                <span className="font-medium">{inj.name}</span>
                {inj.starter && <Pill tone="info">Starter</Pill>}
                <span className="text-xs text-[var(--color-muted)] ml-auto">
                  {inj.desc} · {inj.weeks === 1 ? "back next week" : `${inj.weeks} weeks`}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* ---- Worth knowing -------------------------------------------------- */}
      {b.reviewItems.length > 0 && (
        <Card title="Worth Knowing" padded={false}>
          <div className="divide-y divide-[var(--color-line-soft)]">
            {b.reviewItems.map((r, i) => (
              <p key={i} className="px-4 py-2.5 text-sm text-[var(--color-muted)]">{r}</p>
            ))}
          </div>
        </Card>
      )}
    </TeamScreen>
  );
}
