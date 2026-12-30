"use client";

import { LeagueHeadlines } from "@/components/LeagueHeadlines";

import { hasCalledGame } from "@/lib/core/liveGame";
import { KickoffRoom } from "@/components/KickoffRoom";
import { labelCase } from "@/lib/view/labels";
import { StadiumTour } from "@/components/StadiumTour";
import { OffseasonPlan } from "@/components/OffseasonPlan";
import Link from "next/link";
import { OptionReview } from "@/components/OptionReview";
import { CapOutlook } from "@/components/CapOutlook";
import { roundLabel } from "@/lib/core/season/playoffs";
import { deskCopy } from "@/lib/view/deskCopy";
import { franchiseCalendar } from "@/lib/view/franchiseCalendar";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useGame } from "@/lib/store/game";
import { claimableWaivers } from "@/lib/view/waiverDesk";
import { offseasonPhaseCopy } from "@/lib/view/phaseCopy";
import { phaseHeading } from "@/lib/view/leagueYear";
import {
  Button, Card, Cell, Empty, OvrBadge, Pill, PlayerLink, PosBadge, Row, Stat, Table, TeamMark, cx, NewsText } from "@/components/ui";
import {
  capHit,
  computeRecords,
  irCount,
  recordString,
  rosterIssues,
} from "@/lib/core/select";
import { formatMoney, fmtSigned } from "@/lib/view/format";
import { userNextGame, isOnBye, injuredPlayers, weekGames } from "@/lib/core/season/engine";
import { PostseasonStatus } from "@/components/PostseasonStatus";
import { PhaseAction } from "@/components/PhaseAction";
import { postseasonCardMode } from "@/lib/view/phaseAction";
import { firstHubSteps, showStartHere, type GuideStepId } from "@/lib/view/firstHub";
import { GUIDE_EVENT, markGuideStep, readGuideSeen } from "@/lib/view/guideProgress";
import { divisionRankLabelFrom, divisionStandings, seasonHasResults } from "@/lib/core/season/standings";
import {
  applyFifthYearOption, clubFranchiseTaggedPlayer,
  legacyCampReview, campDeadlinesPassed, declineFifthYearOption, expiringPlayers, fifthYearOptionPlayers, fifthYearOptionSalary, optionRoom, extensionResponse,
  franchiseTagSalary, officeExtensionTerms, OFFSEASON_STEPS,
  skipTagExtension, tagExtensionPlayers, tagExtensionTerms,
} from "@/lib/core/offseason";
import { offerExpiryText } from "@/lib/core/tradeTiming";
import { incomingOffersOnTheTable } from "@/lib/core/trades";
import { tradeBoardAssetLabel } from "@/lib/view/tradeBoard";
import { REGULAR_SEASON_WEEKS, ROSTER_LIMIT, type GameState } from "@/lib/core/types";
import { seasonProjection } from "@/lib/view/seasonProjection";
import { RetirementOutlook, SeasonReviewPanels } from "@/components/SeasonReview";
import { RosterRepairButton } from "@/components/RosterRepairButton";
import { DecisionInbox } from "@/components/DecisionInbox";
import { ClubLineup, ClubMatchup, PlayerPortrait, MatchHelmet, stadium } from "@/components/ClubArt";
import { BetaBanner } from "@/components/BetaBanner";
import { buildActionItems } from "@/lib/core/season/briefing";
import { ContractProposalButton } from "@/components/ContractProposalButton";
import { presentSeasonReview } from "@/lib/view/seasonReview";
import { hubCampCutdownCopy, hubCampFloorCopy, rosterCapView } from "@/lib/view/rosterCap";
import { rookieBillSigningWarning } from "@/lib/view/rookieBill";
import { seasonReviewFiringWarning } from "@/lib/view/jobSecurity";
import { PRESEASON_PLAN_LABEL, preseasonView } from "@/lib/view/preseasonView";
import { campQuarterbacks, chooseReserve, preseasonFor, setUserPreseasonPlan } from "@/lib/core/preseason";
import { PreseasonPlan } from "@/lib/core/types";
import { divisionName } from "@/lib/core/names";
import { hubResignWalkWarning, resignPot, resignStepRows, screenCap, screenCapHit } from "@/lib/view/resignStep";
import { userDeparture, coachingCarouselMoves, splitCoachingCarousel } from "@/lib/view/coachingCarousel";
import { teamLeaders } from "@/lib/view/teamLeaders";
import { presentedOvr } from "@/lib/core/ratings";
import { presentNewsText } from "@/lib/view/draftYear";
import { presentNewsRatings } from "@/lib/view/newsRatings";
import { gamedayInactiveView } from "@/lib/core/inactives";
import { PRIVATE_VISIT_CAP, manualFilmLeft, calendarView } from "@/lib/core/scouting";
import { focusFilmLines } from "@/lib/core/scoutStaff";
import { Term } from "@/components/Term";
import { ownerSeasonGoal } from "@/lib/core/owner";
import { capSpaceTone } from "@/lib/view/tone";

/**
 * The hub.
 *
 * One rule drives this screen: whatever the franchise needs next, the button
 * for it is here. The previous build hid week advancement on an admin page and
 * told users to click a button that did not exist — this is the fix for that.
 */
export default function Hub() {
  const state = useGame((s) => s.state);
  const apply = useGame((s) => s.apply);
  const simming = useGame((s) => s.simming);
  const simLabel = useGame((s) => s.simLabel);
  const rev = useGame(s => s.rev);
  const [review, setReview] = useState<{id:number; pick:boolean; rev:number} | null>(null);
  const [carouselAll, setCarouselAll] = useState(false);
  const [resignOvrDesc, setResignOvrDesc] = useState(true);
  const [startHidden, setStartHidden] = useState(false);
  const [guideSeen, setGuideSeen] = useState<Set<GuideStepId>>(() => new Set());
  const saveId = state?.id;
  useEffect(() => {
    if (!saveId) return;
    try { setStartHidden(window.localStorage.getItem(`gg-start-here-hidden:${saveId}`) === "1"); } catch { /* storage blocked */ }
    const sync = () => setGuideSeen(readGuideSeen(saveId));
    sync();
    window.addEventListener(GUIDE_EVENT, sync);
    return () => window.removeEventListener(GUIDE_EVENT, sync);
  }, [saveId]);

  const projection = useMemo(() => seasonProjection(state), [state]);
  const derived = useMemo(() => {
    if (!state) return null;
    const team = state.teams[state.userTeamId];
    const recs = computeRecords(state);
    const rec = recs.get(team.id)!;
    const cap = screenCap(state, team.id);
    const next = userNextGame(state);
    const bye = isOnBye(state, team.id);
    const injured = injuredPlayers(state, team.id);
    const onIr = irCount(state, team.id);
    const issues = rosterIssues(state, team.id);
    const clip = rosterCapView(state, team.id);
    const div = divisionStandings(state, team.division);
    const divRankLabel = seasonHasResults(state)
      ? divisionRankLabelFrom(state, team.id, div, state.season)
      : null;
    const roster = state.players.filter(
      (p) => p.teamId === team.id && !p.retired && !p.prospect
    );
    const topPerformers = teamLeaders(state, team.id);
    const lastResults = weekGames(state, Math.max(1, state.week - 1)).filter((g) => g.played);
    const owner = team.owner ? ownerSeasonGoal(state, team.id) : null;
    return { team, rec, recs, owner, cap, next, bye, injured, onIr, issues, clip, div, divRankLabel, roster, topPerformers, lastResults };
  }, [state]);

  if (!state || !derived) return null;
  const { team, rec, cap, next, bye, injured, onIr, issues, clip, divRankLabel, roster, topPerformers } = derived;
  const cal = calendarView(state);
  const weekly = state.phase === "regular" || state.phase === "playoffs";
  const studies = weekly && cal.window === "filmFocus" ? manualFilmLeft(state) : 0;
  const scratches = weekly && next?.week === state.week ? gamedayInactiveView(state, team.id).stillNeed : 0;
  const offers = incomingOffersOnTheTable(state);
  const filmNews = focusFilmLines(state);

  const isOffseason = state.phase.startsWith("offseason");
  const step = OFFSEASON_STEPS[state.phase];
  const phaseCopy = step ? offseasonPhaseCopy(state, step.description) : null;
  const departure = team.coaches && (!team.coaches.oc || !team.coaches.dc) ? userDeparture(state) : "";
  const isRecap = state.phase === "offseason-recap";
  const recap = isRecap || state.phase.startsWith("offseason")
    ? presentSeasonReview(state)
    : null;
  const userSeasonGames = recap?.userGames ?? [];

  const camp = preseasonView(state);
  const resignWalk = hubResignWalkWarning(state);
  const firing = seasonReviewFiringWarning(state);
  const postseasonMode = postseasonCardMode(state.phase);
  const startSteps = firstHubSteps(state, guideSeen);
  const startDone = startSteps?.filter((s) => s.done).length ?? 0;
  const hideStart = () => {
    setStartHidden(true);
    try { window.localStorage.setItem(`gg-start-here-hidden:${state.id}`, "1"); } catch { /* storage blocked: hide for this visit */ }
  };

  return (
    <div className="club-hub space-y-4" style={{
      "--club": team.primary, "--trim": team.secondary, "--stadium": stadium(team),
    } as CSSProperties}>
      {weekly && hasCalledGame(state) && <Link href="/play" className="block rounded-lg border border-current px-4 py-3 text-sm">
        {state.sealedLive ? "Final score saved · Review and record result →" :
          "Resume game → Advancing lets the coach finish from your last snap."}
      </Link>}
      <div className="club-hero">
        <div className="club-art" aria-hidden>
          <MatchHelmet club={team} />
        </div>
        <div className="club-copy">
          <p className="club-phase">
            {state.phase === "offseason-final" && camp?.nextWeek && `Training camp · Game ${camp.nextWeek} of 3 before `}
            {phaseHeading(state.season, state.phase)}
            {state.phase === "regular" && ` · Week ${state.week} of ${REGULAR_SEASON_WEEKS}`}
          </p>
          <h1><span>{team.city}</span> {team.name}</h1>
          <p className="club-standing">
            <b>{recordString(rec)}</b> · {divRankLabel ?? divisionName(team.division)}
          </p>
          {weekly && next && <Link href="/week" className="block mt-2 text-sm font-medium">
            Week {next.week} {next.homeId === team.id ? "vs" : "at"} {state.teams[next.homeId === team.id ? next.awayId : next.homeId].name} →
          </Link>}
          <PhaseAction state={state} />
          {(studies > 0 || scratches > 0) && <div className="mt-2 w-fit rounded-lg bg-slate-950/80 px-2.5 py-1.5 text-xs leading-5 text-white">
            {studies > 0 && <Link className="block underline" href="/draft">{studies} film {studies === 1 ? "study expires" : "studies expire"}</Link>}
            {scratches > 0 && <Link className="block underline" href="/week#inactives">{scratches} automatic {scratches === 1 ? "scratch" : "scratches"}</Link>}
          </div>}
          {next && (
            <a className="bos-inbox-link" href="#inbox" onClick={() => markGuideStep(state.id, "inbox")}>
              Jump to decisions ↓
            </a>
          )}
        </div>
        <StadiumTour key={team.abbr} club={team} />
      </div>
      <div className="club-stats">
        {derived.owner && !isOffseason ? (
          <Stat label="Owner target" value={`${derived.owner.expectedWins} wins`} sub="Season goal · See Staff for job security" />
        ) : (
          cal.window === "privateVisits" ? <Stat label="Scouting visits" value={`${cal.visitsRemaining}/${PRIVATE_VISIT_CAP}`} sub={cal.label} />
          : <Stat label={state.phase === "offseason-final" ? "Camp" : "Scouting"} value={state.phase === "offseason-final" ? (camp?.nextWeek ? "Preseason" : "Cutdown") : cal.label} sub={state.phase === "offseason-final" ? "Evaluate the roster" : "Open the draft board"} />
        )}
        <Stat
          label="Cap Space"
          value={formatMoney(cap.space)}
          sub={cap.dead > 0 ? `${formatMoney(cap.dead)} dead` : "no dead money"}
          tone={capSpaceTone(cap.space)}
        />
        <Stat
          label="Roster"
          value={clip.label}
          sub={clip.cutdown ? clip.sub : `${injured.length} injured`}
          tone={clip.tone === "warn" ? "warn" : undefined}
        />
        <Stat
          label="Point Diff"
          sub={`${rec.pf} PF · ${rec.pa} PA`}
          value={fmtSigned(rec.pf - rec.pa)}
          tone={rec.pf - rec.pa > 0 ? "success" : rec.pf - rec.pa < 0 ? "danger" : "neutral"}
        />
      </div>

      <KickoffRoom state={state} />
      <RetirementOutlook projection={projection} />
      {isOffseason && step && (
        <div className="bg-[var(--color-surface-2)] border border-[var(--color-line-soft)] rounded-lg px-3 py-2.5">
          <div className="text-xs font-medium">{simming && simLabel ? simLabel : franchiseCalendar(state).now}</div>
          <div className="text-xs text-[var(--color-muted)] mt-0.5">
            {state.phase === "offseason-draft" && state.draft?.complete ? franchiseCalendar(state).detail : deskCopy(hubCampFloorCopy(clip) ?? hubCampCutdownCopy(clip) ?? phaseCopy!.description)}
          </div>
          {resignWalk && (
            <div className="text-xs text-[var(--color-warn)] mt-1">
              {resignWalk}
            </div>
          )}
          {firing && (
            <div className="text-xs text-[var(--color-bad)] mt-1" role="status" data-firing-warning>
              {firing}
            </div>
          )}
          <div className="flex gap-2 mt-2">
            {phaseCopy?.hint && (
              <span className="text-xs text-[var(--color-muted)]" data-phase-hint>
                {phaseCopy.hint}
              </span>
            )}
            {state.phase === "offseason-fa" && (
              <Link href="/free-agency"><Button size="sm">Go to Free Agency</Button></Link>
            )}
            {state.phase === "offseason-draft" && (
              <Link href="/draft"><Button size="sm">Go to the Draft Room</Button></Link>
            )}
            {state.phase === "offseason-final" && (
              <Link href="/roster"><Button size="sm">Review the Roster</Button></Link>
            )}
          </div>
        </div>
      )}

      {isOffseason && state.phase !== "offseason-recap" && state.settings?.difficulty && derived.owner &&
        <p className="text-sm">Owner outlook · {state.season+1} projected target <b>{derived.owner.expectedWins} wins</b> · Locks at regular-season kickoff</p>}
      {isOffseason && !simming && <OffseasonPlan state={state} />}

      {/* ---- Weekly desk ---- */}
      <div className="club-desk">
        {/* ---- Decision inbox: the same list This Week shows ----------------- */}
        <div className="club-decisions">
          {!isOffseason && <ClubLineup state={state} roster={roster} />}
          <div id="inbox" className="scroll-mt-28">
            <DecisionInbox
              items={buildActionItems(state).action.map(item => departure && item.category === "staff" ?
                {...item, detail: departure + "Open Staff to hire a replacement. " + item.detail} : item)}
              state={state}
              subtitle="Roster, staff, contract and gameday decisions — urgent first."
              actions={
                issues.length > 0 ? (
                  <RosterRepairButton
                    mode="fix"
                    label={isOffseason ? "Review optional signings" : "Auto-fix"}
                    title={
                      clip.camp
                        ? `Review camp signings whose cap hit fits, up to ${clip.cap}. It does not cut you under the cap.`
                        : "Review signings up to 53, after holding back this draft and the camp roster. It does not cut you under the cap."
                    }
                  />
                ) : undefined
              }
            />
          </div>
        </div>

        {/* ---- Next game / last results ----------------------------------- */}
        {next ? (
          <ClubMatchup state={state} game={next} records={derived.recs} bye={bye}>
            {!bye && (state.phase === "regular" || state.phase === "playoffs") && (
              <Link href="/play">
                <span className="block rounded-lg bg-[var(--color-accent)] px-3.5 py-1.5 text-sm font-semibold text-[#06101f] hover:brightness-110">
                  Play the Game
                </span>
              </Link>
            )}
          </ClubMatchup>
        ) : (
          <Card
            title={bye ? "Bye week" : userSeasonGames.length > 0 ? "Season Recap" : state.phase === "preseason" ? "Season preparation" : "Season"}
            className="lg:col-span-1"
            padded={userSeasonGames.length === 0}
            actions={
              userSeasonGames.length > 0 ? (
                <Link href="/recap">
                  <Button size="sm" variant="ghost">Full recap</Button>
                </Link>
              ) : undefined
            }
          >
            {bye && state.phase === "regular" ? (
              <div className="space-y-3">
                <Empty title="Bye week" hint="No game this week. Advance to move on." />
              </div>
            ) : userSeasonGames.length > 0 ? (
              <Table head={["Wk", "Opp", "Result"]}>
                {userSeasonGames.slice(-8).map((r) => {
                  const opp = state.teams[r.opponentId];
                  return (
                    <Row key={r.game.id} highlight={r.won}>
                      <Cell align="left">
                        <span className="text-xs text-[var(--color-muted)]">
                          {r.game.playoffRound ? roundLabel(r.game.playoffRound) : r.game.week}
                        </span>
                      </Cell>
                      <Cell align="left">
                        <span className="flex items-center gap-1.5 min-w-0">
                          {opp && <TeamMark team={opp} size={16} />}
                          <span className="truncate text-xs">
                            {r.home ? "vs" : "@"} {opp?.abbr ?? "—"}
                          </span>
                        </span>
                      </Cell>
                      <Cell>
                        <span className={cx(
                          "tnum text-xs",
                          r.won && "text-[var(--color-good)]",
                          !r.won && !r.tied && "text-[var(--color-bad)]"
                        )}>
                          {r.won ? "W" : r.tied ? "T" : "L"} {r.us}–{r.them}
                        </span>
                      </Cell>
                    </Row>
                  );
                })}
              </Table>
            ) : state.phase === "preseason" ? (
              <div className="club-prep">
                <Link href="/depth-chart">Set your starters <span>Depth Chart →</span></Link>
                <Link href="/finances">Review contracts <span>Finances →</span></Link>
                <Link href="/front-office">Set your priorities <span>Front office →</span></Link>
              </div>
            ) : (
              <Empty title="No games scheduled" />
            )}
          </Card>
        )}
      </div>

      {startSteps && showStartHere(state, startSteps, startHidden) && (
        <details className="club-guide">
          <summary>First season guide <span>{startDone} of {startSteps.length} done</span></summary>
          <ol className="divide-y divide-[var(--color-line-soft)]" data-start-here>
            {startSteps.map((step) => (
              <li key={step.id} data-guide-step={step.id} data-done={step.done || undefined}>
                <Link
                  href={step.href}
                  onClick={() => { if (step.id === "inbox") markGuideStep(state.id, "inbox"); }}
                  className="flex items-start gap-3 px-4 py-2.5 hover:bg-[var(--color-surface-2)] transition-colors"
                >
                  <span
                    className={cx(
                      "mt-0.5 w-4 h-4 shrink-0 rounded-full border text-[10px] leading-none flex items-center justify-center",
                      step.done
                        ? "bg-[var(--color-good)] border-[var(--color-good)] text-[#06101f]"
                        : "border-[var(--color-line)]"
                    )}
                    aria-hidden
                  >
                    {step.done ? "✓" : ""}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cx("block text-sm font-medium", step.done && "text-[var(--color-muted)]")}>
                      {step.label}
                      <span className="sr-only">{step.done ? " (done)" : " (not done yet)"}</span>
                    </span>
                    <span className="block text-xs text-[var(--color-muted)]">{step.detail}</span>
                  </span>
                  <span className="text-xs text-[var(--color-faint)] shrink-0" aria-hidden>→</span>
                </Link>
              </li>
            ))}
          </ol>
          <p className="px-4 py-2.5 text-xs text-[var(--color-muted)] border-t border-[var(--color-line-soft)]">
            Skip any of it; nothing here blocks play. Stuck on a word? Tap any <span className="underline decoration-dotted underline-offset-2">dotted word</span> for a short definition, or open the{" "}
            <Link href="/glossary" className="text-link">Glossary</Link>.
          </p>
          <div className="px-4 pb-3">
            <Button size="sm" variant="ghost" onClick={hideStart}>Hide guide</Button>
          </div>
        </details>
      )}
      <BetaBanner />

      {/* The phase action leads; the playoff result follows it (one line at Season Review, gone after). */}
      {postseasonMode !== "none" && <PostseasonStatus state={state} compact={postseasonMode === "compact"} />}

      {camp && (camp.weeksLeft > 0 || camp.results.length > 0) && (
        <Card
          id="preseason"
          title="Preseason"
          actions={<div className="flex gap-3 text-sm text-link"><Link href="/roster#battles">Position Battles →</Link><Link href="/free-agency">Tryouts →</Link></div>}
          subtitle={
            camp.nextWeek
              ? `Week ${camp.nextWeek} of 3 next. Rest starters to evaluate reserves. Injuries carry over. Scores and stats stay in camp.`
              : "Three games played. Results do not count toward the season."
          }
        >
          <div className="space-y-3">
            {camp.weeksLeft > 0 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Starters' playing time">
                {(Object.keys(PRESEASON_PLAN_LABEL) as PreseasonPlan[]).map((plan) => (
                  <Button writes
                    key={plan}
                    size="sm"
                    pressed={camp.userPlan === plan}
                    onClick={() => apply((s) => { setUserPreseasonPlan(s, plan); return PRESEASON_PLAN_LABEL[plan]; })}
                  >
                    {PRESEASON_PLAN_LABEL[plan]}
                  </Button>
                ))}
              </div>
            )}
            {camp.weeksLeft > 0 && (() => {
              const reserves = campQuarterbacks(state).slice(1);
              const choice = reserves.find(q => q.id === preseasonFor(state)?.firstReserveId);
              const first = choice ?? reserves[0];
              const second = reserves.find(q => q !== first);
              return <div className="text-sm space-y-2">
                {!state.settings?.difficulty && !state.preseason?.rotateQbs ?
                  <p>Legacy rotation skips QB2 in a deep room. Choose a playing time or reserve to switch to individual QB substitutions.</p> :
                <p>{first ? <>{first.lastName} takes over when the starters finish.
                  {(second ? " " + second.lastName + " takes the second half." : " He stays in after halftime.")}</> :
                  "No healthy reserve quarterback. Your starter may have to play the whole game."} Injuries can change the order.</p>}
                {reserves.length > 1 && <div className="flex flex-wrap items-center gap-2">First reserve this game
                  {reserves.map(q => <Button key={q.id} writes size="sm" pressed={q === first}
                    onClick={() => apply(s => chooseReserve(s, q.id))}>{q.firstName} {q.lastName}</Button>)}
                </div>}
              </div>;
            })()}
            {camp.results.length > 0 && (
              <ul className="text-sm space-y-1">
                {camp.results.map((r) => (
                  <li key={r.week} className="flex items-center gap-2 tnum">
                    <Pill tone={r.outcome === "W" ? "good" : r.outcome === "L" ? "bad" : "default"}>{r.outcome}</Pill>
                    <span>Week {r.week} · {r.home ? "vs" : "at"} {r.opp} · {r.us}-{r.them}</span>
                  </li>
                ))}
              </ul>
            )}
            {camp.leaders.length > 0 && (
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1">Most preseason snaps</div>
                <ul className="text-xs space-y-0.5">
                  {camp.leaders.map((l) => (
                    <li key={l.playerId} className="flex gap-2 tnum">
                      <span className="w-8 shrink-0 text-[var(--color-muted)]">{l.pos}</span>
                      <span className="font-medium min-w-0 truncate">{l.name}</span>
                      <span className="text-[var(--color-muted)] shrink-0">{l.snaps} snaps</span>
                      <span className="text-[var(--color-muted)] min-w-0 truncate">{l.line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>
      )}

      {state.phase === "offseason-tag" && (() => {
        const moves = coachingCarouselMoves(state) ?? [];
        const split = splitCoachingCarousel(moves);
        const rows = carouselAll ? [...split.head, ...split.coordinators] : split.head;
        return (
          <Card
            title="Coaching Carousel"
            subtitle="Head coach moves first. Coordinator firings and hires are under Show all."
            padded={false}
          >
            {moves.length === 0 ? (
              <p className="p-4 text-sm text-[var(--color-muted)]">
                No head coach or coordinator was fired or hired this offseason.
              </p>
            ) : (
              <div>
                {rows.length === 0 ? (
                  <p className="p-4 text-sm text-[var(--color-muted)]">
                    No head-coach moves this offseason.
                  </p>
                ) : (
                  <div className="max-h-[320px] overflow-y-auto" tabIndex={0}>
                    <Table head={["Club", "Move", "Chair", "Coach"]}>
                      {rows.map((m, i) => (
                        <Row key={`${m.action}-${m.role}-${m.club}-${m.coach}-${i}`}>
                          <Cell align="left">{m.club}</Cell>
                          <Cell>{m.action === "fired" ? "Fired" : "Hired"}</Cell>
                          <Cell align="left">{m.chair}</Cell>
                          <Cell align="left">
                            {m.fromClub ? `${m.coach}, from the ${m.fromClub}` : m.coach}
                          </Cell>
                        </Row>
                      ))}
                    </Table>
                  </div>
                )}
                {split.coordinators.length > 0 && (
                  <div className="px-4 py-3 border-t border-[var(--color-line-soft)]">
                    <Button size="sm" variant="ghost" onClick={() => setCarouselAll((v) => !v)}>
                      {carouselAll ? "Head coaches" : "Show all"}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Card>
        );
      })()}

      {state.phase === "offseason-tag" && (() => {
        const taggedPlayer = clubFranchiseTaggedPlayer(state, team.id);
        const names = expiringPlayers(state, team.id)
          .slice()
          .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
        return (
          <Card
            title={<Term k="franchiseTag">Franchise Tag</Term>}
            subtitle="One exclusive tag this year. Tagged player stays on a 1-year tender and is not in that FA wave."
          >
            {taggedPlayer ? (
              <p className="text-sm">
                {taggedPlayer.firstName} {taggedPlayer.lastName} ({taggedPlayer.pos}) is
                tagged — {formatMoney(capHit(taggedPlayer.contract))} this year.
                The multi-year extension is the July 15 desk in camp, after the draft.
                Continue to open free agency.
              </p>
            ) : names.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">
                Nobody on this club is entering free agency. Continue to open the market.
              </p>
            ) : (
              <Table head={["Player", "Pos", "Age", "Tender", ""]} cols={["key", "key", "sm", "key", "key"]} sticky="last">
                {names.map((p) => {
                  const tender = franchiseTagSalary(state, p);
                  // The tender is his coming-year charge, on the tag-window meter.
                  const rookieWarning = rookieBillSigningWarning(state, cap.space, cap.space - tender);
                  return (
                    <Row key={p.id}>
                      <Cell align="left"><PlayerLink p={p} /></Cell>
                      <Cell><PosBadge pos={p.pos} /></Cell>
                      <Cell>{p.age}</Cell>
                      <Cell>
                        {formatMoney(tender)}
                        {rookieWarning && (
                          <div className="text-[11px] text-[var(--color-warn)] whitespace-normal max-w-[220px] ml-auto" data-rookie-bill-warning>
                            {rookieWarning}
                          </div>
                        )}
                      </Cell>
                      <Cell>
                        <ContractProposalButton kind="tag" playerId={p.id} label="Tag" />
                      </Cell>
                    </Row>
                  );
                })}
              </Table>
            )}
          </Card>
        );
      })()}

      {state.phase === "offseason-tag" && (() => {
        const rows = resignStepRows(state, team.id);
        return (
          <div id="resign" className="scroll-mt-4 min-w-0">
          <Card
            id="re-sign"
            title={<Term k="reSign">Re-sign</Term>}
            subtitle="Review the club offer and any counteroffer. Players can choose free agency. Unsigned players leave when you continue."
          >
            {rows.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">
                Nobody on this club is expiring. Continue will not walk anyone.
              </p>
            ) : (
              <Table head={[
                "Player",
                "Pos",
                "Age",
                <button
                  key="ovr"
                  type="button"
                  title="Sort by overall"
                  onClick={() => setResignOvrDesc((d) => !d)}
                  className="cursor-pointer hover:text-[var(--color-text)]"
                >
                  OVR{resignOvrDesc ? " ▼" : " ▲"}
                </button>,
                "POT",
                "Asking",
                "",
              ]} cols={["key", "sm", "sm", "key", "sm", "key", "key"]} sticky="last">
                {rows.slice().sort((a, b) => {
                  const av = presentedOvr(a.player.pos, a.player.ovr);
                  const bv = presentedOvr(b.player.pos, b.player.ovr);
                  const c = resignOvrDesc ? bv - av : av - bv;
                  return c || a.player.id - b.player.id;
                }).map((row) => {
                  const p = row.player;
                  const terms = row.offerable ? officeExtensionTerms(state, team.id, p) : null;
                  const pot = resignPot(p, state.history, state.developmentReview);
                  return (
                    <Row key={p.id}>
                      <Cell align="left"><PlayerLink p={p} /></Cell>
                      <Cell><PosBadge pos={p.pos} /></Cell>
                      <Cell>{p.age}</Cell>
                      <Cell><OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" /></Cell>
                      <Cell>{pot == null ? "—" : pot}</Cell>
                      <Cell>{formatMoney(row.asking)}</Cell>
                      <Cell>
                        <div className="flex gap-1 justify-end">
                          <ContractProposalButton
                            kind="offer"
                            playerId={p.id}
                            label="Offer"
                            disabled={!row.offerable}
                            title={
                              terms
                                ? `Club offer ${terms.years}yr / ${formatMoney(terms.apy)} per year. Meet asking pays ${formatMoney(Math.max(row.asking, terms.apy))}.`
                                : "A tagged tender is extended on the July 15 desk in camp."
                            }
                          />
                          <ContractProposalButton
                            kind="meet-asking"
                            playerId={p.id}
                            label="Meet asking"
                            disabled={!row.offerable}
                            title={
                              terms
                                ? `Meet the ${formatMoney(Math.max(row.asking, terms.apy))} ask`
                                : "A tagged tender is extended on the Hub."
                            }
                          />
                        </div>
                      </Cell>
                    </Row>
                  );
                })}
              </Table>
            )}
          </Card>
          </div>
        );
      })()}

      {legacyCampReview(state) && <p className="text-sm">One-time review for an older save. Finish any remaining options and tag extensions before advancing.</p>}
      {state.phase === "offseason-final" && campDeadlinesPassed(state) &&
        <p className="text-sm">Spring options and July tag extensions closed before Game 1. Existing deals stand. Unused options have lapsed and unextended tags remain one-year tenders.</p>}
      {state.phase === "offseason-final" && !campDeadlinesPassed(state) && (() => {
        const tagged = tagExtensionPlayers(state, team.id)
          .slice()
          .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
        const extended = (state.tagExtensions ?? []).filter(
          (e) => e.season === state.season && e.teamId === team.id && e.extended
        );
        return (
          <Card
            title={<Term k="tagExtension">Tag Extension</Term>}
            subtitle={state.settings?.difficulty ? "July 15 · Extensions add years after the guaranteed tender. Skip keeps the one-year deal." : "July 15 · Convert the tender or play the tag year."}
          >
            {extended.length > 0 && (
              <p className="text-sm mb-2">
                Extended. He is no longer a tag-year rental.
              </p>
            )}
            {tagged.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">
                {extended.length > 0
                  ? "No other tagged player is waiting on an extension."
                  : clubFranchiseTaggedPlayer(state,team.id)
                    ? "Extension skipped. The player remains on his guaranteed one-year tender."
                    : "Nobody on this club is on a franchise tag."}
              </p>
            ) : (
              <Table head={["Player", "Pos", "Age", "Deal", ""]} cols={["key", "sm", "sm", "key", "key"]} sticky="last">
                {tagged.map((p) => {
                  const terms = tagExtensionTerms(state, team.id, p);
                  const testing = extensionResponse(state,team.id,p) === "market";
                  return (
                    <Row key={p.id}>
                      <Cell align="left"><PlayerLink p={p} /></Cell>
                      <Cell><PosBadge pos={p.pos} /></Cell>
                      <Cell>{p.age}</Cell>
                      <Cell>{testing ? "Testing free agency after the tag year" : <>{state.settings?.difficulty ? "+" + (terms.years-1) : terms.years}yr / {formatMoney(terms.apy)} per year</>}</Cell>
                      <Cell>
                        <div className="flex gap-1 justify-end">
                          {!testing && <ContractProposalButton kind="tag-extension" playerId={p.id} label="Extend" />}
                          <Button writes
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              apply((s) => {
                                const r = skipTagExtension(s, s.userTeamId, p.id);
                                return r.ok
                                  ? `${p.firstName} ${p.lastName} plays the tag year`
                                  : r.reason;
                              })
                            }
                          >
                            Skip
                          </Button>
                        </div>
                      </Cell>
                    </Row>
                  );
                })}
              </Table>
            )}
          </Card>
        );
      })()}

      {state.phase === "offseason-final" && !campDeadlinesPassed(state) && (() => {
        const room = optionRoom(state, team.id);
        const names = fifthYearOptionPlayers(state, team.id)
          .slice()
          .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
        const candidate = review?.rev === rev && names.find(p => p.id === review.id);
        const price = candidate ? fifthYearOptionSalary(state,candidate) : 0;
        const picked = (state.fifthYearOptions ?? []).filter(
          (o) => o.season === state.season && o.teamId === team.id && o.pickedUp
        );
        return (
          <Card
            title={<Term k="fifthYearOption">Fifth-Year Option</Term>}
            subtitle={`${legacyCampReview(state) ? "Before advancing" : "Spring deadline before Game 1"} · Projected ${state.season + 2} room · ${formatMoney(room)} before options still pending. Year 5 is guaranteed. Decline to let him reach free agency after year 4.`}
          >
            {candidate && review && <OptionReview
              title={candidate.firstName + " " + candidate.lastName + " · Year 5"}
              action={review.pick ? "Confirm pickup" : "Confirm decline"}
              onCancel={() => setReview(null)}
              onConfirm={() => {
                setReview(null);
                apply(s => {
                  const decide = review.pick ? applyFifthYearOption : declineFifthYearOption;
                  const result = decide(s,s.userTeamId,candidate.id);
                  return result.ok ? candidate.lastName + (review.pick ? " · option picked up" : " · option declined") : result.reason;
                });
              }}>
              <p>{review.pick ? "Guarantee " + formatMoney(price) + " for " + (state.season+2) + "." :
                "Give up the option permanently. You can still negotiate an extension before his current deal expires."}</p>
              <p>Projected {state.season+2} room · {formatMoney(room)} → {formatMoney(review.pick ? room-price : room)}</p>
              <p>Year 4 charges stay the same. Future roster moves may change projected room.</p>
            </OptionReview>}
            {picked.length > 0 && (
              <p className="text-sm mb-2">
                {picked.length === 1 ? "Option picked up. " : `${picked.length} options picked up. `}
                They stay through year 5.
              </p>
            )}
            {names.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">
                {picked.length > 0
                  ? "No other first-rounder is eligible."
                  : "No first-rounder is eligible for a fifth-year option."}
              </p>
            ) : (
              <Table head={["Player", "Pos", "Age", "Tender", ""]} cols={["key", "sm", "sm", "key", "key"]} sticky="last">
                {names.map((p) => {
                  const tender = fifthYearOptionSalary(state, p);
                  return (
                    <Row key={p.id}>
                      <Cell align="left"><PlayerLink p={p} /></Cell>
                      <Cell><PosBadge pos={p.pos} /></Cell>
                      <Cell>{p.age}</Cell>
                      <Cell>{formatMoney(tender)}
                        <small className="block">Extension offer · {formatMoney(officeExtensionTerms(state,team.id,p).apy)}/yr</small>
                        <small className="block" style={{ color: tender > room ? "var(--color-bad)" : "var(--color-muted)" }}>
                          {tender > room ? `Short ${formatMoney(tender - room)} in ${state.season + 2}` : `${formatMoney(room - tender)} left in ${state.season + 2}`}
                        </small>
                      </Cell>
                      <Cell>
                        <div className="flex gap-1 justify-end">
                          <Button writes disabled={tender > room} size="sm"
                            onClick={() => setReview({id:p.id,pick:true,rev})}>Pick up</Button>
                          <Button writes size="sm" variant="ghost"
                            onClick={() => setReview({id:p.id,pick:false,rev})}>Decline</Button>
                        </div>
                      </Cell>
                    </Row>
                  );
                })}
              </Table>
            )}
            {(names.length > 0 || picked.length > 0) && <CapOutlook state={state} compact />}
          </Card>
        );
      })()}

      {claimableWaivers(state) > 0 && (
        <Card
          title="Waivers"
          subtitle={`${claimableWaivers(state)} player${claimableWaivers(state) === 1 ? "" : "s"} you can claim on the wire`}
          actions={
            <Link href="/roster">
              <Button size="sm">Claim players</Button>
            </Link>
          }
        >
          <p className="text-sm text-[var(--color-muted)]">
            Cuts pass waivers before a practice-squad stash or free agency. Inverse
            standings — worse record claims first. No cash bid.
          </p>
        </Card>
      )}

      {offers.length > 0 && (
        <Card
          title="Trade Offers"
          subtitle={`${offers.length} club${offers.length === 1 ? "" : "s"} waiting on an answer`}
          actions={
            <Link href="/trades">
              <Button size="sm" title="Read the offers in full and accept or turn them down">
                Review offers
              </Button>
            </Link>
          }
        >
          <div className="space-y-2">
            {offers.map((o) => (
              <div key={o.id} className="flex items-start gap-2.5 text-sm">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0" />
                <div className="min-w-0">
                  <div>
                    {state.teams[o.fromTeamId].abbr} want{" "}
                    {o.get.map((a) => tradeBoardAssetLabel(state, a)).join(", ") || "nothing"}
                  </div>
                  <div className="text-xs text-[var(--color-muted)]">
                    Offering {o.give.map((a) => tradeBoardAssetLabel(state, a)).join(", ") || "nothing"}
                    {state.phase === "regular" && <span className="block">{offerExpiryText(state, o)}</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {filmNews.length > 0 && (
        <Card title="Scouting" subtitle={`Week ${filmNews[0].week} film`}>
          <ul className="space-y-1">
            {filmNews.map((line) => (
              <li key={line.playerId} className="text-sm">{line.text}</li>
            ))}
          </ul>
        </Card>
      )}

      {isRecap && recap && (
        <SeasonReviewPanels state={state} projection={projection} view={recap} />
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        {/* ---- Division ----------------------------------------------------- */}
        <Card title={divisionName(team.division)} className="lg:col-span-1" padded={false}>
          <Table head={["Team", "W", "L", "PCT"]}>
            {derived.div.map((r) => {
              const t = state.teams[r.teamId];
              const g = r.w + r.l + r.t;
              return (
                <Row key={r.teamId} highlight={r.teamId === team.id}>
                  <Cell align="left">
                    <span className="flex items-center gap-2">
                      <TeamMark team={t} size={18} />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </Cell>
                  <Cell>{r.w}</Cell>
                  <Cell>{r.l}</Cell>
                  <Cell>{g === 0 ? "—" : ((r.w + r.t * 0.5) / g).toFixed(3).replace(/^0/, "")}</Cell>
                </Row>
              );
            })}
          </Table>
        </Card>

        {/* ---- Injuries ----------------------------------------------------- */}
        <Card title="Injury Report" subtitle={`${injured.length} out on the 53${onIr ? ` · ${onIr} on IR` : ""}`} className="lg:col-span-1" padded={false}>
          {injured.length === 0 ? (
            <Empty title={onIr > 0 ? `${onIr} on IR` : "Everyone's healthy"} />
          ) : (
            <Table head={["Player", "Injury", "Wks"]}>
              {injured.slice(0, 8).map((p) => (
                <Row key={p.id}>
                  <Cell align="left">
                    <span className="flex items-center gap-2 min-w-0">
                      <PosBadge pos={p.pos} />
                      <PlayerLink p={p} className="truncate" />
                    </span>
                  </Cell>
                  <Cell align="right"><span className="text-xs text-[var(--color-muted)]">{labelCase(p.injuryDesc ?? "Injured")}</span></Cell>
                  <Cell>{p.injuryWeeks}</Cell>
                </Row>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* ---- Team leaders -------------------------------------------------- */}
        <Card title="Team Leaders" subtitle={`${state.season} season`} padded={false}>
          {topPerformers.length === 0 ? (
            <Empty title="No games played yet" hint="Play a week to see who's producing." />
          ) : (
            <Table head={["Stat", "Player", "OVR", "Line"]}>
              {topPerformers.map((row) => (
                <Row key={row.kind}>
                  <Cell align="left">
                    <span className="text-xs text-[var(--color-muted)]">{row.label}</span>
                  </Cell>
                  <Cell align="left">
                    <span className="flex items-center gap-2 min-w-0">
                      <PlayerPortrait player={row.player} size={32} />
                      <PosBadge pos={row.player.pos} />
                      <PlayerLink p={row.player} className="truncate" />
                    </span>
                  </Cell>
                  <Cell><OvrBadge ovr={presentedOvr(row.player.pos, row.player.ovr)} size="sm" /></Cell>
                  <Cell><span className="text-xs text-[var(--color-muted)]">{row.text}</span></Cell>
                </Row>
              ))}
            </Table>
          )}
        </Card>

        {/* ---- Activity ------------------------------------------------------ */}
        <Card title="Around the League" padded={false}>
          <LeagueHeadlines state={state} />
          <details>
            <summary className="cursor-pointer px-4 py-2 text-xs font-semibold">Recent activity</summary>
          {state.log.length === 0 ? (
            <Empty title="Nothing has happened yet" />
          ) : (
            <div className="max-h-[320px] overflow-y-auto divide-y divide-[var(--color-line-soft)]" tabIndex={0}>
              {state.log.slice(-40).reverse().map((e, i) => (
                <div key={i} className="px-4 py-2 flex items-start gap-2.5">
                  <span
                    className={cx(
                      "mt-1.5 w-1.5 h-1.5 rounded-full shrink-0",
                      e.kind === "injury" ? "bg-[var(--color-bad)]"
                      : e.kind === "milestone" ? "bg-[var(--color-elite)]"
                      : e.kind === "transaction" ? "bg-[var(--color-accent)]"
                      : e.kind === "draft" ? "bg-[var(--color-warn)]"
                      : "bg-[var(--color-faint)]"
                    )}
                  />
                  <span className="text-xs leading-relaxed min-w-0"><NewsText text={presentNewsText(presentNewsRatings(state, e.text))} /></span>
                </div>
              ))}
            </div>
          )}
          </details>
          <Link href="/league#activity" className="text-link block px-4 py-2 text-xs">All activity →</Link>
        </Card>
      </div>

      {roster.length > 0 && (
        <Card
          title="Roster Snapshot"
          subtitle="Your five highest-rated players"
          actions={<Link href="/roster"><Button size="sm" variant="ghost">Full roster</Button></Link>}
          padded={false}
        >
          <Table head={["Player", "Pos", "Age", "OVR", "Cap Hit"]}>
            {roster
              .slice()
              .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id)
              .slice(0, 5)
              .map((p) => (
                <Row key={p.id}>
                  <Cell align="left"><PlayerLink p={p} /></Cell>
                  <Cell><PosBadge pos={p.pos} /></Cell>
                  <Cell>{p.age}</Cell>
                  <Cell><OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" /></Cell>
                  <Cell>{formatMoney(screenCapHit(state, p))}</Cell>
                </Row>
              ))}
          </Table>
        </Card>
      )}

      {state.phase === "regular" && derived.lastResults.length > 0 && (
        <Card title={`Week ${Math.max(1, state.week - 1)} Results`} padded={false}>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--color-line-soft)]">
            {derived.lastResults.map((g) => {
              const h = state.teams[g.homeId];
              const a = state.teams[g.awayId];
              const mine = g.homeId === team.id || g.awayId === team.id;
              return (
                <Link
                  key={g.id}
                  href={`/game/${g.id}`}
                  className={cx(
                    "bg-[var(--color-surface)] hover:bg-[var(--color-surface-2)] p-3 transition-colors",
                    mine && "bg-[var(--color-accent-dim)]/30"
                  )}
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <TeamMark team={a} size={16} />
                      <span className="truncate">{a.abbr}</span>
                    </span>
                    <span className={cx("tnum", g.awayScore > g.homeScore && "font-semibold")}>{g.awayScore}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <TeamMark team={h} size={16} />
                      <span className="truncate">{h.abbr}</span>
                    </span>
                    <span className={cx("tnum", g.homeScore > g.awayScore && "font-semibold")}>{g.homeScore}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
