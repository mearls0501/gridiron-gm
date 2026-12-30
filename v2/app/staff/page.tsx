"use client";

import { labelCase, sentenceStart, securityLabel, clubLabel } from "@/lib/view/labels";
import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import {
  CoachPerson,
  CoachRole,
  Team,
} from "@/lib/core/types";
import {
  COACH_ROLES,
  coachingCash, dismissalCost, coachInFinalYear, renewCoach, renewalAsk, COACH_CONTRACT,
  ensureCoaches,
  staffSlot,
} from "@/lib/core/coaches";
import { coachCandidates, planCoachChange, type CoachChangePlan } from "@/lib/view/coachComparison";
import { adoptPlannedState } from "@/lib/view/rosterRepair";
import { CoachComparison } from "@/components/CoachComparison";
import { ensureOwners, isPendingForcedMove, ownerJobView, ownerSeasonGoal, patienceScaleLabel } from "@/lib/core/owner";
import { archivedPriorWins, ownerCardPace, ownerCardVerdict, ownerMarginSub } from "@/lib/view/ownerPace";
import { schemeById } from "@/lib/core/staff";
import { staffReviewYear } from "@/lib/core/coaches";
import { userDeparture } from "@/lib/view/coachingCarousel";
import { coachTermLabel, staffCardFields } from "@/lib/view/staffDesk";
import {
  leanWord,
  lensWord,
  roleWord,
  scoutRecordText,
  scoutRecords,
  userScouts,
} from "@/lib/core/scoutStaff";
import { formatMoney, fmtDec, fmtSigned } from "@/lib/view/format";
import { Term } from "@/components/Term";
import {
  Button, Card, Cell, Empty, Pill, Row, Stat, Table,
} from "@/components/ui";

/**
 * The people desk: HC / OC / DC / STC and the owner.
 *
 * Staff budget / schemes still live on /front-office. This page is the
 * named coaches and the owner whose patience makes `firingEnabled` real.
 */

const ROLE_TITLE: Record<CoachRole, string> = {
  hc: "Head Coach",
  oc: "Offensive Coordinator",
  dc: "Defensive Coordinator",
  stc: "Special Teams Coordinator",
};

function schemeName(id: string | undefined): string {
  return schemeById(id)?.name ?? "—";
}

function CoachCard({
  person,
  role,
  season, reviewYear,
  canEdit,
  own,
  primaryHire,
  onFire,
  onHire,
}: {
  person: CoachPerson | undefined;
  role: CoachRole;
  season: number;
  reviewYear: number;
  canEdit: boolean;
  /** The user's own club: its chairs are never refilled for him. */
  own: boolean;
  /** The first empty chair gets the one primary Hire. */
  primaryHire: boolean;
  onFire: () => void;
  onHire: () => void;
}) {
  const apply = useGame(s => s.apply);
  const [renew, setRenew] = useState<{id: number; years: number; pay: number} | null>(null);
  const ask = person && renew ? renewalAsk(person,role,renew.years) : 0;
  const fields = staffCardFields(role);
  const term = person ? coachTermLabel(person, season) : null;
  const dials = person
    ? ([
        ["Off", person.offense],
        ["Def", person.defense],
        ["Dev", person.development],
        ["Agg", person.aggression],
        ["Pass", fmtSigned(person.passBias, 2)],
        ["Shad", fmtDec(person.shadowTendency, 2)],
      ] as const).filter(([k]) => fields.dials.includes(k))
    : [];
  return (
    <Card
      title={ROLE_TITLE[role]}
      subtitle={person ? person.name : "No one in this chair"}
      className={!person ? "ring-1 ring-[var(--color-bad)]" : undefined}
      actions={
        <div className="flex flex-wrap items-center gap-1 justify-end">
          {!person && <Pill tone="bad">Vacant</Pill>}
          {own && person && coachInFinalYear(person) && <Pill tone="warn">Final year</Pill>}
          {canEdit && (person ? (
            <>
              <Button writes size="sm" onClick={onHire}>Compare &amp; replace</Button>
              <Button writes size="sm" variant="danger" onClick={onFire}>Fire</Button>
            </>
          ) : (
            <Button writes size="sm" variant={primaryHire ? "primary" : "default"} onClick={onHire}>Hire</Button>
          ))}
        </div>
      }
    >
      {!person || !term ? (
        <p className="text-sm text-[var(--color-bad)]" data-vacant-chair={role}>
          {role === "hc"
            ? "No head coach. Hire one from the market."
            : "This chair is empty. It costs the club on the field every game until you hire."}
        </p>
      ) : (
        <div className="space-y-3">
          <div className={fields.scheme ? "grid gap-2 sm:grid-cols-3" : "grid gap-2 sm:grid-cols-2"}>
            <Stat label="Contract" value={term.value} sub={term.sub} />
            <Stat label="Salary" value={formatMoney(person.salary)} sub="Annual cash · Excluded from cap" />
            {fields.scheme && <Stat label="Scheme" value={schemeName(person.scheme)} />}
          </div>
          <p className="text-xs text-[var(--color-muted)]">
            {role === "stc" ? "ST grade affects field goal accuracy and punt distance." :
              role === "oc" ? "Offense affects yards on runs and completions. Pass lean influences play selection." :
              role === "dc" ? "Defense limits yards on runs and completions. Shadow tendency influences coverage." :
              "Development affects player growth. Aggression influences game decisions."}
          </p>
          {own && (role === "oc" || role === "dc") && !coachInFinalYear(person) && (
            <p className="text-xs text-[var(--color-muted)]">
              {person.protectedReview === reviewYear
                ? `Under contract through the ${reviewYear} hiring cycle. Other teams can offer him a head coaching job in later years.`
                : "Other teams can hire this coordinator as head coach during Season Review, even under contract."}
            </p>
          )}
          {own && coachInFinalYear(person) && (
            <p className="text-xs text-[var(--color-warn)]" data-final-year={role}>
              Renew before leaving the {reviewYear} Season Review or this chair will open.{" "}
              {canEdit && (renew && renew.id === person.id ? <>
                <span className="block my-2">Annual pay changes immediately. Coaching pay is outside the player cap.</span>
                {(role === "oc" || role === "dc") && <span className="block mb-2">
                  Extending him keeps him through the {reviewYear} hiring cycle. He can leave for a head coaching job in later years.
                </span>}
                <label>Extra years{" "}
                  <select className="rounded border border-[var(--color-line)] bg-[var(--color-surface)] p-2 text-[var(--color-text)]" value={renew.years} onChange={e => setRenew({...renew, years: Number(e.target.value)})}>
                    {Array.from({length: COACH_CONTRACT[role].yearsHi}, (_,i) => <option key={i} value={i+1}>{i+1}</option>)}
                  </select>
                </label>{" "}
                <label className="block my-2">Annual offer ($){" "}
                  <input type="number" className="w-32 rounded border border-[var(--color-line)] bg-[var(--color-surface)] p-2 text-[var(--color-text)]" min={0} max={Math.max(person.salary,COACH_CONTRACT[role].salaryHi)}
                    value={renew.pay || ""} onChange={e => setRenew({...renew, pay: Number(e.target.value)})} />
                </label>
                {renew.pay < ask ? <span className="block my-2">
                  {person.name} counters at ${ask.toLocaleString("en-US")} per year. A shorter commitment can cost more.{" "}
                  <Button size="sm" onClick={() => setRenew({...renew,pay:ask})}>Match counter</Button>
                </span> : renew.pay > Math.max(person.salary,COACH_CONTRACT[role].salaryHi) || !Number.isSafeInteger(renew.pay) ?
                  <span className="block">Use whole dollars up to ${Math.max(person.salary,COACH_CONTRACT[role].salaryHi).toLocaleString("en-US")}.</span>
                  : <span className="block my-2">Terms accepted · {renew.years + 1} years including this season · {formatMoney(renew.pay * renew.years)} in added years.{" "}
                    <Button writes size="sm" onClick={() => { setRenew(null); apply(s => renewCoach(s,role,person.id,renew.years,renew.pay)); }}>Confirm extension</Button>
                  </span>}
                <Button size="sm" variant="ghost" onClick={() => setRenew(null)}>Cancel</Button>
              </> : <Button writes size="sm" onClick={() => setRenew({id: person.id, years: COACH_CONTRACT[role].yearsLo, pay: person.salary})}>Extend coach</Button>)}
            </p>
          )}
          <div className={fields.dials.length > 4 ? "grid grid-cols-3 gap-2 text-center sm:grid-cols-6" : "grid grid-cols-2 gap-2 text-center sm:grid-cols-4"}>
            {dials.map(([k, v]) => (
              <div key={k} className="rounded-lg border border-[var(--color-line-soft)] bg-[var(--color-surface-2)] px-2 py-2">
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">{role === "stc" && k === "Off" ? "ST" : k}</div>
                <div className="tnum text-sm font-semibold mt-0.5">{v}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function StaffPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const busy = useGame((s) => s.busy || s.simming);
  const setError = useGame((s) => s.setError);
  const [viewId, setViewId] = useState<number | null>(null);
  const [hiring, setHiring] = useState<CoachRole | null>(null);
  const [review, setReview] = useState<{ plan: CoachChangePlan; rev: number } | null>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const marketRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hiring) marketRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [hiring]);
  useEffect(() => {
    if (review && !reviewDialog.current?.open) reviewDialog.current?.showModal();
  }, [review]);

  useEffect(() => {
    if (!state) return;
    if (state.teams[state.userTeamId]?.coaches && state.teams[state.userTeamId]?.owner) return;
    // A read-only tab would only be refused; the owning tab heals the save.
    if (useGame.getState().readOnly) return;
    apply((s) => { ensureCoaches(s); ensureOwners(s); });
  }, [state, apply]);

  const teamId = viewId ?? state?.userTeamId ?? 0;
  const team: Team | undefined = state?.teams[teamId];
  const mine = teamId === state?.userTeamId;
  const job = state ? ownerJobView(state, teamId) : null;
  const goal = state && job && !state.phase.startsWith("offseason") ? ownerSeasonGoal(state,teamId) : job;
  const pace = state && job ? ownerCardPace(state, teamId, job) : null;
  const verdict = state && job ? ownerCardVerdict(state, teamId, job) : null;

  // Compare first: the market as it will stand once the incumbent is let go,
  // read off a copy. Nothing is fired or restocked until a change is confirmed.
  const market = useMemo(() => {
    if (!state || !hiring) return [];
    return coachCandidates(state, hiring);
  }, [state, rev, hiring]);

  function openReview(role: CoachRole, coachId: number | null) {
    if (!state) return;
    try {
      setReview({ plan: planCoachChange(state, role, coachId), rev });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not plan that staff change.");
    }
  }

  function closeReview() {
    reviewDialog.current?.close();
    setReview(null);
  }

  function confirmReview() {
    const planned = review;
    if (!planned) return;
    closeReview();
    let adopted = false;
    apply((s) => {
      if (useGame.getState().rev !== planned.rev) return "The franchise changed. Review the staff change again.";
      if (!planned.plan.ok || !planned.plan.state) return planned.plan.message;
      adoptPlannedState(s, planned.plan.state);
      adopted = true;
      return planned.plan.message;
    });
    if (adopted) setHiring(null);
  }

  if (!state || !team) return null;
  void rev;
  const cash = coachingCash(state,teamId);
  const vacant = COACH_ROLES.filter((role) => !staffSlot(team, role));
  const lastSeasonWins =
    state.phase === "regular" ? archivedPriorWins(state, teamId) : job?.recentWins ?? null;

  const cardSeat = verdict?.seat ?? job?.seat;
  const seatTone =
    cardSeat === "fired" ? "bad" : cardSeat === "hot" ? "warn" : cardSeat === "early" || cardSeat === "watched" ? "accent" : "good";

  return (
    <TeamScreen team={team} title="Staff"
      links={<>
        <DeskLink href="/front-office">Staff Budget</DeskLink>
        <DeskLink href="/depth-chart">Depth Chart</DeskLink>
      </>}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>

          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            Owner expectations and coaching appointments. A vacant coordinator role reduces performance on the field.
          </p>
        </div>
        <label className="text-xs text-[var(--color-muted)] flex items-center gap-2">
          Club
          <select
            className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-2 py-1 text-sm text-[var(--color-text)]"
            value={teamId}
            onChange={(e) => { setViewId(Number(e.target.value)); setHiring(null); setReview(null); }}
          >
            {state.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.city} {t.name}{t.id === state.userTeamId ? " · You" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>

      {mine && vacant.length > 0 && (
        <p role="status" className="text-sm text-[var(--color-bad)]" data-staff-vacancies>
          {vacant.length === 1
            ? `The ${ROLE_TITLE[vacant[0]]} chair is empty.`
            : `${vacant.length} coaching chairs are empty.`}{" "}
          {(vacant.includes("oc") || vacant.includes("dc")) && userDeparture(state)}
          <Button size="sm" onClick={() => setHiring(vacant[0])}>Find a replacement</Button>
        </p>
      )}

      {job && pace && (
        <Card
          title={`Owner · ${job.owner.name}`}
          subtitle={goal && (state.phase.startsWith("offseason")
            ? state.phase !== "offseason-recap" && state.settings?.difficulty
              ? `${state.season} target was ${job.expectedWins} wins · ${state.season+1} projected target ${ownerSeasonGoal(state,teamId).expectedWins} wins`
              : `${state.season} target was ${goal.expectedWins} wins · next target set when preseason opens`
            : `${clubLabel[goal.posture]} · Expects about ${goal.expectedWins} wins`) || undefined}
          actions={
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--color-muted)]">Job Security</span>
              <Pill tone={job.firingEnabled ? seatTone : "neutral"}>
                {job.firingEnabled ? securityLabel[cardSeat ?? job.seat] : "Guaranteed"}
              </Pill>
            </div>
          }
        >
          <details open={job.firingEnabled}>
          <summary className="cursor-pointer text-sm mb-2">How job security works</summary>
          <p className="mb-3 text-sm">The win target is the owner’s goal. The firing threshold is the minimum performance you must beat to keep your job, subject to the protections below.</p>
          <div className="grid gap-2 sm:grid-cols-4 mb-3">
            <Stat label={<Term k="ownerPatience">Patience</Term>} value={job.owner.patience.toFixed(2)} sub={patienceScaleLabel()} />
            <Stat
              label="Weighted wins"
              value={pace.weightedWins.toFixed(1)}
              sub={sentenceStart(ownerMarginSub(job, pace))}
            />
            <Stat
              label="Last season"
              value={lastSeasonWins == null ? "—" : lastSeasonWins.toFixed(lastSeasonWins % 1 ? 1 : 0)}
              sub={`${job.seasonsWithGm} season${job.seasonsWithGm === 1 ? "" : "s"} in the chair`}
            />
            <Stat
              label="Would fire"
              value={verdict?.wouldFire === "early" ? "Too Early" : labelCase(verdict?.wouldFire ?? "—")}
              sub={verdict?.wouldFire === "early" ? "After five games" : undefined}
              tone={verdict?.wouldFire === "yes" ? "bad" : verdict?.wouldFire === "no" ? "good" : undefined}
            />
          </div>
          <p className="text-sm text-[var(--color-muted)]">{verdict?.line}</p>
          </details>
          {isPendingForcedMove(state) && (
            <p className="text-sm text-[var(--color-bad)] mt-2">
              Forced move is on the desk — <a className="underline" href="/forced-move">take an open chair or retire</a>.
            </p>
          )}
        </Card>
      )}

      {mine && state.settings?.difficulty && <Card title="Coaching Payroll" subtitle="Separate from the player salary cap. Dismissed coaches remain on payroll through their signed term. They cannot return this season or while owed dismissal pay.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Annual budget" value={formatMoney(cash.budget)} />
          <Stat label="Active staff" value={formatMoney(cash.active)} />
          <Stat label="Dismissal pay" value={formatMoney(cash.severance)} />
          <Stat label="Available" value={formatMoney(cash.room)} />
        </div>
        {cash.obligations.map((c,i)=><p className="text-sm mt-2" key={i}>{c.name} · {formatMoney(c.annual)}/yr through {c.through}</p>)}
        <p className="text-xs mt-2">When funds are short, the lowest-priced candidate can still fill a vacancy.</p>
      </Card>}

      <div className="grid gap-3 sm:grid-cols-2">
        {COACH_ROLES.map((role) => (
          <CoachCard
            key={role}
            role={role}
            season={state.season} reviewYear={staffReviewYear(state)}
            person={staffSlot(team, role)}
            canEdit={mine && !busy}
            own={mine}
            primaryHire={role === vacant[0]}
            onFire={() => openReview(role, null)}
            onHire={() => setHiring(role)}
          />
        ))}
      </div>

      {/* The market opens right under the chairs and scrolls into view. */}
      {hiring && mine && (() => {
        const incumbent = staffSlot(team, hiring);
        return (
          <div ref={marketRef} className="scroll-mt-28 min-w-0">
          <Card
            title={`${incumbent ? "Replace" : "Hire"} the ${ROLE_TITLE[hiring]}`}
            subtitle={
              incumbent
                ? `${incumbent.name} against the market. Review a candidate to see the dismissal and hire as one step; nothing changes until you confirm.`
                : "Unemployed coaches. Their dials fill the vacant chair in the call sheet."
            }
            actions={<Button size="sm" variant="ghost" onClick={() => setHiring(null)}>Close</Button>}
            padded={false}
          >
            {market.length === 0 ? (
              <Empty title="The market is empty" hint="Wait for the carousel." />
            ) : (
              <CoachComparison
                team={team}
                role={hiring}
                rows={[
                  { key: "incumbent", label: incumbent ? "Incumbent" : "Vacant chair", person: incumbent, current: true },
                  ...market.map((c) => ({
                    key: String(c.id),
                    label: `Candidate · was ${ROLE_TITLE[c.role]}`,
                    person: c,
                    current: false,
                    action: (
                      <Button writes size="sm" disabled={busy} onClick={() => openReview(hiring, c.id)}>
                        {incumbent ? "Review" : "Hire"}
                      </Button>
                    ),
                  })),
                ]}
              />
            )}
            <p className="text-xs text-[var(--color-muted)] px-4 py-3">
              Plays: the pass lean, aggression and shadow the sim would use with this coach in the chair,
              call-sheet overrides included. Salary is cash, not cap.
            </p>
          </Card>
          </div>
        );
      })()}

      {mine && (
        <Card
          id="college-scouting"
          title="College Scouting"
          subtitle="Five people. Lenses and leans, not grades. Accuracy is the scouting share of the staff budget."
        >
          <div className="space-y-3">
            {(() => {
              const records = scoutRecords(state);
              return userScouts(state).map((scout) => {
              const record = records.find((r) => r.scoutId === scout.id);
              return (
                <div key={scout.id} className="border-b border-[var(--color-line-soft)] pb-3 last:border-0 last:pb-0">
                  <div className="text-sm font-medium">{scout.name}</div>
                  <div className="text-xs text-[var(--color-muted)] mt-0.5">
                    {labelCase(roleWord(scout))} · {labelCase(leanWord(scout.lean))} · {scout.role === "area" ? lensWord(scout) : labelCase(lensWord(scout))}
                  </div>
                  <div className="text-xs text-[var(--color-faint)] mt-1">
                    {record ? scoutRecordText(record) : "No draft picks on file."}
                  </div>
                </div>
              );
            });
            })()}
          </div>
        </Card>
      )}

      {review && mine && (
        <dialog
          ref={reviewDialog}
          onCancel={() => setReview(null)}
          aria-labelledby="coach-review-title"
          className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-4xl dialog-h overflow-y-auto space-y-4 text-left whitespace-normal"
        >
          <h2 id="coach-review-title" className="font-semibold">
            {review.plan.hired
              ? review.plan.incumbent ? "Review replacement" : "Review hire"
              : "Review dismissal"} · {ROLE_TITLE[review.plan.role]}
          </h2>
          {review.plan.ok ? (
            <>
              <p className="text-sm">
                {review.plan.hired && review.plan.incumbent
                  ? `Fires ${review.plan.incumbent.name} and hires ${review.plan.hired.name} in one step. `
                  : review.plan.hired
                    ? `Hires ${review.plan.hired.name} into the vacant chair. `
                    : `Fires ${review.plan.incumbent?.name ?? "the incumbent"} and leaves the chair vacant. ${review.plan.role === "hc" ? "" : "An empty coordinator chair costs the club until it is filled. "}`}
                {review.plan.hired ? `First season coaching: ${review.plan.hired.hiredSeason}.` : ""}
              </p>
              {state.settings?.difficulty && <p className="text-sm text-[var(--color-warn)]">
                {review.plan.incumbent && <>Remaining pay owed · {formatMoney(dismissalCost(state,review.plan.incumbent).total)} over {dismissalCost(state,review.plan.incumbent).years} {dismissalCost(state,review.plan.incumbent).years === 1 ? "year" : "years"}. </>}
                Annual coaching room after this move · {formatMoney(coachingCash(review.plan.state!).room)}
              </p>}
              <CoachComparison
                compact
                team={team}
                role={review.plan.role}
                rows={[
                  { key: "before", label: "Now", person: review.plan.incumbent ?? undefined, current: true },
                  { key: "after", label: "After", person: review.plan.hired ?? undefined, current: true },
                ]}
              />
            </>
          ) : (
            <p role="status" className="text-sm text-[var(--color-bad)]">{review.plan.message}</p>
          )}
          {review.rev !== rev && (
            <p role="status" className="text-sm text-[var(--color-bad)]">The franchise changed. Cancel and review again.</p>
          )}
          <div className="dialog-footer flex justify-end gap-2">
            <Button onClick={closeReview}>Cancel</Button>
            <Button writes
              variant={review.plan.hired ? "primary" : "danger"}
              disabled={review.rev !== rev || busy || !review.plan.ok}
              onClick={confirmReview}
            >
              {review.plan.hired
                ? review.plan.incumbent ? "Confirm replacement" : "Confirm hire"
                : "Confirm dismissal"}
            </Button>
          </div>
        </dialog>
      )}
    </TeamScreen>
  );
}
