"use client";

import { campSpecialists } from "@/lib/core/sim/game";
import { OffseasonPlan } from "@/components/OffseasonPlan";
import Link from "next/link";
import { OptionReview } from "./OptionReview";
import { legacyCampReview, tagExtensionPlayers, fifthYearOptionPlayers, fifthYearOptionSalary, optionRoom } from "@/lib/core/offseason/contracts";
import { deskCopy } from "@/lib/view/deskCopy";
import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { shouldDismissSimMenu } from "@/lib/view/simMenu";
import { roundLabel } from "@/lib/core/season/playoffs";
import { positionCount, rosterIssues } from "@/lib/core/select";
import { POSITION_ACTIVE_MAX, TRADE_DEADLINE_WEEK, type GameState } from "@/lib/core/types";
import { hubAdvanceBlock } from "@/lib/view/seasonStartGate";
import { offseasonContinueCapNote } from "@/lib/store/offseasonContinue";
import { seasonReviewFiringWarning } from "@/lib/view/jobSecurity";
import { planRosterRepair, type RosterRepairPlan } from "@/lib/view/rosterRepair";
import { pendingFinal, phaseActionPlan } from "@/lib/view/phaseAction";
import { CutdownReview } from "./CutdownReview";
import { PHASE_LABEL } from "./Shell";
import { Button } from "./ui";

/** Live label while simTo yields between weeks. */
export function phaseSimLabel(state: GameState): string {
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
 * The phase's primary action: Play Week, Sim Round, Continue to …, Start the
 * Season. Shared by the hub, This Week and Season Review so every screen that
 * can move the franchise offers the same button with the same confirm.
 */
export function PhaseAction({ state }: { state: GameState }) {
  const advance = useGame((s) => s.advance);
  const simTo = useGame((s) => s.simTo);
  const busy = useGame((s) => s.busy);
  const simming = useGame((s) => s.simming);
  const simLabel = useGame((s) => s.simLabel);
  const rev = useGame((s) => s.rev);
  const setError = useGame((s) => s.setError);
  const readOnly = useGame((s) => s.readOnly);
  const takeOver = useGame((s) => s.takeOver);
  const [lapse, setLapse] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [cutdown, setCutdown] = useState<{ plan: RosterRepairPlan; rev: number } | null>(null);
  const [simMenu, setSimMenu] = useState(false);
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

  // Another tab owns the franchise: no Play Week that silently does
  // nothing (playtest 3 m7). The phase action becomes the take-over prompt.
  if (readOnly) {
    return (
      <div className="flex flex-wrap items-center gap-2" data-phase-action data-read-only-action>
        <span className="text-xs text-[var(--color-muted)] max-w-[260px]">
          This franchise is open in another tab. Take over here?
        </span>
        <Button variant="primary" size="lg" disabled={busy} onClick={() => void takeOver()}>
          {busy ? "Taking over…" : "Take over here"}
        </Button>
      </div>
    );
  }

  const plan = phaseActionPlan(state);
  const final = pendingFinal(state);
  const issues = rosterIssues(state, state.userTeamId);
  const advanceBlock = hubAdvanceBlock(state.phase, issues);
  const reviewOnly = advanceBlock !== null && plan.startsSeason && state.economyVersion === 2;
  const canAdvance = advanceBlock === null;
  const capOver = issues.some((i) => i.kind === "overCap");
  const rookieNote = offseasonContinueCapNote(state);
  const firing = seasonReviewFiringWarning(state);

  const runSim = (target: Parameters<typeof simTo>[0]) => {
    setSimMenu(false);
    void simTo(target);
  };

  const doAdvance = () => {
    setConfirming(false);
    advance();
  };

  // Start the Season from a finished camp: a roster that is not a legal 53
  // gets the cutdown plan to review (N1), and so does a legal one that
  // would not clear the season-start cap check (playtest 3 M1); otherwise
  // the confirm.
  const camp = state.phase === "offseason-final";
  const pending = camp ? fifthYearOptionPlayers(state,state.userTeamId) : [];
  const tags = camp ? tagExtensionPlayers(state,state.userTeamId) : [];
  const legs = camp && !plan.startsSeason && state.economyVersion === 2
    ? campSpecialists(state,state.teams[state.userTeamId]) : null;
  const emergencies = legs ? (["K","P"] as const).filter(role => legs[role]?.pos !== role) : [];
  const onPrimary = (reviewed = false) => {
    if ((pending.length || tags.length) && !reviewed) {
      setLapse(rev);
      return;
    }
    if (plan.startsSeason) {
      try {
        const repair = planRosterRepair(state, "cutdown");
        if (reviewOnly || repair.changes.length > 0 || !repair.compliant) {
          setCutdown({ plan: repair, rev });
          return;
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not plan the cutdown.");
        return;
      }
    }
    if (plan.confirm) setConfirming(true);
    else doAdvance();
  };

  return (
    <div className="flex flex-wrap items-center gap-2" data-phase-action>
      {final && <div role="status" className="basis-full text-sm text-[var(--color-warn)]">
        <b>Final pending · {final}</b> · Standings update when you record the result.{" "}
        <Link href="/play" className="underline">Review game</Link>
      </div>}
      {lapse === rev && (pending.length + tags.length > 0) && <OptionReview title={legacyCampReview(state) ? "One-time contract review" : "Before the first preseason game"}
        action={plan.startsSeason ? "Continue to cutdown" : "Continue to game review"} onCancel={() => setLapse(null)}
        onConfirm={() => { setLapse(null); onPrimary(true); }}>
        <p>{legacyCampReview(state) ? "This save started camp before the deadline change. Advancing closes both windows." :
          "Playing Game 1 closes both deadlines."} Cancel to decide on the Hub.</p>
        {pending.map(p => <p key={p.id}>{p.firstName} {p.lastName} · {fifthYearOptionSalary(state,p) <= optionRoom(state,state.userTeamId)
          ? "Pick up or decline" : "Decline or clear projected room to pick up"}</p>)}
        {pending.length > 0 && <p>Spring options left open will lapse. You can still negotiate during year four.</p>}
        {tags.map(p => <p key={p.id}>{p.firstName} {p.lastName} · July 15 deadline. Keep the guaranteed one-year tender.</p>)}
      </OptionReview>}
      {plan.startsSeason && !pending.length && !tags.length && positionCount(state,state.userTeamId,"QB") > POSITION_ACTIVE_MAX.QB &&
        <Button size="sm" variant="ghost" disabled={busy || simming} onClick={() => {
          const repair = planRosterRepair(state,"cutdown",{trimQbs:true});
          if (repair.changes.length) setCutdown({plan:repair,rev});
          else setError("No safe quarterback cuts. Review your roster before continuing.");
        }}>Review extra QB cuts</Button>}
      {cutdown && <CutdownReview plan={cutdown.plan} rev={cutdown.rev} onClose={() => setCutdown(null)} />}
      {!canAdvance && advanceBlock && (
        <span className="text-xs text-[var(--color-warn)] max-w-[260px]" data-cap-block>
          {deskCopy(advanceBlock)}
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
          <OffseasonPlan state={state} compact />
          {legs && emergencies.length > 0 && <div className="advance-risk" role="status">
            <strong>Emergency special teams</strong>
            {emergencies.map(role => {
              const player = legs[role];
              return <p key={role}>No healthy {role === "K" ? "kicker" : "punter"}. {player
                ? `${player.firstName} ${player.lastName} (${player.pos}) will ${role === "K" ? "kick" : "punt"} this game.`
                : "No replacement available."}</p>;
            })}
            <Link href="/free-agency#market">Sign a specialist instead →</Link>
          </div>}
          {rookieNote && (
            <span
              className={`text-xs max-w-[260px] ${rookieNote.over ? "text-[var(--color-bad)]" : "text-[var(--color-muted)]"}`}
              data-rookie-bill-confirm
            >
              {deskCopy(rookieNote.line)}
            </span>
          )}
          {firing && (
            <span className="text-xs text-[var(--color-bad)] max-w-[260px]" data-firing-confirm>
              The owner fires you when this continues.
            </span>
          )}
          <Button variant="primary" size="lg" disabled={emergencies.some(role => !legs?.[role])} onClick={doAdvance}>
            {emergencies.length ? "Use emergency players" : "Confirm"}
          </Button>
          <Button variant="ghost" size="lg" onClick={() => setConfirming(false)}>Cancel</Button>
        </>
      ) : (
        <>
          {state.phase === "offseason-fa" && <Link className="text-sm underline" href="/draft">Finish scouting first</Link>}
          {state.phase === "offseason-draft" && !state.draft?.complete &&
            <Link className="text-sm underline" href="/draft">Draft room · Keep priority signings</Link>}
          {plan.simMenu && (
            <div className="relative" ref={simMenuRef}>
              <Button
                size="lg"
                disabled={busy || simming}
                ariaHaspopup="menu"
                ariaExpanded={simMenu}
                onClick={() => setSimMenu(!simMenu)}
              >
                {simming ? phaseSimLabel(state) : "Sim ▾"}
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
            disabled={busy || simming || (!canAdvance && !reviewOnly)}
            onClick={() => onPrimary()}
          >
            {simming ? (simLabel ?? phaseSimLabel(state)) : reviewOnly ? "Review cutdown" : plan.label}
          </Button>
        </>
      )}
    </div>
  );
}
