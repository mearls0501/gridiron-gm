"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { shouldDismissSimMenu, simRoundLabel } from "@/lib/view/simMenu";
import { claimableWaivers } from "@/lib/view/waiverDesk";
import { offseasonPhaseCopy } from "@/lib/view/phaseCopy";
import { PHASE_LABEL } from "@/components/Shell";
import {
  Button, Card, Cell, Empty, OvrBadge, Pill, PlayerLink, PosBadge, Row, Stat, Table, TeamMark, cx, NewsText } from "@/components/ui";
import {
  capHit, computeRecords, formatMoney, irCount, recordString, rosterIssues,
} from "@/lib/core/select";
import { userNextGame, isOnBye, injuredPlayers, weekGames } from "@/lib/core/season/engine";
import { roundLabel } from "@/lib/core/season/playoffs";
import { PostseasonStatus } from "@/components/PostseasonStatus";
import { postseasonView } from "@/lib/view/postseason";
import { divisionRankLabelFrom, divisionStandings, seasonHasResults } from "@/lib/core/season/standings";
import {
  applyFifthYearOption, applyFranchiseTag, clubFranchiseTaggedPlayer,
  declineFifthYearOption, expiringPlayers, fifthYearOptionPlayers, fifthYearOptionSalary,
  franchiseTagSalary, officeExtensionTerms, OFFSEASON_STEPS,
  skipTagExtension, tagExtensionPlayers, tagExtensionTerms,
} from "@/lib/core/offseason";
import { Rng } from "@/lib/core/rng";
import { incomingOffersOnTheTable } from "@/lib/core/trades";
import { tradeBoardAssetLabel } from "@/lib/view/tradeBoard";
import { REGULAR_SEASON_WEEKS, ROSTER_LIMIT, TRADE_DEADLINE_WEEK, isHarsh, weatherLabel, type GameState } from "@/lib/core/types";
import { SeasonReviewPanels } from "@/components/SeasonReview";
import { RosterRepairButton } from "@/components/RosterRepairButton";
import { CutdownReview } from "@/components/CutdownReview";
import { planRosterRepair, type RosterRepairPlan } from "@/lib/view/rosterRepair";
import { DecisionInbox } from "@/components/DecisionInbox";
import { buildActionItems } from "@/lib/core/season/briefing";
import { ContractProposalButton } from "@/components/ContractProposalButton";
import { presentSeasonReview } from "@/lib/view/seasonReview";
import { hubCampCutdownCopy, hubCampFloorCopy, rosterCapView } from "@/lib/view/rosterCap";
import { hubAdvanceBlock } from "@/lib/view/seasonStartGate";
import { offseasonContinueCapNote } from "@/lib/store/offseasonContinue";
import { rookieBillSigningWarning } from "@/lib/view/rookieBill";
import { seasonReviewFiringWarning } from "@/lib/view/jobSecurity";
import { PRESEASON_PLAN_LABEL, preseasonView } from "@/lib/view/preseasonView";
import { setUserPreseasonPlan } from "@/lib/core/preseason";
import { PreseasonPlan } from "@/lib/core/types";
import { hubResignWalkWarning, resignPot, resignStepRows, screenCap } from "@/lib/view/resignStep";
import { coachingCarouselMoves, splitCoachingCarousel } from "@/lib/view/coachingCarousel";
import { teamLeaders } from "@/lib/view/teamLeaders";
import { presentedOvr } from "@/lib/core/ratings";
import { presentNewsText } from "@/lib/view/draftYear";
import { presentNewsRatings } from "@/lib/view/newsRatings";
import { PRIVATE_VISIT_CAP, calendarView } from "@/lib/core/scouting";
import { focusFilmLines } from "@/lib/core/scoutStaff";

/** Live label while Hub simTo yields between weeks. */
function hubSimLabel(state: GameState): string {
  if (state.phase === "regular") return `Simming… Week ${state.week}`;
  if (state.phase === "playoffs") {
    const round = state.playoffs?.round;
    return round ? `Simming… ${roundLabel(round)}` : "Simming… Playoffs";
  }
  const phase = PHASE_LABEL[state.phase];
  return phase ? `Simming… ${phase}` : "Simming…";
}

/** One row in the Sim dropdown. */
function SimOption({ label, hint, onClick }: { label: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="w-full text-left px-3 py-2.5 hover:bg-[var(--color-surface-2)] focus-visible:bg-[var(--color-surface-2)] transition-colors cursor-pointer"
    >
      <span className="block text-xs font-medium">{label}</span>
      <span className="block text-xs text-[var(--color-muted)] mt-0.5">{hint}</span>
    </button>
  );
}

/**
 * The hub.
 *
 * One rule drives this screen: whatever the franchise needs next, the button
 * for it is here. The previous build hid week advancement on an admin page and
 * told users to click a button that did not exist — this is the fix for that.
 */
export default function Hub() {
  const state = useGame((s) => s.state);
  const advance = useGame((s) => s.advance);
  const apply = useGame((s) => s.apply);
  const simTo = useGame((s) => s.simTo);
  const busy = useGame((s) => s.busy);
  const simming = useGame((s) => s.simming);
  const simLabel = useGame((s) => s.simLabel);
  const [confirming, setConfirming] = useState(false);
  const [cutdown, setCutdown] = useState<{ plan: RosterRepairPlan; rev: number } | null>(null);
  const rev = useGame((s) => s.rev);
  const setError = useGame((s) => s.setError);
  const [simMenu, setSimMenu] = useState(false);
  const [carouselAll, setCarouselAll] = useState(false);
  const [resignOvrDesc, setResignOvrDesc] = useState(true);
  const simMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!simMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const insideControl = !!(
        simMenuRef.current &&
        e.target instanceof Node &&
        simMenuRef.current.contains(e.target)
      );
      if (shouldDismissSimMenu({ type: e.type, insideControl })) setSimMenu(false);
    };
    const items = () =>
      [...(simMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldDismissSimMenu({ type: e.type, key: e.key, insideControl: true })) {
        setSimMenu(false);
        // Hand focus back to the button that opened the menu.
        simMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
        return;
      }
      const list = items();
      if (list.length === 0) return;
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      let to = -1;
      if (e.key === "ArrowDown") to = at < 0 ? 0 : (at + 1) % list.length;
      else if (e.key === "ArrowUp") to = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length;
      else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = list.length - 1;
      else if (e.key === "Tab") { setSimMenu(false); return; }
      if (to >= 0) {
        e.preventDefault();
        list[to].focus();
      }
    };
    // Opening from the keyboard lands on the first destination.
    if (simMenuRef.current?.contains(document.activeElement)) items()[0]?.focus();
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [simMenu]);

  const runSim = (target: Parameters<typeof simTo>[0]) => {
    setSimMenu(false);
    void simTo(target);
  };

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
    return { team, rec, cap, next, bye, injured, onIr, issues, clip, div, divRankLabel, roster, topPerformers, lastResults };
  }, [state]);

  if (!state || !derived) return null;
  const { team, rec, cap, next, bye, injured, onIr, issues, clip, divRankLabel, roster, topPerformers } = derived;
  const cal = calendarView(state);
  const offers = incomingOffersOnTheTable(state);
  const filmNews = focusFilmLines(state);
  const postseason = postseasonView(state);

  const isOffseason = state.phase.startsWith("offseason");
  const step = OFFSEASON_STEPS[state.phase];
  const phaseCopy = step ? offseasonPhaseCopy(state, step.description) : null;
  const isRecap = state.phase === "offseason-recap";
  const recap = isRecap || state.phase.startsWith("offseason")
    ? presentSeasonReview(state)
    : null;
  const userSeasonGames = recap?.userGames ?? [];

  const camp = preseasonView(state);
  const primaryLabel = (() => {
    if (state.phase === "preseason") return "Start the Season";
    if (state.phase === "offseason-final" && camp?.nextWeek) return `Play Preseason Week ${camp.nextWeek}`;
    if (state.phase === "regular") return bye ? `Advance Week ${state.week} (Bye)` : `Play Week ${state.week}`;
    if (state.phase === "playoffs") {
      if (state.playoffs?.complete) return "Continue to the Offseason";
      if (postseason?.status === "eliminated" || postseason?.status === "missed") {
        return `Continue league: ${roundLabel(state.playoffs!.round)}`;
      }
      if (postseason?.status === "bye") return "Sim Wild Card (your bye)";
      return state.playoffs ? simRoundLabel(state.playoffs.round) : "Sim Round";
    }
    return step?.action ?? "Continue";
  })();

  const advanceBlock = hubAdvanceBlock(state.phase, issues);
  const canAdvance = advanceBlock === null;
  const capOver = issues.some((i) => i.kind === "overCap");
  const rookieNote = offseasonContinueCapNote(state);
  const resignWalk = hubResignWalkWarning(state);
  const firing = seasonReviewFiringWarning(state);

  const doAdvance = () => {
    setConfirming(false);
    advance();
  };

  // Start the Season from a finished camp: a roster that is not a legal 53
  // gets the cutdown plan to review (N1); a legal one goes to the confirm.
  const startsSeason = state.phase === "offseason-final" && !camp?.nextWeek;
  const onPrimary = () => {
    if (startsSeason) {
      try {
        const plan = planRosterRepair(state, "cutdown");
        if (plan.changes.length > 0) {
          setCutdown({ plan, rev });
          return;
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not plan the cutdown.");
        return;
      }
    }
    if (isOffseason || state.phase === "preseason") setConfirming(true);
    else doAdvance();
  };

  return (
    <div className="space-y-4">
      {cutdown && <CutdownReview plan={cutdown.plan} rev={cutdown.rev} onClose={() => setCutdown(null)} />}
      {/* Last playoff result sits above the next sim control. */}
      <PostseasonStatus state={state} />
      {/* ---- Action bar ---------------------------------------------------- */}
      <Card padded={false} className="overflow-visible">
        <div className="p-4 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <TeamMark team={team} size={44} />
            <div className="min-w-0">
              <h1 className="text-lg font-semibold truncate">
                {team.city} {team.name}
              </h1>
              <p className="text-xs text-[var(--color-muted)] tnum">
                {state.season} {PHASE_LABEL[state.phase]}
                {state.phase === "regular" && ` · Week ${state.week} of ${REGULAR_SEASON_WEEKS}`}
                {" · "}
                {recordString(rec)} · {divRankLabel ?? team.division}
                {" · "}
                {cal.label} · {cal.visitsRemaining}/{PRIVATE_VISIT_CAP} visits
              </p>
            </div>
          </div>

          <div className="sm:ml-auto flex flex-wrap items-center gap-2">
            {!canAdvance && advanceBlock && (
              <span className="text-xs text-[var(--color-warn)] max-w-[260px]" data-cap-block>
                {advanceBlock}
                {capOver && (
                  <>
                    {" "}
                    <Link href="/finances" className="underline">Open Finances</Link>
                  </>
                )}
              </span>
            )}
            {confirming ? (
              <>
                {rookieNote && (
                  <span
                    className={`text-xs max-w-[260px] ${rookieNote.over ? "text-[var(--color-bad)]" : "text-[var(--color-muted)]"}`}
                    data-rookie-bill-confirm
                  >
                    {rookieNote.line}
                  </span>
                )}
                {firing && (
                  <span className="text-xs text-[var(--color-bad)] max-w-[260px]" data-firing-confirm>
                    The owner fires you when this continues.
                  </span>
                )}
                <Button variant="primary" size="lg" onClick={doAdvance}>Confirm</Button>
                <Button variant="ghost" size="lg" onClick={() => setConfirming(false)}>Cancel</Button>
              </>
            ) : (
              <>
                {(state.phase === "regular" || state.phase === "playoffs") && (
                  <div className="relative" ref={simMenuRef}>
                    <Button
                      size="lg"
                      disabled={busy || simming}
                      ariaHaspopup="menu"
                      ariaExpanded={simMenu}
                      onClick={() => setSimMenu(!simMenu)}
                    >
                      {simming ? hubSimLabel(state) : "Sim ▾"}
                    </Button>
                    {simMenu && (
                      <div role="menu" aria-label="Sim ahead" className="absolute right-0 top-full mt-1 z-30 w-60 bg-[var(--color-surface-3)] border border-[var(--color-line)] rounded-lg shadow-xl overflow-hidden">
                        {state.phase === "regular" && state.week < TRADE_DEADLINE_WEEK && (
                          <SimOption
                            label={`To the Trade Deadline (Wk ${TRADE_DEADLINE_WEEK})`}
                            hint="Stops while you can still make moves"
                            onClick={() => runSim("deadline")}
                          />
                        )}
                        {state.phase === "regular" && (
                          <SimOption
                            label="To End of Regular Season"
                            hint="Lands on the seeded playoff field"
                            onClick={() => runSim("seasonEnd")}
                          />
                        )}
                        <SimOption
                          label="Through the Playoffs"
                          hint="Crowns a champion, stops at the offseason"
                          onClick={() => runSim("champion")}
                        />
                      </div>
                    )}
                  </div>
                )}
                <Button
                  variant="primary"
                  size="lg"
                  disabled={busy || simming || !canAdvance}
                  onClick={onPrimary}
                >
                  {simming ? (simLabel ?? hubSimLabel(state)) : primaryLabel}
                </Button>
              </>
            )}
          </div>
        </div>

        {isOffseason && step && (
          <div className="px-4 pb-4 -mt-1">
            <div className="bg-[var(--color-surface-2)] border border-[var(--color-line-soft)] rounded-lg px-3 py-2.5">
              <div className="text-xs font-medium">{simming && simLabel ? simLabel : step.title}</div>
              <div className="text-xs text-[var(--color-muted)] mt-0.5">
                {hubCampFloorCopy(clip) ?? hubCampCutdownCopy(clip) ?? phaseCopy!.description}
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
          </div>
        )}
      </Card>

      {camp && (camp.weeksLeft > 0 || camp.results.length > 0) && (
        <Card
          title="Preseason"
          subtitle={
            camp.nextWeek
              ? `Week ${camp.nextWeek} of 3 next. Results inform the cut; they do not count.`
              : "Three games played. Results do not count toward the season."
          }
        >
          <div className="space-y-3">
            {camp.weeksLeft > 0 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Starters' playing time">
                {(Object.keys(PRESEASON_PLAN_LABEL) as PreseasonPlan[]).map((plan) => (
                  <Button
                    key={plan}
                    size="sm"
                    variant={camp.userPlan === plan ? "primary" : "default"}
                    onClick={() => apply((s) => { setUserPreseasonPlan(s, plan); return PRESEASON_PLAN_LABEL[plan]; })}
                  >
                    {PRESEASON_PLAN_LABEL[plan]}
                  </Button>
                ))}
              </div>
            )}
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
                  <div className="max-h-[320px] overflow-y-auto">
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
            title="Franchise Tag"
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
                        <Button
                          size="sm"
                          onClick={() =>
                            apply((s) => {
                              const rng = new Rng(s.rngState);
                              const r = applyFranchiseTag(s, s.userTeamId, p.id, rng, "comingYear");
                              s.rngState = rng.state;
                              return r.ok
                                ? `${p.firstName} ${p.lastName} is franchise-tagged`
                                : r.reason;
                            })
                          }
                        >
                          Tag
                        </Button>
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
            title="Re-sign"
            subtitle="Every expiring player. Offer or Meet asking before Continue, or he walks."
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
                  const pot = resignPot(p);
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

      {state.phase === "offseason-final" && (() => {
        const tagged = tagExtensionPlayers(state, team.id)
          .slice()
          .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
        const extended = (state.tagExtensions ?? []).filter(
          (e) => e.season === state.season && e.teamId === team.id && e.extended
        );
        return (
          <Card
            title="Tag Extension"
            subtitle="July 15 window. Convert the 1-year tender to a multi-year deal, or Skip and he plays the tag year."
          >
            {extended.length > 0 && (
              <p className="text-sm mb-2">
                Extended. He is no longer a tag-year rental.
                {tagged.length === 0 ? " Continue to start the season." : ""}
              </p>
            )}
            {tagged.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">
                {extended.length > 0
                  ? "No other tagged player is waiting on an extension."
                  : "Nobody on this club is on a franchise tag. Continue to camp/cutdown."}
              </p>
            ) : (
              <Table head={["Player", "Pos", "Age", "Deal", ""]} cols={["key", "sm", "sm", "key", "key"]} sticky="last">
                {tagged.map((p) => {
                  const terms = tagExtensionTerms(state, team.id, p);
                  return (
                    <Row key={p.id}>
                      <Cell align="left"><PlayerLink p={p} /></Cell>
                      <Cell><PosBadge pos={p.pos} /></Cell>
                      <Cell>{p.age}</Cell>
                      <Cell>{terms.years}yr / {formatMoney(terms.apy)}</Cell>
                      <Cell>
                        <div className="flex gap-1 justify-end">
                          <ContractProposalButton kind="tag-extension" playerId={p.id} label="Extend" />
                          <Button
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

      {state.phase === "offseason-final" && (() => {
        const names = fifthYearOptionPlayers(state, team.id)
          .slice()
          .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
        const picked = (state.fifthYearOptions ?? []).filter(
          (o) => o.season === state.season && o.teamId === team.id && o.pickedUp
        );
        return (
          <Card
            title="Fifth-Year Option"
            subtitle="First-rounders entering year 4 of the rookie deal. Pick up a guaranteed 5th year, or Decline and he hits FA after year 4."
          >
            {picked.length > 0 && (
              <p className="text-sm mb-2">
                {picked.length === 1 ? "Option picked up. " : `${picked.length} options picked up. `}
                They stay through year 5.
                {names.length === 0 ? " Continue to start the season." : ""}
              </p>
            )}
            {names.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">
                {picked.length > 0
                  ? "No other first-rounder is eligible."
                  : "No first-rounder is eligible for a fifth-year option. Continue to camp/cutdown."}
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
                      <Cell>{formatMoney(tender)}</Cell>
                      <Cell>
                        <div className="flex gap-1 justify-end">
                          <Button
                            size="sm"
                            onClick={() =>
                              apply((s) => {
                                const r = applyFifthYearOption(s, s.userTeamId, p.id);
                                return r.ok
                                  ? `${p.firstName} ${p.lastName} fifth-year option picked up`
                                  : r.reason;
                              })
                            }
                          >
                            Pick up
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              apply((s) => {
                                const r = declineFifthYearOption(s, s.userTeamId, p.id);
                                return r.ok
                                  ? `${p.firstName} ${p.lastName} fifth-year option declined`
                                  : r.reason;
                              })
                            }
                          >
                            Decline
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

      {/* ---- Decision inbox: the same list This Week shows ----------------- */}
      <DecisionInbox
        items={buildActionItems(state).action}
        state={state}
        subtitle="Roster, staff, contract and gameday decisions — urgent first."
        actions={
          issues.length > 0 ? (
            <RosterRepairButton
              mode="fix"
              label="Auto-fix"
              title={
                clip.camp
                  ? `Review camp signings whose cap hit fits, up to ${clip.cap}. It does not cut you under the cap.`
                  : "Review signings up to 53, after holding back this draft and the camp roster. It does not cut you under the cap."
              }
            />
          ) : undefined
        }
      />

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
          title="Trade offers"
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
        <SeasonReviewPanels state={state} view={recap} />
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Record" value={recordString(rec)} sub={`${rec.pf} PF · ${rec.pa} PA`} />
        <Stat
          label="Cap Space"
          value={formatMoney(cap.space)}
          sub={cap.dead > 0 ? `${formatMoney(cap.dead)} dead` : "no dead money"}
          tone={cap.space < 0 ? "bad" : undefined}
        />
        <Stat
          label="Roster"
          value={clip.label}
          sub={clip.cutdown ? clip.sub : `${injured.length} injured`}
          tone={clip.tone === "warn" ? "warn" : undefined}
        />
        <Stat
          label="Point Diff"
          value={`${rec.pf - rec.pa > 0 ? "+" : ""}${rec.pf - rec.pa}`}
          tone={rec.pf - rec.pa >= 0 ? "good" : "bad"}
        />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        {/* ---- Next game / last results ----------------------------------- */}
        <Card
          title={next ? "Next Game" : userSeasonGames.length > 0 ? "Season Recap" : "Season"}
          className="lg:col-span-1"
          padded={!( !next && userSeasonGames.length > 0 )}
          actions={
            !next && userSeasonGames.length > 0 ? (
              <Link href="/recap">
                <Button size="sm" variant="ghost">Full recap</Button>
              </Link>
            ) : undefined
          }
        >
          {next ? (
            (() => {
              const home = next.homeId === team.id;
              const opp = state.teams[home ? next.awayId : next.homeId];
              const oppRec = computeRecords(state).get(opp.id)!;
              const forecast = next.conditions?.weather;
              return (
                <div className="text-center py-2">
                  <div className="text-xs text-[var(--color-muted)]">
                    {next.playoffRound ? next.playoffRound : `Week ${next.week}`} · {home ? "Home" : "Away"}
                  </div>
                  <div className="flex items-center justify-center gap-3 my-3">
                    <TeamMark team={opp} size={40} />
                    <div className="text-left">
                      <div className="font-semibold">{opp.city} {opp.name}</div>
                      <div className="text-xs text-[var(--color-muted)] tnum">{recordString(oppRec)}</div>
                      {forecast && (
                        <div
                          className={cx(
                            "text-xs tnum mt-0.5",
                            isHarsh(forecast) ? "text-[var(--color-warn)]" : "text-[var(--color-faint)]"
                          )}
                        >
                          {weatherLabel(forecast)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {(state.phase === "regular" || state.phase === "playoffs") && (
                      <Link href="/play">
                        <Button size="sm" variant="primary">Play the Game</Button>
                      </Link>
                    )}
                    <Link href="/depth-chart">
                      <Button size="sm" variant="ghost">Check the depth chart</Button>
                    </Link>
                  </div>
                </div>
              );
            })()
          ) : bye && state.phase === "regular" ? (
            <div className="space-y-3">
              <Empty title="Bye week" hint="No game this week. Advance to move on." />
              <div className="text-center">
                <Link href="/play">
                  <Button size="sm">Play the Game</Button>
                </Link>
              </div>
            </div>
          ) : userSeasonGames.length > 0 ? (
            <Table head={["Wk", "Opp", ""]}>
              {userSeasonGames.slice(-8).map((r) => {
                const opp = state.teams[r.opponentId];
                return (
                  <Row key={r.game.id} highlight={r.won}>
                    <Cell align="left">
                      <span className="text-xs text-[var(--color-muted)]">
                        {r.game.playoffRound ?? r.game.week}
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
          ) : (
            <Empty
              title={state.phase === "preseason" ? "Season hasn't started" : "No games scheduled"}
              hint={state.phase === "preseason" ? "Start the season when your roster is set." : undefined}
            />
          )}
        </Card>

        {/* ---- Division ----------------------------------------------------- */}
        <Card title={team.division} className="lg:col-span-1" padded={false}>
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
                  <Cell align="right"><span className="text-xs text-[var(--color-muted)]">{p.injuryDesc}</span></Cell>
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
          {state.log.length === 0 ? (
            <Empty title="Nothing has happened yet" />
          ) : (
            <div className="max-h-[320px] overflow-y-auto divide-y divide-[var(--color-line-soft)]">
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
                  <Cell>{formatMoney(p.contract ? (p.contract.baseSalary[0] ?? 0) + (p.contract.bonusProrationYears > 0 ? p.contract.signingBonus / p.contract.bonusProrationYears : 0) : 0)}</Cell>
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
